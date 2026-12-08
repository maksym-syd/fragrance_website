// Migration 008 (profiles: owned, wears, member bio/signature), run for real in PGlite on top of
// 001–007. Never touches Supabase.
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

const own = (q: Q, member: string, fid: number | null, fragranceId: string | null, kind = 'bottle', name = 'Aventus') =>
  q<{ id: string }>(
    `insert into public.owned (room_id, member_id, fid, fragrance_id, name, house, kind) values ($1, $2, $3, $4, $5, 'Creed', $6) returning id`,
    [roomId, member, fid, fragranceId, name, kind],
  );
const wear = (q: Q, member: string, fid: number | null, fragranceId: string | null, note: string | null = null, name = 'Aventus') =>
  q<{ id: string }>(
    `insert into public.wears (room_id, member_id, fid, fragrance_id, name, house, note) values ($1, $2, $3, $4, $5, 'Creed', $6) returning id`,
    [roomId, member, fid, fragranceId, name, note],
  );
const want = (q: Q, member: string, fid: number | null, fragranceId: string | null, name = 'Aventus') =>
  q(`insert into public.wants (room_id, member_id, fid, fragrance_id, name, house) values ($1, $2, $3, $4, $5, 'Creed')`,
    [roomId, member, fid, fragranceId, name]);

type Target = { member_id: string; fid: number | null; fragrance_id: string | null; name: string };
/** Ordered by name, then member_id. Member ids are random, so give rows that tests compare in order distinct names. */
const all = async <T = Target>(table: string, cols = 'member_id, fid, fragrance_id, name') =>
  (await db.query<T>(`select ${cols} from public.${table} order by name, member_id`)).rows;
const memberRow = async (id: string) =>
  (await db.query<Record<string, unknown>>('select bio, signature_fid, signature_fragrance_id, signature_name, signature_house from public.members where id = $1', [id])).rows[0];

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

describe('migration 008: RLS on owned and wears', () => {
  it("members read everyone's rows; each writes only their own", async () => {
    await as(OWNER, (q) => own(q, ownerMember, 100, null));
    await as(FRIEND, (q) => own(q, friendMember, null, bottleId, 'sample'));
    await as(OWNER, (q) => wear(q, ownerMember, 100, null, 'Office'));
    await as(FRIEND, (q) => wear(q, friendMember, null, bottleId));

    for (const t of ['owned', 'wears']) {
      const seen = await as(FRIEND, (q) => q(`select 1 from public.${t} where room_id = $1`, [roomId]));
      expect(seen.rows).toHaveLength(2);
    }

    await expect(as(FRIEND, (q) => own(q, ownerMember, 200, null))).rejects.toThrow(/row-level security/);
    await expect(as(FRIEND, (q) => wear(q, ownerMember, 200, null))).rejects.toThrow(/row-level security/);

    for (const t of ['owned', 'wears']) {
      const theirs = await as(FRIEND, (q) => q(`delete from public.${t} where member_id = $1 returning id`, [ownerMember]));
      expect(theirs.rows).toHaveLength(0);
      const mine = await as(FRIEND, (q) => q(`delete from public.${t} where member_id = $1 returning id`, [friendMember]));
      expect(mine.rows).toHaveLength(1);
      expect(await all(t)).toHaveLength(1);
    }
  });

  it('owned: you can change only `kind`, and only on your own rows', async () => {
    const mine = (await as(OWNER, (q) => own(q, ownerMember, 100, null))).rows[0].id;
    const theirs = (await as(FRIEND, (q) => own(q, friendMember, 100, null))).rows[0].id;

    const ok = await as(OWNER, (q) => q(`update public.owned set kind = 'decant' where id = $1 returning kind`, [mine]));
    expect(ok.rows).toEqual([{ kind: 'decant' }]);
    const blocked = await as(OWNER, (q) => q(`update public.owned set kind = 'sample' where id = $1 returning id`, [theirs]));
    expect(blocked.rows).toHaveLength(0);
    expect(await all('owned', 'kind, member_id, name')).toEqual(
      expect.arrayContaining([{ kind: 'decant', member_id: ownerMember, name: 'Aventus' }, { kind: 'bottle', member_id: friendMember, name: 'Aventus' }]),
    );

    for (const col of ['fragrance_id', 'fid', 'name', 'member_id', 'room_id', 'created_at']) {
      const value = col === 'fid' ? '5' : col === 'fragrance_id' ? `'${bottleId}'` : col === 'name' ? `'X'` : col === 'created_at' ? 'now()' : `'${friendMember}'`;
      await expect(as(OWNER, (q) => q(`update public.owned set ${col} = ${value} where id = $1`, [mine]))).rejects.toThrow(/permission denied/);
    }
    await expect(as(OWNER, (q) => q(`update public.owned set kind = 'magnum' where id = $1`, [mine]))).rejects.toThrow(/check constraint/);
  });

  it('wears: no client updates at all', async () => {
    const id = (await as(OWNER, (q) => wear(q, ownerMember, 100, null))).rows[0].id;
    await expect(as(OWNER, (q) => q(`update public.wears set note = 'edited' where id = $1`, [id]))).rejects.toThrow(/permission denied/);
    await expect(as(OWNER, (q) => q(`update public.wears set worn_at = now() where id = $1`, [id]))).rejects.toThrow(/permission denied/);
  });

  it('a non-member sees nothing and can write nothing, even naming a real member id', async () => {
    await as(OWNER, (q) => own(q, ownerMember, 100, null));
    await as(OWNER, (q) => wear(q, ownerMember, 100, null));
    for (const t of ['owned', 'wears']) {
      expect((await as(STRANGER, (q) => q(`select 1 from public.${t}`))).rows).toHaveLength(0);
      expect((await as(STRANGER, (q) => q(`delete from public.${t} returning id`))).rows).toHaveLength(0);
    }
    await expect(as(STRANGER, (q) => own(q, ownerMember, 300, null))).rejects.toThrow(/row-level security/);
    await expect(as(STRANGER, (q) => wear(q, ownerMember, 300, null))).rejects.toThrow(/row-level security/);
    const upd = await as(STRANGER, (q) => q(`update public.owned set kind = 'sample' returning id`));
    expect(upd.rows).toHaveLength(0);
    const prof = await as(STRANGER, (q) => q(`update public.members set bio = 'pwned' returning id`));
    expect(prof.rows).toHaveLength(0);
    expect((await memberRow(ownerMember)).bio).toBeNull();
  });

  it('an uninvited member loses their collection and diary (audit-logged)', async () => {
    await as(FRIEND, (q) => own(q, friendMember, 100, null));
    await as(FRIEND, (q) => wear(q, friendMember, 100, null));
    await as(OWNER, (q) => q('delete from public.invites where room_id = $1 and email = $2', [roomId, FRIEND.email]));
    expect(await all('owned')).toHaveLength(0);
    expect(await all('wears')).toHaveLength(0);
    const logged = await db.query<{ table_name: string }>(`select table_name from public.audit_log where table_name in ('owned', 'wears') order by table_name`);
    expect(logged.rows.map((r) => r.table_name)).toEqual(['owned', 'wears']);
  });

  it('signed-out clients have no access', async () => {
    for (const t of ['owned', 'wears']) {
      await expect(db.transaction(async (tx) => {
        await tx.query('set local role anon');
        await tx.query(`select * from public.${t}`);
      })).rejects.toThrow(/permission denied/);
    }
  });
});

describe('migration 008: constraints', () => {
  it('owned: one entry per member per fid and per bottle; others may own the same', async () => {
    await as(OWNER, (q) => own(q, ownerMember, 100, null));
    await expect(as(OWNER, (q) => own(q, ownerMember, 100, null, 'sample'))).rejects.toThrow(/duplicate key/);
    await as(OWNER, (q) => own(q, ownerMember, null, bottleId));
    await expect(as(OWNER, (q) => own(q, ownerMember, null, bottleId))).rejects.toThrow(/duplicate key/);
    await as(FRIEND, (q) => own(q, friendMember, 100, null));
    await as(FRIEND, (q) => own(q, friendMember, null, bottleId));
    expect(await all('owned')).toHaveLength(4);
  });

  it('owned: needs a target, a known kind, a name and a house', async () => {
    await expect(as(OWNER, (q) => own(q, ownerMember, null, null))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => own(q, ownerMember, 5, null, 'tester'))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => own(q, ownerMember, 5, null, 'bottle', ' '))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => own(q, ownerMember, 0, null))).rejects.toThrow(/check constraint/);
  });

  it('wears: several a day are fine; note is null or 1–140 characters', async () => {
    await as(OWNER, (q) => wear(q, ownerMember, 100, null));
    await as(OWNER, (q) => wear(q, ownerMember, 100, null, 'Again after the gym'));
    await as(OWNER, (q) => wear(q, ownerMember, 100, null, 'x'.repeat(140)));
    expect(await all('wears')).toHaveLength(3);
    await expect(as(OWNER, (q) => wear(q, ownerMember, 100, null, '   '))).rejects.toThrow(/check constraint/);
    await expect(as(OWNER, (q) => wear(q, ownerMember, 100, null, 'x'.repeat(141)))).rejects.toThrow(/check constraint/);
    const at = await db.query<{ ok: boolean }>('select bool_and(worn_at <= now()) as ok from public.wears');
    expect(at.rows[0].ok).toBe(true);
  });

  it("can't point at a bottle or a member in another room", async () => {
    const other = await as(FRIEND, async (q) => {
      const r = (await q<{ id: string }>(`select * from public.create_room('Other', 'Ken')`)).rows[0].id;
      const m = (await q<{ id: string }>('select id from public.members where room_id = $1 and user_id = auth.uid()', [r])).rows[0].id;
      return (await q<{ id: string }>(`insert into public.fragrances (room_id, name, house, added_by) values ($1, 'X', 'Y', $2) returning id`, [r, m])).rows[0].id;
    });
    await expect(as(FRIEND, (q) => own(q, friendMember, null, other))).rejects.toThrow(/foreign key/);
    await expect(as(FRIEND, (q) => wear(q, friendMember, null, other))).rejects.toThrow(/foreign key/);
    await expect(as(FRIEND, (q) => q(`update public.members set signature_fragrance_id = $1, signature_name = 'X', signature_house = 'Y' where id = $2`, [other, friendMember])))
      .rejects.toThrow(/foreign key/);
  });
});

describe('migration 008: collection and want-to-smell', () => {
  it("adding to your collection removes only your own want, by fid or by bottle", async () => {
    await as(OWNER, (q) => want(q, ownerMember, 100, null, 'A by fid'));
    await as(OWNER, (q) => want(q, ownerMember, null, bottleId, 'B by bottle'));
    await as(OWNER, (q) => want(q, ownerMember, 300, null, 'C other'));
    await as(FRIEND, (q) => want(q, friendMember, 100, null, 'A by fid'));
    await as(FRIEND, (q) => want(q, friendMember, null, bottleId, 'B by bottle'));

    await as(OWNER, (q) => own(q, ownerMember, 100, null));
    await as(OWNER, (q) => own(q, ownerMember, null, bottleId));

    expect(await all('wants')).toEqual([
      { member_id: friendMember, fid: 100, fragrance_id: null, name: 'A by fid' },
      { member_id: friendMember, fid: null, fragrance_id: bottleId, name: 'B by bottle' },
      { member_id: ownerMember, fid: 300, fragrance_id: null, name: 'C other' },
    ]);
  });

  it('changing kind leaves wants alone; ranking leaves the collection and diary alone', async () => {
    const id = (await as(OWNER, (q) => own(q, ownerMember, null, bottleId))).rows[0].id;
    await as(OWNER, (q) => want(q, ownerMember, 100, null, 'Later want'));
    await as(OWNER, (q) => q(`update public.owned set kind = 'sample' where id = $1`, [id]));
    expect(await all('wants')).toHaveLength(1);

    await as(OWNER, (q) => wear(q, ownerMember, null, bottleId));
    await as(OWNER, (q) => q(`insert into public.rankings (room_id, member_id, fragrance_id, tier) values ($1, $2, $3, 'A')`, [roomId, ownerMember, bottleId]));
    await as(OWNER, (q) => q(`update public.rankings set tier = 'S' where member_id = $1`, [ownerMember]));
    expect(await all('owned')).toHaveLength(1);
    expect(await all('wears')).toHaveLength(1);
  });
});

describe('migration 008: removing a bottle', () => {
  it('owned: catalog entries stay unlinked, bottle-only entries go; wears all stay, unlinked', async () => {
    await as(OWNER, (q) => own(q, ownerMember, null, bottleId, 'bottle', 'A bottle only'));
    await as(FRIEND, (q) => own(q, friendMember, 100, bottleId, 'decant', 'B catalog'));
    await as(OWNER, (q) => wear(q, ownerMember, null, bottleId, null, 'A bottle only'));
    await as(FRIEND, (q) => wear(q, friendMember, 100, bottleId, 'nice', 'B catalog'));
    await as(OWNER, (q) => q(`update public.members set signature_fragrance_id = $1, signature_name = 'Green Irish Tweed', signature_house = 'Creed' where id = $2`, [bottleId, ownerMember]));

    const del = await as(OWNER, (q) => q('delete from public.fragrances where id = $1 returning id', [bottleId]));
    expect(del.rows).toHaveLength(1);

    expect(await all('owned')).toEqual([{ member_id: friendMember, fid: 100, fragrance_id: null, name: 'B catalog' }]);
    expect(await all('wears')).toEqual([
      { member_id: ownerMember, fid: null, fragrance_id: null, name: 'A bottle only' },
      { member_id: friendMember, fid: 100, fragrance_id: null, name: 'B catalog' },
    ]);
    // The signature keeps its name and house; only the link goes.
    expect(await memberRow(ownerMember)).toEqual({
      bio: null, signature_fid: null, signature_fragrance_id: null, signature_name: 'Green Irish Tweed', signature_house: 'Creed',
    });
    const logged = await db.query(`select 1 from public.audit_log where table_name = 'owned'`);
    expect(logged.rows).toHaveLength(1);
  });

  it('a member who may not remove the bottle leaves everything alone', async () => {
    await as(FRIEND, (q) => own(q, friendMember, null, bottleId));
    await as(FRIEND, (q) => wear(q, friendMember, null, bottleId));
    const del = await as(FRIEND, (q) => q('delete from public.fragrances where id = $1 returning id', [bottleId]));
    expect(del.rows).toHaveLength(0);
    expect(await all('owned', 'fragrance_id')).toEqual([{ fragrance_id: bottleId }]);
    expect(await all('wears', 'fragrance_id')).toEqual([{ fragrance_id: bottleId }]);
  });

  it('deleting the room takes everything with it, logged in the audit log', async () => {
    await as(FRIEND, (q) => own(q, friendMember, 100, bottleId));
    await as(OWNER, (q) => wear(q, ownerMember, null, bottleId));
    await as(OWNER, (q) => q(`update public.members set bio = 'Hi', signature_fragrance_id = $1, signature_name = 'GIT', signature_house = 'Creed' where id = $2`, [bottleId, ownerMember]));
    await as(OWNER, (q) => q('delete from public.rooms where id = $1', [roomId]));
    expect(await all('owned')).toHaveLength(0);
    expect(await all('wears')).toHaveLength(0);
    const logged = await db.query<{ table_name: string }>(`select table_name from public.audit_log where table_name in ('owned', 'wears')`);
    expect(logged.rows).toHaveLength(2);
    // The member row is logged with its profile intact, so a restore can bring it back.
    const member = await db.query<{ old_row: Record<string, unknown> }>(`select old_row from public.audit_log where table_name = 'members' and old_row->>'id' = $1`, [ownerMember]);
    expect(member.rows[0].old_row).toMatchObject({ bio: 'Hi', signature_fragrance_id: bottleId });
  });
});

describe('migration 008: link_wants links collections, diaries and signatures', () => {
  it("links every member's rows for the fid to the new bottle", async () => {
    await as(OWNER, (q) => own(q, ownerMember, 100, null, 'decant', 'A'));
    await as(FRIEND, (q) => own(q, friendMember, 200, null, 'bottle', 'B other fid'));
    await as(OWNER, (q) => wear(q, ownerMember, 100, null, null, 'A owner'));
    await as(FRIEND, (q) => wear(q, friendMember, 100, null, null, 'A friend'));
    await as(FRIEND, (q) => q(`update public.members set signature_fid = 100, signature_name = 'Aventus', signature_house = 'Creed' where id = $1`, [friendMember]));
    await as(OWNER, (q) => q(`update public.members set signature_fid = 200, signature_name = 'Other', signature_house = 'Creed' where id = $1`, [ownerMember]));

    const newBottle = await addBottle(FRIEND, friendMember, 'Aventus');
    await as(FRIEND, (q) => q('select * from public.link_wants($1, $2, 100)', [roomId, newBottle]));

    expect((await all('owned')).map((r) => r.fragrance_id)).toEqual([newBottle, null]);
    expect((await all('wears')).map((r) => r.fragrance_id)).toEqual([newBottle, newBottle]);
    expect((await memberRow(friendMember)).signature_fragrance_id).toBe(newBottle);
    expect((await memberRow(ownerMember)).signature_fragrance_id).toBeNull();
  });

  it('keeps a member who already owns the bottle itself at one entry, and clears wants of new owners', async () => {
    const newBottle = await addBottle(OWNER, ownerMember, 'Aventus');
    await as(OWNER, (q) => own(q, ownerMember, 100, null, 'bottle', 'A2 owner catalog'));
    await as(OWNER, (q) => own(q, ownerMember, null, newBottle, 'sample', 'B bottle'));
    // Friend owns the catalog perfume and (oddly) still wants the bottle, plus wants it by fid again.
    await as(FRIEND, (q) => own(q, friendMember, 100, null, 'bottle', 'A1 friend catalog'));
    await as(FRIEND, (q) => want(q, friendMember, null, newBottle, 'C bottle want'));
    await as(FRIEND, (q) => want(q, friendMember, 100, null, 'D fid want'));

    const linked = await as(OWNER, (q) => q('select * from public.link_wants($1, $2, 100)', [roomId, newBottle]));
    expect(linked.rows).toHaveLength(0);
    expect(await all('owned')).toEqual([
      { member_id: friendMember, fid: 100, fragrance_id: newBottle, name: 'A1 friend catalog' },
      { member_id: ownerMember, fid: 100, fragrance_id: null, name: 'A2 owner catalog' },
      { member_id: ownerMember, fid: null, fragrance_id: newBottle, name: 'B bottle' },
    ]);
    expect(await all('wants')).toEqual([]);
  });

  it('still links wants as in 007 and refuses non-members', async () => {
    await as(FRIEND, (q) => want(q, friendMember, 100, null));
    const newBottle = await addBottle(FRIEND, friendMember, 'Aventus');
    const linked = await as(FRIEND, (q) => q<{ member_id: string }>('select * from public.link_wants($1, $2, 100)', [roomId, newBottle]));
    expect(linked.rows.map((r) => r.member_id)).toEqual([friendMember]);
    await expect(as(STRANGER, (q) => q('select * from public.link_wants($1, $2, 100)', [roomId, newBottle]))).rejects.toThrow(/Not a member/);
  });
});

describe('migration 008: profile columns on members', () => {
  it('you can set your own bio and signature, and nobody else’s', async () => {
    const mine = await as(FRIEND, (q) => q(
      `update public.members set bio = 'Mostly vetiver', signature_fid = 100, signature_fragrance_id = $1, signature_name = 'GIT', signature_house = 'Creed' where id = $2 returning id`,
      [bottleId, friendMember]));
    expect(mine.rows).toHaveLength(1);
    expect(await memberRow(friendMember)).toEqual({
      bio: 'Mostly vetiver', signature_fid: 100, signature_fragrance_id: bottleId, signature_name: 'GIT', signature_house: 'Creed',
    });

    const theirs = await as(FRIEND, (q) => q(`update public.members set bio = 'hacked' where id = $1 returning id`, [ownerMember]));
    expect(theirs.rows).toHaveLength(0);
    expect((await memberRow(ownerMember)).bio).toBeNull();
  });

  it('only the profile columns and display_name are writable', async () => {
    for (const [col, value] of [['room_id', `'${roomId}'`], ['user_id', `'${OWNER.id}'`], ['email', `'x@example.com'`], ['joined_at', 'now()']]) {
      await expect(as(FRIEND, (q) => q(`update public.members set ${col} = ${value} where id = $1`, [friendMember]))).rejects.toThrow(/permission denied/);
    }
  });

  it('an uninvited member can no longer edit their profile', async () => {
    await as(OWNER, (q) => q('delete from public.invites where room_id = $1 and email = $2', [roomId, FRIEND.email]));
    const r = await as(FRIEND, (q) => q(`update public.members set bio = 'still here?' returning id`));
    expect(r.rows).toHaveLength(0);
  });

  it('bio: null, or 1–280 characters after trimming', async () => {
    const set = (bio: string | null) => as(FRIEND, (q) => q('update public.members set bio = $1 where id = $2', [bio, friendMember]));
    await set('x'.repeat(280));
    await set('  padded  ');
    await set(null);
    await expect(set('x'.repeat(281))).rejects.toThrow(/check constraint/);
    await expect(set('   ')).rejects.toThrow(/check constraint/);
    await expect(set('')).rejects.toThrow(/check constraint/);
  });

  it('signature: name and house are required whenever a fid or bottle is set', async () => {
    const set = (fid: number | null, frag: string | null, name: string | null, house: string | null) =>
      as(FRIEND, (q) => q(
        'update public.members set signature_fid = $1, signature_fragrance_id = $2, signature_name = $3, signature_house = $4 where id = $5',
        [fid, frag, name, house, friendMember]));
    await expect(set(100, null, null, null)).rejects.toThrow(/members_signature_named/);
    await expect(set(null, bottleId, 'GIT', null)).rejects.toThrow(/members_signature_named/);
    await expect(set(100, null, ' ', 'Creed')).rejects.toThrow(/check constraint/);
    await expect(set(0, null, 'A', 'B')).rejects.toThrow(/check constraint/);
    await set(100, null, 'Aventus', 'Creed');
    await set(null, null, null, null);
    expect(await memberRow(friendMember)).toEqual({
      bio: null, signature_fid: null, signature_fragrance_id: null, signature_name: null, signature_house: null,
    });
  });
});

describe('migration 008: realtime', () => {
  it('publishes owned and wears (members already was)', async () => {
    const r = await db.query<{ tablename: string }>(
      `select tablename from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('owned', 'wears', 'members') order by tablename`);
    expect(r.rows.map((x) => x.tablename)).toEqual(['members', 'owned', 'wears']);
  });
});
