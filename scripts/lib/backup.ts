// Full, restorable JSON snapshot of every app table plus audit_log, ids included. READ-ONLY: it
// only selects. Shared by `npm run backup` and by `npm run restore -- --apply` (which backs up
// first). Output contains member emails, so it is written owner-only (0700/0600).
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

// Stable sort keys, so paging can't skip or repeat rows. Parents before children.
// audit_log (migration 005) is included so deleted rows survive even if the log is pruned.
// members is select('*'), so the profile columns from migration 008 (bio, signature_*) come along.
export const BACKUP_TABLES: Record<string, string[]> = {
  rooms: ['id'],
  invites: ['room_id', 'email'],
  members: ['id'],
  fragrances: ['id'],
  rankings: ['member_id', 'fragrance_id'],
  wants: ['id'],
  owned: ['id'],
  wears: ['id'],
  audit_log: ['id'],
};

/**
 * Tables added by a migration that may not be applied yet (wants: 007; owned, wears: 008). On a
 * database without one, the backup skips it with a note instead of failing, and manifest.json
 * lists it under `skipped`. Restore reads a missing table as empty.
 */
export const OPTIONAL_TABLES = new Set(['wants', 'owned', 'wears']);

/** PostgREST's "no such table" (PGRST205, from its schema cache) or Postgres's own (42P01). */
export const isMissingTable = (error: { code?: string } | null | undefined) => error?.code === 'PGRST205' || error?.code === '42P01';

class MissingTable extends Error {}

/** Writes <root>/backup-<time>/<table>.json + manifest.json and returns the folder. */
export async function takeBackup(
  admin: SupabaseClient,
  url: string,
  log: (s: string) => void = console.log,
  root = 'exports',
): Promise<string> {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const dir = join(root, `backup-${stamp}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  const manifest: Record<string, { rows: number; sha256: string }> = {};
  const skipped: Record<string, string> = {};
  for (const [table, keys] of Object.entries(BACKUP_TABLES)) {
    // Only an optional table may be missing; anything else missing is a real failure.
    const fail = (what: string, error: { code?: string; message: string }) => {
      if (OPTIONAL_TABLES.has(table) && isMissingTable(error)) throw new MissingTable();
      return new Error(`${what}: ${error.message}`);
    };
    const rows: unknown[] = [];
    try {
      for (let from = 0; ; from += 1000) {
        let q = admin.from(table).select('*');
        for (const k of keys) q = q.order(k);
        const { data, error } = await q.range(from, from + 999);
        if (error) throw fail(table, error);
        rows.push(...data);
        if (data.length < 1000) break;
      }
      const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true });
      if (error) throw fail(`${table} count`, error);
      if (count !== rows.length) throw new Error(`${table}: fetched ${rows.length} rows but the table has ${count}`);
    } catch (e) {
      if (!(e instanceof MissingTable)) throw e;
      skipped[table] = 'table does not exist in this database (migration not applied yet)';
      log(`${table.padEnd(11)} skipped: the table doesn't exist yet`);
      continue;
    }

    const body = JSON.stringify(rows, null, 2);
    writeFileSync(join(dir, `${table}.json`), body, { mode: 0o600 });
    manifest[table] = { rows: rows.length, sha256: createHash('sha256').update(body).digest('hex') };
    log(`${table.padEnd(11)} ${rows.length}`);
  }

  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify(
      { created_at: new Date().toISOString(), project: new URL(url).hostname, tables: manifest, ...(Object.keys(skipped).length ? { skipped } : {}) },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  return dir;
}
