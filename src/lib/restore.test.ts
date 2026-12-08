// npm run restore's logic, run for real on PGlite with every migration. Never touches Supabase.
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  auditSource, loadBackupDir, parseRestoreArgs, PK, restore, restoreReport, RESTORE_TABLES,
  type AuditRow, type Live, type RestoreOptions, type RestoreStore, type Row, type Table,
} from '../../scripts/lib/restore';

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
const KEN = { id: '00000000-0000-0000-0000-00000000000b', email: 'ken@example.com' };
const MIA = { id: '00000000-0000-0000-0000-00000000000c', email: 'mia@example.com' };
const NEWBIE = { id: '00000000-0000-0000-0000-00000000000d', email: 'newbie@example.com' };
type User = typeof OWNER;

let db: PGlite;
let code: string;
let roomId: string;
let t0: string;

async function as<T>(user: User, fn: (q: PGlite['query']) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.email', $2, true)`, [user.id, user.email]);
    await tx.query('set local role authenticated');
    return fn(tx.query.bind(tx) as PGlite['query']);
  });
}

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const memberId = async (name: string) => (await one<{ id: string }>('select id from public.members where display_name = $1', [name])).id;
const fragId = async (name: string) => (await one<{ id: string }>('select id from public.fragrances where name = $1', [name])).id;

/** Every app table as sorted JSON, for exact before/after comparisons. */
async function snapshot() {
  const out: Record<string, unknown[]> = {};
  for (const t of RESTORE_TABLES) {
    const order = PK[t].join(', ');
    out[t] = (await db.query<{ j: unknown }>(`select to_jsonb(x) as j from public.${t} x order by ${order}`)).rows.map((r) => r.j);
  }
  return out;
}

function pgliteStore(handle: Pick<PGlite, 'query'> = db): RestoreStore & { backups: number } {
  const rows = async (sql: string, params: unknown[]) => (await handle.query<{ j: Row }>(sql, params)).rows.map((r) => r.j);
  const store: RestoreStore & { backups: number } = {
    backups: 0,
    async auditRows(since, until) {
      const r = await handle.query<AuditRow>(
        `select id::int as id, table_name, op, old_row from public.audit_log where at >= $1 and ($2::timestamptz is null or at < $2) order by id`,
        [since, until ?? null],
      );
      return r.rows;
    },
    async live(c, id): Promise<Live> {
      const byCode = (await rows('select to_jsonb(r) as j from public.rooms r where code = $1', [c]))[0] ?? null;
      const rid = id ?? (byCode?.id as string | undefined);
      if (!rid) return { roomByCode: null, room: null, invites: [], members: [], fragrances: [], rankings: [], wants: [], owned: [], wears: [] };
      const child = (t: string) => rows(`select to_jsonb(x) as j from public.${t} x where room_id = $1`, [rid]);
      return {
        roomByCode: byCode,
        room: (await rows('select to_jsonb(r) as j from public.rooms r where id = $1', [rid]))[0] ?? null,
        invites: await child('invites'),
        members: await child('members'),
        fragrances: await child('fragrances'),
        rankings: await child('rankings'),
        wants: await child('wants'),
        owned: await child('owned'),
        wears: await child('wears'),
      };
    },
    async existingUsers(ids) {
      const r = await handle.query<{ id: string }>('select id::text from auth.users where id = any($1::uuid[])', [ids]);
      return new Set(r.rows.map((x) => x.id));
    },
    async insert(table: Table, list: Row[]) {
      let n = 0;
      for (const row of list) {
        const cols = Object.keys(row).join(', ');
        const r = await handle.query(
          `insert into public.${table} (${cols}) select ${cols} from jsonb_populate_record(null::public.${table}, $1::jsonb) on conflict do nothing returning 1`,
          [JSON.stringify(row)],
        );
        n += r.rows.length;
      }
      return n;
    },
    async backup() {
      store.backups++;
      return 'exports/backup-test';
    },
    transaction: (fn) => db.transaction((tx) => fn({ ...pgliteStore(tx), backup: store.backup })),
  };
  return store;
}

const opts = (o: Partial<RestoreOptions>): RestoreOptions => ({ fromAudit: !o.from, since: t0, room: code, apply: false, ...o });

/** Writes the database to a folder shaped exactly like `npm run backup` output. */
async function backupFixture(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'restore-test-'));
  const tables: Record<string, { rows: number; sha256: string }> = {};
  for (const t of [...RESTORE_TABLES, 'audit_log']) {
    const list = (await db.query<{ j: unknown }>(`select to_jsonb(x) as j from public.${t} x`)).rows.map((r) => r.j);
    const body = JSON.stringify(list, null, 2);
    writeFileSync(join(dir, `${t}.json`), body);
    tables[t] = { rows: list.length, sha256: createHash('sha256').update(body).digest('hex') };
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ created_at: new Date().toISOString(), project: 'test', tables }));
  return dir;
}

beforeEach(async () => {
  db = new PGlite();
  await db.exec(SHIM);
  const dir = resolve(__dirname, '../../supabase/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await db.exec(readFileSync(resolve(dir, f), 'utf8'));
  for (const u of [OWNER, KEN, MIA, NEWBIE]) await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email]);

  const room = await as(OWNER, (q) => q<{ id: string; code: string }>(`select * from public.create_room('Sniff Club', 'Olivia')`));
  ({ id: roomId, code } = room.rows[0]);
  await as(OWNER, (q) => q('insert into public.invites (room_id, email) values ($1, $2), ($1, $3)', [roomId, KEN.email, MIA.email]));
  await as(KEN, (q) => q(`insert into public.members (room_id, display_name) values ($1, 'Ken')`, [roomId]));
  await as(MIA, (q) => q(`insert into public.members (room_id, display_name) values ($1, 'Mia')`, [roomId]));
  const ken = await memberId('Ken');
  const owner = await memberId('Olivia');
  await as(KEN, (q) => q(
    `insert into public.fragrances (room_id, name, house, concentration, notes, perfumers, release_year, added_by)
     values ($1, 'Aventus', 'Creed', 'EDP', '{pineapple,birch}', '{Olivier Creed}', 2010, $2),
            ($1, 'Santal 33', 'Le Labo', 'EDP', '{sandalwood}', '{}', null, $2)`, [roomId, ken]));
  await as(OWNER, (q) => q(`insert into public.fragrances (room_id, name, house, added_by) values ($1, 'Oud Wood', 'Tom Ford', $2)`, [roomId, owner]));
  const tiers: Array<[string, string]> = [[await fragId('Aventus'), 'S'], [await fragId('Santal 33'), 'A'], [await fragId('Oud Wood'), 'C']];
  for (const [user, name] of [[OWNER, 'Olivia'], [KEN, 'Ken'], [MIA, 'Mia']] as const) {
    const m = await memberId(name);
    await as(user, async (q) => {
      for (const [f, tier] of tiers) {
        await q(`insert into public.rankings (room_id, member_id, fragrance_id, tier) values ($1, $2, $3, $4)`, [roomId, m, f, tier]);
      }
    });
  }
  // Want-to-smell entries (migration 007): catalog perfumes nobody has added yet.
  await as(KEN, (q) => q(`insert into public.wants (room_id, member_id, fid, name, house) values ($1, $2, 100, 'Baccarat Rouge 540', 'MFK')`, [roomId, ken]));
  const mia = await memberId('Mia');
  await as(MIA, (q) => q(`insert into public.wants (room_id, member_id, fid, name, house) values ($1, $2, 200, 'Tobacco Vanille', 'Tom Ford')`, [roomId, mia]));
  t0 = (await one<{ t: string }>(`select (now() - interval '1 second')::text as t`)).t;
});

describe('restore from audit_log', () => {
  it('a deleted room comes back identical: room, invites, members, fragrances, rankings', async () => {
    const before = await snapshot();
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    expect((await snapshot()).rankings).toEqual([]);

    const store = pgliteStore();
    const r = await restore(opts({ apply: true }), store);
    expect(r.plan.skipped).toEqual([]);
    expect(r.inserted).toEqual({ rooms: 1, invites: 2, members: 3, fragrances: 3, rankings: 9, owned: 0, wants: 2, wears: 0 });
    expect(store.backups).toBe(1);
    expect(await snapshot()).toEqual(before);
    expect(restoreReport(r)).toContain('Backup taken first: exports/backup-test');
  });

  it('a dry run writes nothing and takes no backup', async () => {
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const after = await snapshot();
    const store = pgliteStore();
    const r = await restore(opts({}), store);
    expect(r.inserted).toBeNull();
    expect(r.plan.insert.rankings).toHaveLength(9);
    expect(store.backups).toBe(0);
    expect(await snapshot()).toEqual(after);
    expect(restoreReport(r)).toContain('DRY RUN');
  });

  it('running the same restore twice inserts nothing the second time', async () => {
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    await restore(opts({ apply: true }), pgliteStore());
    const store = pgliteStore();
    const again = await restore(opts({ apply: true }), store);
    expect(again.inserted).toEqual({ rooms: 0, invites: 0, members: 0, fragrances: 0, rankings: 0, owned: 0, wants: 0, wears: 0 });
    expect(again.plan.present).toEqual({ rooms: 1, invites: 2, members: 3, fragrances: 3, rankings: 9, owned: 0, wants: 2, wears: 0 });
    expect(store.backups).toBe(0);
  });

  it("a removed member's membership, invite and rankings come back with --member", async () => {
    const before = await snapshot();
    await as(OWNER, (q) => q('delete from public.invites where room_id = $1 and email = $2', [roomId, KEN.email]));
    const r = await restore(opts({ member: 'ken', apply: true }), pgliteStore());
    expect(r.inserted).toEqual({ rooms: 0, invites: 1, members: 1, fragrances: 0, rankings: 3, owned: 0, wants: 1, wears: 0 });
    expect(r.plan.warnings).toEqual([]);
    // added_by was cleared when Ken left and isn't restored by an insert-only tool: the only difference.
    const after = await snapshot();
    expect({ ...after, fragrances: [] }).toEqual({ ...before, fragrances: [] });
  });

  it('an unranked bottle comes back alone with --member and --fragrance', async () => {
    const ken = await memberId('Ken');
    const mia = await memberId('Mia');
    const aventus = await fragId('Aventus');
    await as(KEN, (q) => q('delete from public.rankings where member_id = $1', [ken]));
    await as(MIA, (q) => q('delete from public.rankings where member_id = $1 and fragrance_id = $2', [mia, aventus]));
    const r = await restore(opts({ member: 'Ken', fragrance: 'aventus', apply: true }), pgliteStore());
    expect(r.inserted).toEqual({ rooms: 0, invites: 0, members: 0, fragrances: 0, rankings: 1, owned: 0, wants: 0, wears: 0 });
    expect(await one('select tier from public.rankings where member_id = $1 and fragrance_id = $2', [ken, aventus])).toEqual({ tier: 'S' });
    expect((await db.query('select 1 from public.rankings where member_id = $1', [mia])).rows).toHaveLength(2);
  });

  it('--since/--until limit which deletions count', async () => {
    const ken = await memberId('Ken');
    await as(KEN, (q) => q('delete from public.rankings where member_id = $1', [ken]));
    const later = (await one<{ t: string }>(`select (now() + interval '1 second')::text as t`)).t;
    const r = await restore(opts({ since: later }), pgliteStore());
    expect(r.plan.insert.rankings).toEqual([]);
    const until = await restore(opts({ until: t0 }), pgliteStore());
    expect(until.plan.insert.rankings).toEqual([]);
  });

  it('skips with reasons: owner gone, member user gone, name taken, duplicate bottle, missing parents', async () => {
    const oud = await fragId('Oud Wood');
    // Mia leaves; a newcomer takes the name "mia". Ken leaves and his account is deleted.
    await as(OWNER, (q) => q('delete from public.invites where room_id = $1 and email = any($2)', [roomId, [MIA.email, KEN.email]]));
    await db.query('delete from auth.users where id = $1', [KEN.id]);
    await as(OWNER, (q) => q('insert into public.invites (room_id, email) values ($1, $2)', [roomId, NEWBIE.email]));
    await as(NEWBIE, (q) => q(`insert into public.members (room_id, display_name) values ($1, ' MIA ')`, [roomId]));
    // Oud Wood is removed and re-added under a new id.
    await as(OWNER, (q) => q('delete from public.fragrances where id = $1', [oud]));
    await as(OWNER, (q) => q(`insert into public.fragrances (room_id, name, house) values ($1, 'oud wood', 'TOM FORD')`, [roomId]));

    const r = await restore(opts({}), pgliteStore());
    const reasons = r.plan.skipped.map((s) => `${s.table} ${s.what}: ${s.reason}`);
    expect(reasons).toContain('members Ken: their user no longer exists in auth.users');
    expect(reasons).toContain('members Mia: the display name is taken by " MIA "');
    expect(reasons).toContain('fragrances Oud Wood by Tom Ford: the room already has "oud wood by TOM FORD"');
    expect(reasons.filter((x) => x.startsWith('rankings') && x.includes('the member is missing'))).toHaveLength(6); // Ken's 3 + Mia's 3
    expect(reasons.filter((x) => x.startsWith('wants') && x.includes('the member is missing'))).toHaveLength(2);
    expect(reasons.filter((x) => x.includes('the fragrance is missing'))).toHaveLength(1); // Olivia's Oud Wood ranking
    // Their invites are fine to restore; members/rankings that can't go back are only reported.
    expect(r.plan.insert.invites.map((i) => i.email).sort()).toEqual([KEN.email, MIA.email]);

    // Room whose owner no longer exists.
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    await db.query('delete from auth.users where id = $1', [OWNER.id]);
    const gone = await restore(opts({}), pgliteStore());
    expect(gone.plan.skipped).toContainEqual({ table: 'rooms', what: `${code} "Sniff Club"`, reason: 'its owner no longer exists in auth.users' });
    expect(gone.plan.skipped.filter((s) => s.reason === 'the room itself is missing and was not restored').length).toBeGreaterThan(0);
    expect(RESTORE_TABLES.every((t) => gone.plan.insert[t].length === 0)).toBe(true);
  });

  it('refuses --member/--fragrance for a room that no longer exists', async () => {
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    await expect(restore(opts({ member: 'Ken' }), pgliteStore())).rejects.toThrow(/Restore the whole room first/);
  });

  it('recovers added_by that a cascade cleared before the delete was logged', () => {
    const rows: AuditRow[] = [
      { id: 1, table_name: 'fragrances', op: 'UPDATE', old_row: { id: 'f', added_by: 'm', room_id: 'r' } },
      { id: 2, table_name: 'fragrances', op: 'DELETE', old_row: { id: 'f', added_by: null, room_id: 'r' } },
      { id: 3, table_name: 'audit_log', op: 'DELETE', old_row: {} },
    ];
    expect(auditSource(rows).fragrances).toEqual([{ id: 'f', added_by: 'm', room_id: 'r' }]);
  });

  it('inserting invites fires no trigger: invites only has AFTER DELETE triggers', async () => {
    const r = await db.query<{ tgname: string; deletes_only: boolean }>(
      `select tgname, (tgtype & 28) = 8 as deletes_only from pg_trigger where tgrelid = 'public.invites'::regclass and not tgisinternal order by 1`);
    expect(r.rows).toEqual([{ tgname: 'audit_invites', deletes_only: true }, { tgname: 'invites_remove_member', deletes_only: true }]);
  });
});

describe('restore from a backup folder', () => {
  it('restores a deleted room from a backup-shaped folder, checksums checked', async () => {
    const before = await snapshot();
    const dir = await backupFixture();
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    await db.query('delete from public.audit_log');
    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    expect(r.inserted).toEqual({ rooms: 1, invites: 2, members: 3, fragrances: 3, rankings: 9, owned: 0, wants: 2, wears: 0 });
    expect(await snapshot()).toEqual(before);
  });

  it('leaves existing rows alone, including one edited since the backup', async () => {
    const dir = await backupFixture();
    const aventus = await fragId('Aventus');
    const ken = await memberId('Ken');
    await as(KEN, (q) => q(`update public.fragrances set name = 'Aventus Absolu', notes = '{smoke}' where id = $1`, [aventus]));
    await as(KEN, (q) => q(`update public.rankings set tier = 'D' where member_id = $1 and fragrance_id = $2`, [ken, aventus]));
    const oud = await fragId('Oud Wood');
    await as(KEN, (q) => q('delete from public.rankings where member_id = $1 and fragrance_id = $2', [ken, oud]));

    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    expect(r.inserted).toEqual({ rooms: 0, invites: 0, members: 0, fragrances: 0, rankings: 1, owned: 0, wants: 0, wears: 0 });
    expect(await one('select name, notes from public.fragrances where id = $1', [aventus])).toEqual({ name: 'Aventus Absolu', notes: ['smoke'] });
    expect(await one('select tier from public.rankings where member_id = $1 and fragrance_id = $2', [ken, aventus])).toEqual({ tier: 'D' });
  });

  it('refuses a backup file that does not match its checksum', async () => {
    const dir = await backupFixture();
    writeFileSync(join(dir, 'rankings.json'), '[]');
    await expect(restore(opts({ from: dir, fromAudit: false }), pgliteStore())).rejects.toThrow(/checksum/);
  });
});

describe('restore: want-to-smell lists (migration 007)', () => {
  /** Ken adds Baccarat Rouge 540 to the room (linking his catalog entry); Mia lists the bottle itself. */
  async function withBottleWants() {
    const ken = await memberId('Ken');
    const mia = await memberId('Mia');
    const bottle = (await as(KEN, (q) => q<{ id: string }>(
      `insert into public.fragrances (room_id, name, house, added_by) values ($1, 'Baccarat Rouge 540', 'MFK', $2) returning id`, [roomId, ken]))).rows[0].id;
    await as(KEN, (q) => q('select * from public.link_wants($1, $2, 100)', [roomId, bottle]));
    await as(MIA, (q) => q(`insert into public.wants (room_id, member_id, fragrance_id, name, house) values ($1, $2, $3, 'Baccarat Rouge 540', 'MFK')`, [roomId, mia, bottle]));
    return { ken, mia, bottle };
  }
  const wantsOf = async (member: string) =>
    (await db.query<{ fid: number | null; fragrance_id: string | null }>('select fid, fragrance_id from public.wants where member_id = $1 order by fid nulls first', [member])).rows;

  it('a backup taken before 007 (no wants file, no manifest key) still restores, dry run first', async () => {
    const dir = await backupFixture();
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    delete manifest.tables.wants;
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
    rmSync(join(dir, 'wants.json'));
    expect(loadBackupDir(dir).wants).toEqual([]);

    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const store = pgliteStore();
    const dry = await restore(opts({ from: dir, fromAudit: false }), store);
    expect(dry.inserted).toBeNull();
    expect(store.backups).toBe(0);
    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), store);
    expect(r.inserted).toEqual({ rooms: 1, invites: 2, members: 3, fragrances: 3, rankings: 9, owned: 0, wants: 0, wears: 0 });
    expect(r.plan.skipped).toEqual([]);
  });

  it('a whole room from a backup brings back linked and bottle-only entries exactly', async () => {
    await withBottleWants();
    const before = await snapshot();
    const dir = await backupFixture();
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    expect(r.inserted).toMatchObject({ fragrances: 4, wants: 3 });
    expect(await snapshot()).toEqual(before);
  });

  it('a whole room from the audit log brings back every entry', async () => {
    await withBottleWants();
    const before = await snapshot();
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const r = await restore(opts({ apply: true }), pgliteStore());
    expect(r.plan.skipped).toEqual([]);
    expect(r.inserted).toMatchObject({ fragrances: 4, wants: 3 });
    expect(await snapshot()).toEqual(before);
  });

  it('a removed bottle restored from the audit log brings back the bottle-only entry', async () => {
    const { ken, mia, bottle } = await withBottleWants();
    await as(OWNER, (q) => q('delete from public.fragrances where id = $1', [bottle]));
    expect(await wantsOf(mia)).toEqual([{ fid: 200, fragrance_id: null }]);
    const r = await restore(opts({ fragrance: 'baccarat rouge 540', apply: true }), pgliteStore());
    expect(r.inserted).toMatchObject({ fragrances: 1, wants: 1 });
    expect(await wantsOf(mia)).toEqual([{ fid: null, fragrance_id: bottle }, { fid: 200, fragrance_id: null }]);
    // Ken's entry survived the removal unlinked; insert-only leaves it that way.
    expect(await wantsOf(ken)).toEqual([{ fid: 100, fragrance_id: null }]);
  });

  it('skips what the database would refuse or undo; unlinks a catalog entry whose bottle is gone', async () => {
    const { ken, mia, bottle } = await withBottleWants();
    const dir = await backupFixture();
    // The bottle is removed and re-added under a new id: the old one can't come back.
    await as(OWNER, (q) => q('delete from public.fragrances where id = $1', [bottle]));
    await as(KEN, (q) => q(`insert into public.fragrances (room_id, name, house) values ($1, 'baccarat rouge 540', 'MFK')`, [roomId]));
    // Ken removes his entry; Mia's Tobacco Vanille is removed and listed again (new id).
    await as(KEN, (q) => q('delete from public.wants where member_id = $1', [ken]));
    await as(MIA, (q) => q('delete from public.wants where member_id = $1', [mia]));
    await as(MIA, (q) => q(`insert into public.wants (room_id, member_id, fid, name, house) values ($1, $2, 200, 'Tobacco Vanille', 'Tom Ford')`, [roomId, mia]));

    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    const reasons = r.plan.skipped.filter((x) => x.table === 'wants').map((x) => `${x.what}: ${x.reason}`).sort();
    expect(reasons).toEqual([
      'Mia wants Baccarat Rouge 540 by MFK: the fragrance is missing and was not restored',
      'Mia wants Tobacco Vanille by Tom Ford: it is already on their list',
    ]);
    expect(r.inserted?.wants).toBe(1);
    expect(await wantsOf(ken)).toEqual([{ fid: 100, fragrance_id: null }]);
  });

  it('skips an entry for a bottle the member has ranked since', async () => {
    const { mia, bottle } = await withBottleWants();
    const dir = await backupFixture();
    await as(MIA, (q) => q(`insert into public.rankings (room_id, member_id, fragrance_id, tier) values ($1, $2, $3, 'B')`, [roomId, mia, bottle]));
    expect(await wantsOf(mia)).toEqual([{ fid: 200, fragrance_id: null }]);
    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    expect(r.plan.skipped).toEqual([{ table: 'wants', what: 'Mia wants Baccarat Rouge 540 by MFK', reason: 'they have ranked it since' }]);
    expect(r.inserted?.wants).toBe(0);
  });

  it('applies wants after members and fragrances (FK order)', () => {
    const order = [...RESTORE_TABLES];
    expect(order.indexOf('wants')).toBeGreaterThan(order.indexOf('members'));
    expect(order.indexOf('wants')).toBeGreaterThan(order.indexOf('fragrances'));
    expect(order.indexOf('wants')).toBeGreaterThan(order.indexOf('rankings'));
  });
});

describe('restore: profiles (migration 008)', () => {
  /**
   * Ken: a bio, Aventus as signature (fid 400 and the bottle), Sauvage (catalog 300) as a decant,
   * a Santal 33 sample (bottle only), and two wears. Mia owns Oud Wood and wore it once.
   */
  async function withProfiles() {
    const ken = await memberId('Ken');
    const mia = await memberId('Mia');
    const [aventus, santal, oud] = [await fragId('Aventus'), await fragId('Santal 33'), await fragId('Oud Wood')];
    await as(KEN, async (q) => {
      await q(`update public.members set bio = 'Citrus forever', signature_fid = 400, signature_fragrance_id = $1, signature_name = 'Aventus', signature_house = 'Creed' where id = $2`, [aventus, ken]);
      await q(`insert into public.owned (room_id, member_id, fid, name, house, kind) values ($1, $2, 300, 'Sauvage', 'Dior', 'decant')`, [roomId, ken]);
      await q(`insert into public.owned (room_id, member_id, fragrance_id, name, house, kind) values ($1, $2, $3, 'Santal 33', 'Le Labo', 'sample')`, [roomId, ken, santal]);
      await q(`insert into public.wears (room_id, member_id, fragrance_id, name, house, note, worn_at) values ($1, $2, $3, 'Santal 33', 'Le Labo', 'Rainy day', '2026-12-01T09:00:00Z')`, [roomId, ken, santal]);
      await q(`insert into public.wears (room_id, member_id, fid, name, house, worn_at) values ($1, $2, 300, 'Sauvage', 'Dior', '2026-12-02T09:00:00Z')`, [roomId, ken]);
    });
    await as(MIA, async (q) => {
      await q(`insert into public.owned (room_id, member_id, fragrance_id, name, house) values ($1, $2, $3, 'Oud Wood', 'Tom Ford')`, [roomId, mia, oud]);
      await q(`insert into public.wears (room_id, member_id, fragrance_id, name, house) values ($1, $2, $3, 'Oud Wood', 'Tom Ford')`, [roomId, mia, oud]);
    });
    return { ken, mia, aventus, santal, oud };
  }
  const kenProfile = async (ken: string) =>
    one<{ bio: string | null; signature_fid: number | null; signature_fragrance_id: string | null; signature_name: string | null }>(
      'select bio, signature_fid, signature_fragrance_id, signature_name from public.members where id = $1', [ken]);
  /** A whole-room restore puts members back before bottles, so the signature's bottle link is the one thing it can't keep. */
  const withoutSignatureLink = (snap: Record<string, unknown[]>) => ({
    ...snap,
    members: (snap.members as Row[]).map((m) => ({ ...m, signature_fragrance_id: null })),
  });

  it('a whole room from a backup comes back, except a signature link to a bottle restored in the same run', async () => {
    const { ken } = await withProfiles();
    const before = await snapshot();
    const dir = await backupFixture();
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    expect(r.plan.skipped).toEqual([]);
    expect(r.inserted).toMatchObject({ members: 3, fragrances: 3, owned: 3, wears: 3, wants: 2 });
    expect(r.plan.warnings).toEqual([expect.stringMatching(/^Ken: signature scent Aventus restored without its link/)]);
    expect(withoutSignatureLink(await snapshot())).toEqual(withoutSignatureLink(before));
    expect(await kenProfile(ken)).toEqual({ bio: 'Citrus forever', signature_fid: 400, signature_fragrance_id: null, signature_name: 'Aventus' });
  });

  it('a whole room from the audit log comes back the same way', async () => {
    await withProfiles();
    const before = await snapshot();
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const r = await restore(opts({ apply: true }), pgliteStore());
    expect(r.plan.skipped).toEqual([]);
    expect(r.inserted).toMatchObject({ owned: 3, wears: 3 });
    expect(withoutSignatureLink(await snapshot())).toEqual(withoutSignatureLink(before));
  });

  it("a removed member comes back with their profile, collection and diary, signature link included", async () => {
    const { ken, aventus } = await withProfiles();
    const before = await snapshot();
    await as(OWNER, (q) => q('delete from public.invites where room_id = $1 and email = $2', [roomId, KEN.email]));
    expect(await one('select count(*)::int as n from public.owned where member_id = $1', [ken])).toEqual({ n: 0 });
    const r = await restore(opts({ member: 'Ken', apply: true }), pgliteStore());
    expect(r.inserted).toMatchObject({ members: 1, owned: 2, wears: 2 });
    expect(r.plan.warnings).toEqual([]);
    expect((await kenProfile(ken)).signature_fragrance_id).toBe(aventus);
    expect({ ...(await snapshot()), fragrances: [] }).toEqual({ ...before, fragrances: [] });
  });

  it('a removed bottle from the audit log brings back the bottle-only collection entry; diary entries stayed', async () => {
    const { ken, santal } = await withProfiles();
    await as(OWNER, (q) => q('delete from public.fragrances where id = $1', [santal]));
    const wearsOf = () => db.query<{ fragrance_id: string | null; note: string | null }>('select fragrance_id, note from public.wears where member_id = $1 order by worn_at', [ken]);
    expect((await wearsOf()).rows).toEqual([{ fragrance_id: null, note: 'Rainy day' }, { fragrance_id: null, note: null }]);
    const r = await restore(opts({ fragrance: 'santal 33', apply: true }), pgliteStore());
    expect(r.inserted).toMatchObject({ fragrances: 1, owned: 1, wears: 0 });
    expect(await one('select kind, fragrance_id from public.owned where member_id = $1 and fid is null', [ken])).toEqual({ kind: 'sample', fragrance_id: santal });
    // The diary entry was unlinked, not deleted, and insert-only leaves it that way.
    expect((await wearsOf()).rows[0]).toEqual({ fragrance_id: null, note: 'Rainy day' });
  });

  it("skips what 008 would refuse or undo; restores diary entries unlinked when their bottle can't come back", async () => {
    const { ken, mia, santal, oud } = await withProfiles();
    const dir = await backupFixture();
    // Ken: Sauvage out of the collection and onto his want list; Santal 33 removed for good.
    await as(KEN, (q) => q('delete from public.owned where member_id = $1 and fid = 300', [ken]));
    await as(KEN, (q) => q(`insert into public.wants (room_id, member_id, fid, name, house) values ($1, $2, 300, 'Sauvage', 'Dior')`, [roomId, ken]));
    await as(KEN, (q) => q('delete from public.wears where member_id = $1', [ken]));
    await as(OWNER, (q) => q('delete from public.fragrances where id = $1', [santal]));
    await as(KEN, (q) => q(`insert into public.fragrances (room_id, name, house) values ($1, 'santal 33', 'Le Labo')`, [roomId]));
    // Mia: Oud Wood removed and put back as a sample (new id).
    await as(MIA, (q) => q('delete from public.owned where member_id = $1', [mia]));
    await as(MIA, (q) => q(`insert into public.owned (room_id, member_id, fragrance_id, name, house, kind) values ($1, $2, $3, 'Oud Wood', 'Tom Ford', 'sample')`, [roomId, mia, oud]));

    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    const reasons = r.plan.skipped.filter((x) => x.table === 'owned').map((x) => `${x.what}: ${x.reason}`).sort();
    expect(reasons).toEqual([
      'Ken owns Santal 33 by Le Labo: the fragrance is missing and was not restored',
      'Ken owns Sauvage by Dior: it is on their want-to-smell list now; take it off the list and run the restore again',
      'Mia owns Oud Wood by Tom Ford: it is already in their collection',
    ]);
    expect(r.inserted).toMatchObject({ owned: 0, wears: 2 });
    // Restore never deletes: Ken's want is still there.
    expect(await one('select count(*)::int as n from public.wants where member_id = $1 and fid = 300', [ken])).toEqual({ n: 1 });
    const wears = await db.query('select fid, fragrance_id, note from public.wears where member_id = $1 order by worn_at', [ken]);
    expect(wears.rows).toEqual([{ fid: null, fragrance_id: null, note: 'Rainy day' }, { fid: 300, fragrance_id: null, note: null }]);
    expect(await one('select kind from public.owned where member_id = $1', [mia])).toEqual({ kind: 'sample' });
  });

  it('a backup from before 008 (no owned/wears files, members without profile columns) still restores', async () => {
    await withProfiles();
    const dir = await backupFixture();
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    for (const t of ['owned', 'wears']) {
      delete manifest.tables[t];
      rmSync(join(dir, `${t}.json`));
    }
    const members = (JSON.parse(readFileSync(join(dir, 'members.json'), 'utf8')) as Row[]).map(
      ({ bio, signature_fid, signature_fragrance_id, signature_name, signature_house, ...rest }) => rest,
    );
    const body = JSON.stringify(members, null, 2);
    writeFileSync(join(dir, 'members.json'), body);
    manifest.tables.members.sha256 = createHash('sha256').update(body).digest('hex');
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
    expect(loadBackupDir(dir).owned).toEqual([]);

    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    const r = await restore(opts({ from: dir, fromAudit: false, apply: true }), pgliteStore());
    expect(r.plan.skipped).toEqual([]);
    expect(r.inserted).toEqual({ rooms: 1, invites: 2, members: 3, fragrances: 3, rankings: 9, owned: 0, wants: 2, wears: 0 });
    expect(await one(`select count(*)::int as n from public.members where bio is null and signature_name is null`)).toEqual({ n: 3 });
  });

  it('applies owned before wants (its insert trigger clears wants) and both after their parents', () => {
    const order = [...RESTORE_TABLES];
    expect(order.indexOf('owned')).toBeLessThan(order.indexOf('wants'));
    for (const t of ['owned', 'wears'] as const) {
      expect(order.indexOf(t)).toBeGreaterThan(order.indexOf('members'));
      expect(order.indexOf(t)).toBeGreaterThan(order.indexOf('fragrances'));
    }
  });
});

describe('parseRestoreArgs', () => {
  const PROD = 'https://abcdefghijklmnop.supabase.co';
  it('requires --room and exactly one source', () => {
    expect(parseRestoreArgs(['--from-audit', '--since', '2026-11-18'], PROD)).toMatchObject({ ok: false, message: expect.stringMatching(/--room/) });
    expect(parseRestoreArgs(['--room', 'ABC123'], PROD)).toMatchObject({ ok: false, message: expect.stringMatching(/exactly one source/) });
    expect(parseRestoreArgs(['--room', 'ABC123', '--from', 'x', '--from-audit', '--since', '2026-11-18'], PROD)).toMatchObject({ ok: false });
    expect(parseRestoreArgs(['--room', 'ABC123', '--from-audit'], PROD)).toMatchObject({ ok: false, message: expect.stringMatching(/--since/) });
    expect(parseRestoreArgs(['--room', 'ABC123', '--from-audit', '--since', 'yesterday'], PROD)).toMatchObject({ ok: false });
  });
  it('is a dry run unless --apply, and --apply without --project is refused', () => {
    const base = ['--room', 'abc123', '--from-audit', '--since', '2026-11-18T19:00:00Z'];
    expect(parseRestoreArgs(base, PROD)).toMatchObject({ ok: true, opts: { apply: false, room: 'ABC123', since: '2026-11-18T19:00:00.000Z' } });
    expect(parseRestoreArgs([...base, '--apply'], PROD)).toMatchObject({ ok: false, message: expect.stringMatching(/--project=abcdefghijklmnop/) });
    expect(parseRestoreArgs([...base, '--apply', '--project=wrongref'], PROD)).toMatchObject({ ok: false });
    expect(parseRestoreArgs([...base, '--apply', '--project=abcdefghijklmnop'], PROD)).toMatchObject({ ok: true, opts: { apply: true } });
  });
});
