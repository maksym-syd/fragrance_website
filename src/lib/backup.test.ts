// npm run backup's logic (scripts/lib/backup.ts), run against PGlite through a minimal stand-in for
// the supabase-js query builder. Never touches Supabase.
import { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { BACKUP_TABLES, takeBackup } from '../../scripts/lib/backup';
import { loadBackupDir } from '../../scripts/lib/restore';

const SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.email() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.email', true), '') $$;
  grant usage on schema auth, public to anon, authenticated;
  create publication supabase_realtime;
`;

const OWNER = { id: '00000000-0000-0000-0000-00000000000a', email: 'owner@example.com' };

let db: PGlite;
let roomId: string;

type Result = { data: unknown[] | null; count: number | null; error: { code?: string; message: string } | null };

/** Postgres errors come back the way PostgREST reports them: as `error`, with the SQLSTATE as `code`. */
async function run(fn: () => Promise<Omit<Result, 'error'>>): Promise<Result> {
  try {
    return { ...(await fn()), error: null };
  } catch (e) {
    const err = e as { code?: string; message: string };
    return { data: null, count: null, error: { code: err.code, message: err.message } };
  }
}

/** Just what takeBackup calls: from().select().order()….range(), and a head count. */
function pgliteClient(): SupabaseClient {
  return {
    from(table: string) {
      const orders: string[] = [];
      const builder = {
        select: () => builder,
        order: (k: string) => {
          orders.push(k);
          return builder;
        },
        range: (from: number, to: number) =>
          run(async () => {
            const r = await db.query<{ j: unknown }>(
              `select to_jsonb(x) as j from public.${table} x order by ${orders.join(', ')} limit ${to - from + 1} offset ${from}`);
            return { data: r.rows.map((x) => x.j), count: null };
          }),
        then: (ok: (r: Result) => unknown, fail: (e: unknown) => unknown) =>
          run(async () => ({ data: null, count: (await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0].n }))
            .then(ok, fail),
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

const backup = () => takeBackup(pgliteClient(), 'https://test.supabase.co', () => {}, mkdtempSync(join(tmpdir(), 'backup-test-')));

beforeEach(async () => {
  db = new PGlite();
  await db.exec(SHIM);
  const dir = resolve(__dirname, '../../supabase/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await db.exec(readFileSync(resolve(dir, f), 'utf8'));
  await db.query('insert into auth.users (id, email) values ($1, $2)', [OWNER.id, OWNER.email]);
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.email', $2, true)`, [OWNER.id, OWNER.email]);
    roomId = (await tx.query<{ id: string }>(`select id from public.create_room('Club', 'Olivia')`)).rows[0].id;
  });
  const me = (await db.query<{ id: string }>('select id from public.members')).rows[0].id;
  await db.query(`insert into public.wants (room_id, member_id, fid, name, house) values ($1, $2, 100, 'Aventus', 'Creed')`, [roomId, me]);
  // Migration 008: a collection entry, a diary entry and a profile.
  await db.query(`insert into public.owned (room_id, member_id, fid, name, house, kind) values ($1, $2, 200, 'Sauvage', 'Dior', 'sample')`, [roomId, me]);
  await db.query(`insert into public.wears (room_id, member_id, fid, name, house, note) values ($1, $2, 200, 'Sauvage', 'Dior', 'Gym')`, [roomId, me]);
  await db.query(`update public.members set bio = 'Fresh things', signature_fid = 200, signature_name = 'Sauvage', signature_house = 'Dior' where id = $1`, [me]);
});

describe('takeBackup', () => {
  it('writes wants with every other table, and restore reads it back', async () => {
    expect(Object.keys(BACKUP_TABLES)).toEqual(['rooms', 'invites', 'members', 'fragrances', 'rankings', 'wants', 'owned', 'wears', 'audit_log']);
    const dir = await backup();
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.tables.wants.rows).toBe(1);
    expect(manifest.skipped).toBeUndefined();
    expect(loadBackupDir(dir).wants).toMatchObject([{ fid: 100, name: 'Aventus' }]);
  });

  it('writes owned, wears and the member profile columns (migration 008)', async () => {
    const dir = await backup();
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.tables.owned.rows).toBe(1);
    expect(manifest.tables.wears.rows).toBe(1);
    const source = loadBackupDir(dir);
    expect(source.owned).toMatchObject([{ fid: 200, kind: 'sample' }]);
    expect(source.wears).toMatchObject([{ fid: 200, note: 'Gym' }]);
    expect(source.members).toMatchObject([{ bio: 'Fresh things', signature_fid: 200, signature_name: 'Sauvage', signature_house: 'Dior' }]);
  });

  it('skips owned and wears with a note on a database without migration 008', async () => {
    await db.exec('drop table public.owned cascade; drop table public.wears cascade');
    const notes: string[] = [];
    const dir = await takeBackup(pgliteClient(), 'https://test.supabase.co', (s) => notes.push(s), mkdtempSync(join(tmpdir(), 'backup-test-')));
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.skipped).toEqual({ owned: expect.stringMatching(/does not exist/), wears: expect.stringMatching(/does not exist/) });
    expect(manifest.tables.wants.rows).toBe(1);
    expect(notes.filter((n) => /(owned|wears)\s+skipped/.test(n))).toHaveLength(2);
    expect(loadBackupDir(dir).owned).toEqual([]);
    expect(loadBackupDir(dir).wears).toEqual([]);
  });

  it('skips wants with a note on a database without migration 007', async () => {
    await db.exec('drop table public.owned cascade; drop table public.wears cascade; drop table public.wants cascade');
    const notes: string[] = [];
    const dir = await takeBackup(pgliteClient(), 'https://test.supabase.co', (s) => notes.push(s), mkdtempSync(join(tmpdir(), 'backup-test-')));
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.tables.wants).toBeUndefined();
    expect(manifest.skipped).toMatchObject({ wants: expect.stringMatching(/does not exist/) });
    expect(manifest.tables.rooms.rows).toBe(1);
    expect(existsSync(join(dir, 'wants.json'))).toBe(false);
    expect(notes.some((n) => /wants\s+skipped/.test(n))).toBe(true);
    // A backup like that restores as "no wants".
    expect(loadBackupDir(dir).wants).toEqual([]);
  });

  it('still fails when a table that must exist is missing', async () => {
    await db.exec('drop table public.audit_log cascade');
    await expect(backup()).rejects.toThrow(/audit_log/);
  });
});
