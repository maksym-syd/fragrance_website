-- Want to smell: each member keeps a list of perfumes they want to try. Everyone in the room can
-- read every list; each member writes only their own rows.
--
-- APPLY BY HAND: first run `npm run backup`, then paste this whole file into the Supabase SQL
-- Editor and click Run. Do this BEFORE deploying the frontend that uses it. Needs 005 (audit log).
--
-- Additive: one new table, its triggers and one RPC. The only change to existing tables is a
-- BEFORE DELETE trigger on fragrances and an AFTER INSERT/UPDATE trigger on rankings, both of
-- which only touch public.wants.
--
-- An entry points at a Fragrantica catalog perfume (fid), a bottle already in the room
-- (fragrance_id), or both once a catalog perfume has been added to the room. Room bottles do not
-- store a fid, so the link is made only when a bottle is added from a catalog fid (link_wants).
-- name/house are copied in so an entry still reads after its bottle is removed.
--
-- Rules the database keeps, on every device:
--   * ranking a bottle removes THAT member's want for it (trigger on rankings);
--   * removing a bottle keeps entries that have a fid (fragrance_id goes null, the FK does it)
--     and deletes entries that only pointed at the bottle (trigger on fragrances, which runs
--     first, so "fid or fragrance_id" always holds).

begin;

create table public.wants (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms (id) on delete cascade,
  member_id     uuid not null,
  fid           int check (fid > 0),
  fragrance_id  uuid,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  house         text not null check (char_length(btrim(house)) between 1 and 60),
  created_at    timestamptz not null default now(),
  check (fid is not null or fragrance_id is not null),
  -- Composite FKs keep the member and the bottle in the same room as the entry (as rankings do).
  foreign key (member_id, room_id) references public.members (id, room_id) on delete cascade,
  foreign key (fragrance_id, room_id) references public.fragrances (id, room_id) on delete set null (fragrance_id)
);

-- One entry per perfume per member, whichever way it was added.
create unique index wants_member_fid_key       on public.wants (member_id, fid)          where fid is not null;
create unique index wants_member_fragrance_key on public.wants (member_id, fragrance_id) where fragrance_id is not null;
create index wants_room_idx      on public.wants (room_id);
create index wants_fragrance_idx on public.wants (fragrance_id) where fragrance_id is not null;
create index wants_room_fid_idx  on public.wants (room_id, fid) where fid is not null;

-- ---------------------------------------------------------------------------
-- Triggers. SECURITY DEFINER: they change other members' rows, which RLS would hide.
-- ---------------------------------------------------------------------------

-- Bottle removed: entries with no fid have nothing left to point at, so they go. Runs BEFORE the
-- delete, so the FK's SET NULL afterwards only meets entries that still have a fid.
create function public.drop_bottle_only_wants() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.wants w where w.fragrance_id = old.id and w.fid is null;
  return old;
end;
$$;

create trigger fragrances_drop_bottle_wants
before delete on public.fragrances
for each row execute function public.drop_bottle_only_wants();

-- Ranked it: it's no longer something this member wants to smell.
create function public.clear_want_on_rank() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.wants w where w.member_id = new.member_id and w.fragrance_id = new.fragrance_id;
  return null;
end;
$$;

create trigger rankings_clear_want
after insert or update on public.rankings
for each row execute function public.clear_want_on_rank();

-- Removed wants go to the audit log like every other app table (005).
create trigger audit_wants after delete on public.wants for each row execute function public.audit_old_row();

revoke execute on function public.drop_bottle_only_wants() from public, anon, authenticated;
revoke execute on function public.clear_want_on_rank()     from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- RPC: a bottle was just added from Fragrantica id p_fid. Point every member's catalog entry
-- for that fid at it, so the lists show the bottle. Members who already ranked the bottle lose
-- the entry instead (same rule as the rankings trigger). Returns the rows it linked.
-- Any member may call it: any member can already add and edit bottles for everyone.
-- ---------------------------------------------------------------------------

create function public.link_wants(p_room uuid, p_fragrance uuid, p_fid int) returns setof public.wants
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room) then
    raise exception 'Not a member of this room' using errcode = '42501';
  end if;
  if not exists (select 1 from public.fragrances f where f.id = p_fragrance and f.room_id = p_room) then
    raise exception 'That fragrance is not in this room' using errcode = 'P0002';
  end if;

  delete from public.wants w
  where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null
    and exists (select 1 from public.rankings r where r.member_id = w.member_id and r.fragrance_id = p_fragrance);

  return query
  with linked as (
    update public.wants w set fragrance_id = p_fragrance
    where w.room_id = p_room and w.fid = p_fid and w.fragrance_id is null
      -- Someone who already listed the bottle itself keeps that one entry.
      and not exists (select 1 from public.wants o where o.member_id = w.member_id and o.fragrance_id = p_fragrance)
    returning w.*
  )
  select * from linked;
end;
$$;

revoke execute on function public.link_wants(uuid, uuid, int) from public, anon;
grant  execute on function public.link_wants(uuid, uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Privileges and RLS. No UPDATE for clients: rows change only through link_wants and the triggers.
-- ---------------------------------------------------------------------------

revoke all on public.wants from anon, authenticated;
grant select, insert, delete on public.wants to authenticated;

alter table public.wants enable row level security;

create policy wants_select on public.wants for select to authenticated
  using (public.is_room_member(room_id));
create policy wants_insert on public.wants for insert to authenticated
  with check (public.is_room_member(room_id) and public.owns_member(member_id));
create policy wants_delete on public.wants for delete to authenticated
  using (public.is_room_member(room_id) and public.owns_member(member_id));

-- Realtime (postgres_changes respects wants_select).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.wants;
  end if;
end;
$$;

commit;

-- ROLLBACK (drops every want-to-smell entry; export them first if they matter):
-- begin;
-- drop trigger if exists fragrances_drop_bottle_wants on public.fragrances;
-- drop trigger if exists rankings_clear_want on public.rankings;
-- drop function if exists public.link_wants(uuid, uuid, int);
-- drop table if exists public.wants;  -- also drops audit_wants and removes it from the publication
-- drop function if exists public.drop_bottle_only_wants();
-- drop function if exists public.clear_want_on_rank();
-- commit;
