// Live RLS check against your real Supabase project (complements the offline PGlite tests).
// Creates two throwaway password users, has one build a room, and confirms the other —
// signed in with the public anon key, exactly like the browser — can't read or write it.
// Cleans up after itself.
//
//   npm run verify-rls -- --project=<ref>
//
// Requires the Email provider enabled (it is by default) and SUPABASE_SERVICE_ROLE_KEY.
// Needs migrations 007 (wants) and 008 (owned, wears, member profiles) applied first.
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { ensureUser, serviceClient } from './env';
import { assertProject } from './lib/project-guard';

const { admin, url, anonKey } = serviceClient();
assertProject(url);
if (!anonKey) {
  console.error('Missing VITE_SUPABASE_ANON_KEY');
  process.exit(1);
}

let failures = 0;
function check(label: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}

async function signedIn(email: string, password: string) {
  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

async function main() {
  const tag = randomUUID().slice(0, 8);
  const password = `pw-${randomUUID()}`;
  const ownerUser = await ensureUser(admin, `rls-owner-${tag}@example.com`, 'RLS Owner', password);
  const outsiderUser = await ensureUser(admin, `rls-outsider-${tag}@example.com`, 'RLS Outsider', password);

  try {
    const owner = await signedIn(ownerUser.email!, password);
    const outsider = await signedIn(outsiderUser.email!, password);

    const { data: room, error: roomErr } = await owner.rpc('create_room', { p_name: 'RLS check', p_display_name: 'Owner' });
    if (roomErr) throw roomErr;
    const { data: me } = await owner.from('members').select('id').eq('room_id', room.id).single();
    const { data: frag, error: fErr } = await owner
      .from('fragrances')
      .insert({ room_id: room.id, name: 'Test', house: 'Test', added_by: me!.id })
      .select()
      .single();
    if (fErr) throw fErr;
    await owner.from('rankings').insert({ room_id: room.id, member_id: me!.id, fragrance_id: frag.id, tier: 'S' });
    const { error: wErr } = await owner.from('wants').insert({ room_id: room.id, member_id: me!.id, fid: 1, name: 'Want', house: 'Test' });
    if (wErr) throw wErr;
    const { data: ownedRow, error: oAddErr } = await owner
      .from('owned')
      .insert({ room_id: room.id, member_id: me!.id, fragrance_id: frag.id, name: 'Test', house: 'Test' })
      .select('id')
      .single();
    if (oAddErr) throw oAddErr;
    const ownedId = ownedRow?.id as string | undefined;
    const { error: wearErr } = await owner.from('wears').insert({ room_id: room.id, member_id: me!.id, fragrance_id: frag.id, name: 'Test', house: 'Test' });
    if (wearErr) throw wearErr;

    for (const table of ['fragrances', 'rankings', 'members', 'invites', 'wants', 'owned', 'wears'] as const) {
      const { data, error } = await outsider.from(table).select('*').eq('room_id', room.id);
      check(`outsider cannot read ${table}`, !error && data!.length === 0, error?.message ?? `${data!.length} rows`);
    }
    const { data: rooms } = await outsider.from('rooms').select('*').eq('id', room.id);
    check('outsider cannot see the room', rooms!.length === 0);

    const join = await outsider.from('members').insert({ room_id: room.id, display_name: 'Sneaky' });
    check('outsider cannot join', !!join.error, join.error?.message);
    const add = await outsider.from('fragrances').insert({ room_id: room.id, name: 'X', house: 'Y' });
    check('outsider cannot add fragrances', !!add.error, add.error?.message);
    const inv = await outsider.from('invites').insert({ room_id: room.id, email: outsiderUser.email });
    check('outsider cannot invite themselves', !!inv.error, inv.error?.message);
    await outsider.from('rankings').delete().eq('room_id', room.id);
    const { data: still } = await owner.from('rankings').select('*').eq('room_id', room.id);
    check("outsider cannot delete the owner's rankings", still!.length === 1);
    const wantAdd = await outsider.from('wants').insert({ room_id: room.id, member_id: me!.id, fid: 2, name: 'X', house: 'Y' });
    check('outsider cannot add to a want list', !!wantAdd.error, wantAdd.error?.message);
    const link = await outsider.rpc('link_wants', { p_room: room.id, p_fragrance: frag.id, p_fid: 1 });
    check('outsider cannot link wants', !!link.error, link.error?.message);

    const anon = createClient(url, anonKey, { auth: { persistSession: false } });
    const anonRead = await anon.from('fragrances').select('*').eq('room_id', room.id);
    check('signed-out client cannot read', !!anonRead.error || anonRead.data!.length === 0, anonRead.error?.message);

    await owner.from('invites').insert({ room_id: room.id, email: outsiderUser.email });
    const joined = await outsider.from('members').insert({ room_id: room.id, display_name: 'Friend' });
    check('after invite: can join', !joined.error, joined.error?.message);
    const { data: visible } = await outsider.from('fragrances').select('*').eq('room_id', room.id);
    check('after invite: can read fragrances', visible!.length === 1);
    const { data: theirWants } = await outsider.from('wants').select('*').eq('room_id', room.id);
    check("after invite: can read the owner's want list", theirWants?.length === 1);
    const wantDel = await outsider.from('wants').delete().eq('room_id', room.id).select('id');
    check("member cannot remove the owner's wants", !!wantDel.error || wantDel.data!.length === 0, wantDel.error?.message);
    const wantUpd = await outsider.from('wants').update({ name: 'Hijacked' }).eq('room_id', room.id).select('id');
    check('member cannot update wants', !!wantUpd.error || wantUpd.data!.length === 0, wantUpd.error?.message);

    // Profiles (migration 008): collections, wear diaries, bio and signature.
    const { data: ownedRows, error: oErr } = await owner.from('owned').select('*').eq('id', ownedId!);
    check('owner can read their collection', !oErr && ownedRows!.length === 1, oErr?.message);
    const { data: seenOwned } = await outsider.from('owned').select('*').eq('room_id', room.id);
    check("after invite: can read the owner's collection", seenOwned?.length === 1);
    const { data: seenWears } = await outsider.from('wears').select('*').eq('room_id', room.id);
    check("after invite: can read the owner's wear diary", seenWears?.length === 1);
    const ownedAdd = await outsider.from('owned').insert({ room_id: room.id, member_id: me!.id, fid: 3, name: 'X', house: 'Y' });
    check("member cannot add to the owner's collection", !!ownedAdd.error, ownedAdd.error?.message);
    const ownedKind = await outsider.from('owned').update({ kind: 'sample' }).eq('room_id', room.id).select('id');
    check("member cannot change the owner's collection", !!ownedKind.error || ownedKind.data!.length === 0, ownedKind.error?.message);
    const ownedDel = await outsider.from('owned').delete().eq('room_id', room.id).select('id');
    check("member cannot remove from the owner's collection", !!ownedDel.error || ownedDel.data!.length === 0, ownedDel.error?.message);
    const ownedName = await owner.from('owned').update({ name: 'Renamed' }).eq('id', ownedId!).select('id');
    check('owner cannot change anything but kind', !!ownedName.error, ownedName.error?.message);
    const ownedOwnKind = await owner.from('owned').update({ kind: 'decant' }).eq('id', ownedId!).select('kind');
    check('owner can change kind', !ownedOwnKind.error && ownedOwnKind.data?.[0]?.kind === 'decant', ownedOwnKind.error?.message);
    const wearAdd = await outsider.from('wears').insert({ room_id: room.id, member_id: me!.id, fid: 3, name: 'X', house: 'Y' });
    check("member cannot log a wear for the owner", !!wearAdd.error, wearAdd.error?.message);
    const wearDel = await outsider.from('wears').delete().eq('room_id', room.id).select('id');
    check("member cannot remove the owner's wears", !!wearDel.error || wearDel.data!.length === 0, wearDel.error?.message);
    const wearUpd = await owner.from('wears').update({ note: 'edited' }).eq('room_id', room.id).select('id');
    check('nobody can update wears', !!wearUpd.error || wearUpd.data!.length === 0, wearUpd.error?.message);
    const bioTheirs = await outsider.from('members').update({ bio: 'Hijacked' }).eq('id', me!.id).select('id');
    check("member cannot edit the owner's profile", !!bioTheirs.error || bioTheirs.data!.length === 0, bioTheirs.error?.message);
    const bioMine = await outsider.from('members').update({ bio: 'Hello' }).eq('room_id', room.id).eq('user_id', outsiderUser.id).select('bio');
    check('member can edit their own bio', !bioMine.error && bioMine.data?.[0]?.bio === 'Hello', bioMine.error?.message);

    await owner.from('invites').delete().eq('room_id', room.id).eq('email', outsiderUser.email!);
    const { data: revoked } = await outsider.from('fragrances').select('*').eq('room_id', room.id);
    check('after uninvite: access revoked', revoked!.length === 0);

    await owner.from('rooms').update({ join_by_code: false }).eq('id', room.id);
    const closed = await outsider.rpc('join_room_by_code', { p_code: room.code, p_display_name: 'Coder' });
    check('code join refused when invite-only', !!closed.error, closed.error?.message);
    const flip = await outsider.from('rooms').update({ join_by_code: true }).eq('id', room.id).select();
    check('non-owner cannot reopen the room', !!flip.error || flip.data!.length === 0);

    await owner.from('rooms').update({ join_by_code: true }).eq('id', room.id);
    const open = await outsider.rpc('join_room_by_code', { p_code: room.code, p_display_name: 'Coder' });
    check('code join works when the owner allows it', !open.error, open.error?.message);
    const { data: viaCode } = await outsider.from('fragrances').select('*').eq('room_id', room.id);
    check('after code join: can read fragrances', viaCode!.length === 1);
    const removed = await outsider.from('fragrances').delete().eq('id', frag.id).select();
    const { data: kept } = await owner.from('fragrances').select('id').eq('id', frag.id);
    check('member cannot remove a fragrance', removed.data?.length === 0 && kept!.length === 1, removed.error?.message);

    await admin.from('rooms').delete().eq('id', room.id);
  } finally {
    await admin.auth.admin.deleteUser(ownerUser.id);
    await admin.auth.admin.deleteUser(outsiderUser.id);
  }

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll RLS checks passed.');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
