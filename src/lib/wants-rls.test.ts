// Migration 007 (want to smell), run for real in PGlite on top of 001–006. Never touches Supabase.
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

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
const FRIEND = { id: '00000000-0000-0000-0000-00000000000b', email: 'friend@example.com' };
const STRANGER = { id: '00000000-0000-0000-0000-00000000000c', email: 'stranger@example.com' };
type User = typeof OWNER;
type Q = PGlite['query'];

let db: PGlite;
let roomId: string;
let bottleId: string;
let ownerMember: string;
let friendMember: string;

async function as<T>(user: User, fn: (q: Q) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.email', $2, true)`, [user.id, user.email]);
    await tx.query('set local role authenticated');
    return fn(tx.query.bind(tx) as Q);
  });
}

const want = (q: Q, member: string, fid: number | null, fragranceId: string | null, name = 'Aventus') =>
  q<{ id: string }>(
    `insert into public.wants (room_id, member_id, fid, fragrance_id, name, house) values ($1, $2, $3, $4, $5, 'Creed') returning id`,
    [roomId, member, fid, fragranceId, name],
  );

/** Every row, read as the database owner (no RLS). */
const allWants = async () =>
  (await db.query<{ member_id: string; fid: number | null; fragrance_id: string | null; name: string }>(
    'select member_id, fid, fragrance_id, name from public.wants order by name, member_id')).rows;

const addBottle = (user: User, member: string, name: string) =>
  as(user, async (q) => (await q<{ id: string }>(
    `insert into public.fragrances (room_id, name, house, added_by) values ($1, $2, 'Creed', $3) returning id`, [roomId, name, member])).rows[0].id);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(SHIM);
  const dir = resolve(__dirname, '../../supabase/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await db.exec(readFileSync(resolve(dir, f), 'utf8'));
  for (const u of [OWNER, FRIEND, STRANGER]) await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email]);
  await as(OWNER, async (q) => {
    roomId = (await q<{ id: string }>(`select * from public.create_room('Club', 'Olivia')`)).rows[0].id;
    ownerMember = (await q<{ id: string }>('select id from public.members where user_id = auth.uid()')).rows[0].id;
    await q('insert into public.invites (room_id, email) values ($1, $2)', [roomId, FRIEND.email]);
  });
  await as(FRIEND, async (q) => {
    await q(`insert into public.members (room_id, display_name) values ($1, 'Ken')`, [roomId]);
    friendMember = (await q<{ id: string }>('select id from public.members where user_id = auth.uid()')).rows[0].id;
  });
  bottleId = await addBottle(OWNER, ownerMember, 'Green Irish Tweed');
});

describe('migration 007: RLS', () => {
  it("members read everyone's list; each writes only their own", async () => {
    await as(OWNER, (q) => want(q, ownerMember, 100, null));
    await as(FRIEND, (q) => want(q, friendMember, null, bottleId, 'Green Irish Tweed'));

    const seen = await as(FRIEND, (q) => q('select 1 from public.wants where room_id = $1', [roomId]));
    expect(seen.rows).toHaveLength(2);

    await expect(as(FRIEND, (q) => want(q, ownerMember, 200, null))).rejects.toThrow(/row-level security/);

    const del = await as(FRIEND, (q) => q('delete from public.wants where member_id = $1 returning id', [ownerMember]));
    expect(del.rows).toHaveLength(0);
    const mine = await as(FRIEND, (q) => q('delete from public.wants where member_id = $1 returning id', [friendMember]));
    expect(mine.rows).toHaveLength(1);
    expect(await allWants()).toHaveLength(1);
  });

  it('clients cannot update rows (only link_wants can)', async () => {
    const id = (await as(OWNER, (q) => want(q, ownerMember, 100, null))).rows[0].id;
    await expect(as(OWNER, (q) => q('update public.wants set fragrance_id = $1 where id = $2', [bottleId, id])))
      .rejects.toThrow(/permission denied/);
  });

  it('a non-member sees nothing and can write nothing, even naming a real member id', async () => {
    await as(OWNER, (q) => want(q, ownerMember, 100, null));
    const seen = await as(STRANGER, (q) => q('select 1 from public.wants'));
    expect(seen.rows).toHaveLength(0);
    await expect(as(STRANGER, (q) => want(q, ownerMember, 300, null))).rejects.toThrow(/row-level security/);
    const del = await as(STRANGER, (q) => q('delete from public.wants returning id'));
    expect(del.rows).toHaveLength(0);
    await expect(as(STRANGER, (q) => q('select * from public.link_wants($1, $2, 100)', [roomId, bottleId])))
      .rejects.toThrow(/Not a member/);
  });

  it('an uninvited member loses access and their list', async () => {
    await as(FRIEND, (q) => want(q, friendMember, 100, null));
    await as(OWNER, (q) => q('delete from public.invites where room_id = $1 and email = $2', [roomId, FRIEND.email]));
    expect(await allWants()).toHaveLength(0);
  });

  it('signed-out clients have no access', async () => {
    await expect(db.transaction(async (tx) => {
      await tx.query('set local role anon');
      await tx.query('select * from public.wants');
    })).rejects.toThrow(/permission denied/);
  });
});

describe('migration 007: constraints', () => {
  it('one entry per member per fid and per bottle; another member may list the same', async () => {
    await as(OWNER, (q) => want(q, ownerMember, 100, null));
    await expect(as(OWNER, (q) => want(q, ownerMember, 100, null))).rejects.toThrow(/duplicate key/);
    await as(OWNER, (q) => want(q, ownerMember, null, bottleId));
    await expect(as(OWNER, (q) => want(q, ownerMember, null, bottleId))).rejects.toThrow(/duplicate key/);
    await as(FRIEND, (q) => want(q, friendMember, 100, null));
    await as(FRIEND, (q) => want(q, friendMember, null, bottleId));
    expect(await allWants()).toHaveLength(4);
  });

  it('needs a target, a positive fid, a name and a house', async () => {
    await expect(as(OWNER, (q) => want(q, ownerMember, null, null))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => want(q, ownerMember, 0, null))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => want(q, ownerMember, 5, null, '  '))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => want(q, ownerMember, 5, null, 'x'.repeat(81)))).rejects.toThrow(/check constraint/);
  });

  it("can't point at a bottle in another room", async () => {
    const other = await as(FRIEND, async (q) => {
      const r = (await q<{ id: string }>(`select * from public.create_room('Other', 'Ken')`)).rows[0].id;
      const m = (await q<{ id: string }>('select id from public.members where room_id = $1 and user_id = auth.uid()', [r])).rows[0].id;
      return (await q<{ id: string }>(`insert into public.fragrances (room_id, name, house, added_by) values ($1, 'X', 'Y', $2) returning id`, [r, m])).rows[0].id;
    });
    await expect(as(FRIEND, (q) => want(q, friendMember, null, other))).rejects.toThrow(/foreign key/);
  });
});

describe('migration 007: ranking clears the want', () => {
  it("removes the ranker's entry for that bottle only", async () => {
    await as(OWNER, (q) => want(q, ownerMember, null, bottleId));
    await as(FRIEND, (q) => want(q, friendMember, 100, bottleId));
    await as(FRIEND, (q) => q(`insert into public.rankings (room_id, member_id, fragrance_id, tier) values ($1, $2, $3, 'A')`, [roomId, friendMember, bottleId]));
    expect((await allWants()).map((w) => w.member_id)).toEqual([ownerMember]);
  });

  it('also on re-ranking (update), e.g. an entry added after the first ranking', async () => {
    await as(OWNER, (q) => q(`insert into public.rankings (room_id, member_id, fragrance_id, tier) values ($1, $2, $3, 'B')`, [roomId, ownerMember, bottleId]));
    await as(OWNER, (q) => want(q, ownerMember, null, bottleId));
    await as(OWNER, (q) => q(`update public.rankings set tier = 'S' where member_id = $1 and fragrance_id = $2`, [ownerMember, bottleId]));
    expect(await allWants()).toHaveLength(0);
  });
});

describe('migration 007: removing a bottle', () => {
  it('keeps catalog entries (unlinked) and deletes bottle-only entries, for every member', async () => {
    await as(OWNER, (q) => want(q, ownerMember, null, bottleId, 'A bottle only'));
    await as(FRIEND, (q) => want(q, friendMember, 100, bottleId, 'B catalog'));
    await as(FRIEND, (q) => want(q, friendMember, 200, null, 'C untouched'));
    const del = await as(OWNER, (q) => q('delete from public.fragrances where id = $1 returning id', [bottleId]));
    expect(del.rows).toHaveLength(1);
    expect(await allWants()).toEqual([
      { member_id: friendMember, fid: 100, fragrance_id: null, name: 'B catalog' },
      { member_id: friendMember, fid: 200, fragrance_id: null, name: 'C untouched' },
    ]);
  });

  it('a member who may not remove the bottle leaves the lists alone', async () => {
    await as(FRIEND, (q) => want(q, friendMember, null, bottleId));
    const del = await as(FRIEND, (q) => q('delete from public.fragrances where id = $1 returning id', [bottleId]));
    expect(del.rows).toHaveLength(0);
    expect(await allWants()).toHaveLength(1);
  });

  it('deleting the room takes every list with it, logged in the audit log', async () => {
    await as(FRIEND, (q) => want(q, friendMember, 100, bottleId));
    await as(OWNER, (q) => want(q, ownerMember, null, bottleId));
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    expect(await allWants()).toHaveLength(0);
    const logged = await db.query(`select 1 from public.audit_log where table_name = 'wants'`);
    expect(logged.rows).toHaveLength(2);
  });
});

describe('migration 007: link_wants', () => {
  it("links every member's catalog entry for the fid to the new bottle", async () => {
    await as(OWNER, (q) => want(q, ownerMember, 100, null, 'A'));
    await as(FRIEND, (q) => want(q, friendMember, 100, null, 'A'));
    await as(FRIEND, (q) => want(q, friendMember, 200, null, 'B other fid'));
    const newBottle = await addBottle(FRIEND, friendMember, 'Aventus');
    const linked = await as(FRIEND, (q) => q<{ member_id: string }>('select * from public.link_wants($1, $2, 100)', [roomId, newBottle]));
    expect(linked.rows.map((r) => r.member_id).sort()).toEqual([ownerMember, friendMember].sort());
    expect((await allWants()).map((w) => w.fragrance_id)).toEqual([newBottle, newBottle, null]);
  });

  it('skips a member who already listed the bottle, and drops entries of those who ranked it', async () => {
    const newBottle = await addBottle(OWNER, ownerMember, 'Aventus');
    await as(OWNER, (q) => want(q, ownerMember, 100, null, 'A catalog'));
    await as(OWNER, (q) => want(q, ownerMember, null, newBottle, 'B bottle'));
    await as(FRIEND, (q) => want(q, friendMember, 100, null, 'A catalog'));
    await as(FRIEND, (q) => q(`insert into public.rankings (room_id, member_id, fragrance_id, tier) values ($1, $2, $3, 'C')`, [roomId, friendMember, newBottle]));
    const linked = await as(OWNER, (q) => q('select * from public.link_wants($1, $2, 100)', [roomId, newBottle]));
    expect(linked.rows).toHaveLength(0);
    expect(await allWants()).toEqual([
      { member_id: ownerMember, fid: 100, fragrance_id: null, name: 'A catalog' },
      { member_id: ownerMember, fid: null, fragrance_id: newBottle, name: 'B bottle' },
    ]);
  });

  it('refuses a bottle from another room', async () => {
    const otherRoom = await as(OWNER, async (q) => (await q<{ id: string }>(`select * from public.create_room('Other', 'Olivia')`)).rows[0].id);
    await expect(as(OWNER, (q) => q('select * from public.link_wants($1, $2, 100)', [otherRoom, bottleId])))
      .rejects.toThrow(/not in this room/);
  });

  it('is not callable signed out', async () => {
    await expect(db.transaction(async (tx) => {
      await tx.query('set local role anon');
      await tx.query('select * from public.link_wants($1, $2, 100)', [roomId, bottleId]);
    })).rejects.toThrow(/permission denied/);
  });
});

describe('migration 007: realtime', () => {
  it('publishes the table', async () => {
    const r = await db.query(`select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wants'`);
    expect(r.rows).toHaveLength(1);
  });
});
