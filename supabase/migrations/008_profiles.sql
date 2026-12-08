-- Member profiles: a collection (what each member owns), a wear diary, and a short bio and
-- signature scent on each member. Everyone in the room can read all of it; each member writes
-- only their own.
--
-- APPLY BY HAND: first run `npm run backup`, then paste this whole file into the Supabase SQL
-- Editor and click Run. Do this BEFORE deploying the frontend that uses it. Needs 005 (audit log)
-- and 007 (wants).
--
-- Additive: two new tables (owned, wears), five nullable columns on members, a wider UPDATE
-- grant on members (the new columns only), one BEFORE DELETE trigger on fragrances that only
-- touches public.owned, and a new body for link_wants (same signature and return type, so the
-- deployed frontend keeps working and starts linking the new rows too).
--
-- Targets work as in 007: a Fragrantica catalog perfume (fid), a room bottle (fragrance_id), or
-- both once the catalog perfume has been added to the room. name/house are copied in so a row
-- still reads after its bottle is removed.
--
-- Rules the database keeps, on every device:
--   * adding to your collection removes YOUR want-to-smell entry for the same perfume (same fid
--     or same bottle), also when linking later points your collection entry at a bottle;
--   * ranking a bottle touches neither the collection nor the diary;
--   * removing a bottle: collection entries behave like wants (a fid keeps the entry, unlinked;
--     bottle-only entries go). Diary entries ALWAYS stay, unlinked; name/house keep them readable.
--     A signature scent's bottle link goes null; its fid, name and house stay.
--   * members may change only these columns of their own member row: display_name (001), bio and
--     the signature_* columns. Collection rows: only `kind`. Diary rows: no updates.

begin;

-- ---------------------------------------------------------------------------
-- members: bio and signature scent
-- ---------------------------------------------------------------------------

alter table public.members
  add column bio                     text check (bio is null or char_length(btrim(bio)) between 1 and 280),
  add column signature_fid           int  check (signature_fid > 0),
  add column signature_fragrance_id  uuid,
  add column signature_name          text check (signature_name is null or char_length(btrim(signature_name)) between 1 and 80),
  add column signature_house         text check (signature_house is null or char_length(btrim(signature_house)) between 1 and 60),
  -- A signature that points anywhere has a name and house to show.
  add constraint members_signature_named check (
    (signature_fid is null and signature_fragrance_id is null)
    or (signature_name is not null and signature_house is not null)
  ),
  -- Same room as the member. Removing the bottle clears only the link.
  add constraint members_signature_fragrance_fkey foreign key (signature_fragrance_id, room_id)
    references public.fragrances (id, room_id) on delete set null (signature_fragrance_id);

create index members_signature_fragrance_idx on public.members (signature_fragrance_id) where signature_fragrance_id is not null;

-- 001 grants UPDATE (display_name) only. members_update (001) already limits updates to your own
-- row while you are a member (using: user_id = auth.uid() and is_room_member; check: user_id =
-- auth.uid()), and room_id/user_id/email stay ungranted, so a row can't be moved or taken over.
grant update (bio, signature_fid, signature_fragrance_id, signature_name, signature_house) on public.members to authenticated;

-- ---------------------------------------------------------------------------
-- owned: a member's collection
-- ---------------------------------------------------------------------------

create table public.owned (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete cascade,
  member_id     uuid not null,
  fid           int check (fid > 0),
  fragrance_id  uuid,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  house         text not null check (char_length(btrim(house)) between 1 and 60),
  kind          text not null default 'bottle' check (kind in ('bottle', 'decant', 'sample')),
  created_at    timestamptz not null default now(),
  check (fid is not null or fragrance_id is not null),
  foreign key (member_id, room_id) references public.members (id, room_id) on delete cascade,
  foreign key (fragrance_id, room_id) references public.fragrances (id, room_id) on delete set null (fragrance_id)
);

-- One entry per perfume per member, whichever way it was added.
create unique index owned_member_fid_key       on public.owned (member_id, fid)          where fid is not null;
create unique index owned_member_fragrance_key on public.owned (member_id, fragrance_id) where fragrance_id is not null;
create index owned_room_idx      on public.owned (room_id);
create index owned_fragrance_idx on public.owned (fragrance_id) where fragrance_id is not null;
create index owned_room_fid_idx  on public.owned (room_id, fid) where fid is not null;

-- ---------------------------------------------------------------------------
-- wears: the wear diary. No fid-or-fragrance_id check: an entry outlives its bottle.
-- ---------------------------------------------------------------------------

create table public.wears (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete cascade,
  member_id     uuid not null,
  fid           int check (fid > 0),
  fragrance_id  uuid,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  house         text not null check (char_length(btrim(house)) between 1 and 60),
  note          text check (note is null or char_length(btrim(note)) between 1 and 140),
  worn_at       timestamptz not null default now(),
  foreign key (member_id, room_id) references public.members (id, room_id) on delete cascade,
  foreign key (fragrance_id, room_id) references public.fragrances (id, room_id) on delete set null (fragrance_id)
);

create index wears_room_worn_idx  on public.wears (room_id, worn_at desc);
create index wears_member_idx     on public.wears (member_id);
create index wears_fragrance_idx  on public.wears (fragrance_id) where fragrance_id is not null;
create index wears_room_fid_idx   on public.wears (room_id, fid) where fid is not null;

-- ---------------------------------------------------------------------------
-- Triggers. SECURITY DEFINER, as in 007: they change rows RLS would hide from the caller.
-- ---------------------------------------------------------------------------

-- Bottle removed: collection entries with no fid have nothing left to point at, so they go.
-- Runs BEFORE the delete, so the FK's SET NULL afterwards only meets entries with a fid.
create function public.drop_bottle_only_owned() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.owned o where o.fragrance_id = old.id and o.fid is null;
  return old;
end;
$$;

create trigger fragrances_drop_bottle_owned
before delete on public.fragrances
for each row execute function public.drop_bottle_only_owned();

-- In my collection now: it's no longer something I want to smell. Fires on insert, and when
-- linking points an entry at a bottle (link_wants); clients can only update `kind`.
create function public.clear_want_on_own() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.wants w
  where w.member_id = new.member_id
    and ((new.fid is not null and w.fid = new.fid)
      or (new.fragrance_id is not null and w.fragrance_id = new.fragrance_id));
  return null;
end;
$$;

create trigger owned_clear_want
after insert on public.owned
for each row execute function public.clear_want_on_own();

create trigger owned_clear_want_on_link
after update of fragrance_id on public.owned
for each row when (new.fragrance_id is not null and new.fragrance_id is distinct from old.fragrance_id)
execute function public.clear_want_on_own();

-- Removed rows go to the audit log like every other app table (005).
create trigger audit_owned after delete on public.owned for each row execute function public.audit_old_row();
create trigger audit_wears after delete on public.wears for each row execute function public.audit_old_row();

revoke execute on function public.drop_bottle_only_owned() from public, anon, authenticated;
revoke execute on function public.clear_want_on_own()      from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- link_wants, extended. Same signature and return type as 007, so the frontend that is live now
-- keeps working, and every bottle added from a catalog fid (by any version of the app) also links
-- collections, diaries and signature scents. It still returns only the wants it linked; the new
-- frontend mirrors the other links locally and realtime confirms them.
-- ---------------------------------------------------------------------------

create or replace function public.link_wants(p_room uuid, p_fragrance uuid, p_fid int) returns setof public.wants
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room) then
    raise exception 'Not a member of this room' using errcode = '42501';
  end if;
  if not exists (select 1 from public.fragrances f where f.id = p_fragrance and f.room_id = p_room) then
    raise exception 'That fragrance is not in this room' using errcode = 'P0002';
  end if;

  -- Collections first: linking fires owned_clear_want_on_link, so a member who owns the perfume
  -- loses any want for the bottle before wants are linked below.
  update public.owned o set fragrance_id = p_fragrance
  where o.room_id = p_room and o.fid = p_fid and o.fragrance_id is null
    -- Someone who already has the bottle itself in their collection keeps that one entry.
    and not exists (select 1 from public.owned x where x.member_id = o.member_id and x.fragrance_id = p_fragrance);

  update public.wears w set fragrance_id = p_fragrance
  where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null;

  update public.members m set signature_fragrance_id = p_fragrance
  where m.room_id = p_room and m.signature_fid = p_fid and m.signature_fragrance_id is null;

  -- Wants, unchanged from 007.
  delete from public.wants w
  where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null
    and exists (select 1 from public.rankings r where r.member_id = w.member_id and r.fragrance_id = p_fragrance);

  return query
  with linked as (
    update public.wants w set fragrance_id = p_fragrance
    where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null
      and not exists (select 1 from public.wants o where o.member_id = w.member_id and o.fragrance_id = p_fragrance)
    returning w.*
  )
  select * from linked;
end;
$$;

-- create or replace keeps 007's grants; restated so this file reads on its own.
revoke execute on function public.link_wants(uuid, uuid, int) from public, anon;
grant  execute on function public.link_wants(uuid, uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges and RLS
-- ---------------------------------------------------------------------------

revoke all on public.owned, public.wears from anon, authenticated;
grant select, insert, delete on public.owned to authenticated;
grant update (kind)          on public.owned to authenticated;
grant select, insert, delete on public.wears to authenticated;

alter table public.owned enable row level security;
alter table public.wears enable row level security;

create policy owned_select on public.owned for select to authenticated
  using (public.is_room_member(room_id));
create policy owned_insert on public.owned for insert to authenticated
  with check (public.is_room_member(room_id) and public.owns_member(member_id));
create policy owned_update on public.owned for update to authenticated
  using (public.is_room_member(room_id) and public.owns_member(member_id))
  with check (public.is_room_member(room_id) and public.owns_member(member_id));
create policy owned_delete on public.owned for delete to authenticated
  using (public.is_room_member(room_id) and public.owns_member(member_id));

create policy wears_select on public.wears for select to authenticated
  using (public.is_room_member(room_id));
create policy wears_insert on public.wears for insert to authenticated
  with check (public.is_room_member(room_id) and public.owns_member(member_id));
create policy wears_delete on public.wears for delete to authenticated
  using (public.is_room_member(room_id) and public.owns_member(member_id));

-- Realtime (postgres_changes respects the select policies). members is already published (001).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.owned, public.wears;
  end if;
end;
$$;

commit;

-- ROLLBACK (drops every collection and diary entry and every bio and signature scent; run
-- `npm run backup` first if they matter). Restores 007's link_wants.
-- begin;
-- drop trigger if exists fragrances_drop_bottle_owned on public.fragrances;
-- drop table if exists public.owned;  -- also drops its triggers and removes it from the publication
-- drop table if exists public.wears;
-- drop function if exists public.drop_bottle_only_owned();
-- drop function if exists public.clear_want_on_own();
-- revoke update (bio, signature_fid, signature_fragrance_id, signature_name, signature_house) on public.members from authenticated;
-- alter table public.members
--   drop constraint if exists members_signature_fragrance_fkey,
--   drop constraint if exists members_signature_named,
--   drop column if exists bio,
--   drop column if exists signature_fid,
--   drop column if exists signature_fragrance_id,
--   drop column if exists signature_name,
--   drop column if exists signature_house;
-- create or replace function public.link_wants(p_room uuid, p_fragrance uuid, p_fid int) returns setof public.wants
-- language plpgsql volatile security definer set search_path = '' as $$
-- begin
--   if auth.uid() is null or not public.is_room_member(p_room) then
--     raise exception 'Not a member of this room' using errcode = '42501';
--   end if;
--   if not exists (select 1 from public.fragrances f where f.id = p_fragrance and f.room_id = p_room) then
--     raise exception 'That fragrance is not in this room' using errcode = 'P0002';
--   end if;
--   delete from public.wants w
--   where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null
--     and exists (select 1 from public.rankings r where r.member_id = w.member_id and r.fragrance_id = p_fragrance);
--   return query
--   with linked as (
--     update public.wants w set fragrance_id = p_fragrance
--     where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null
--       and not exists (select 1 from public.wants o where o.member_id = w.member_id and o.fragrance_id = p_fragrance)
--     returning w.*
--   )
--   select * from linked;
-- end;
-- $$;
-- commit;
