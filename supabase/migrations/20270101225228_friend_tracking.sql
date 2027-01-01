-- Mayhem Notes friend tracking: profiles, friend requests, live status.
-- Friendships are derived from friend_requests rows with status = 'accepted'
-- (one row per unordered pair), so there is no separate friendships table.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  riot_id text,
  puuid text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  constraint profiles_riot_id_len check (riot_id is null or char_length(riot_id) <= 64),
  constraint profiles_puuid_len check (puuid is null or char_length(puuid) <= 128)
);
-- Case-insensitive unique Mayhem Notes username.
create unique index profiles_username_lower_key on public.profiles (lower(username));
create unique index profiles_puuid_key on public.profiles (puuid) where puuid is not null;

create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friend_requests_no_self check (requester_id <> addressee_id)
);
-- One relationship row per unordered pair; re-requests reuse the row.
create unique index friend_requests_pair_key
  on public.friend_requests (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index friend_requests_requester_idx on public.friend_requests (requester_id, status);
create index friend_requests_addressee_idx on public.friend_requests (addressee_id, status);

create table public.live_status (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  in_game boolean not null default false,
  game_phase text,
  champion text,
  queue text,
  game_start timestamptz,
  lobby_summary jsonb,
  updated_at timestamptz not null default now(),
  constraint live_status_game_phase_len check (game_phase is null or char_length(game_phase) <= 40),
  constraint live_status_champion_len check (champion is null or char_length(champion) <= 40),
  constraint live_status_queue_len check (queue is null or char_length(queue) <= 40),
  constraint live_status_lobby_summary_size check (lobby_summary is null or pg_column_size(lobby_summary) <= 4096)
);

comment on table public.friend_requests is
  'Friend requests. A row with status = accepted is the friendship between the pair.';
comment on column public.live_status.queue is 'Queue or game mode, e.g. ARAM Mayhem.';
comment on column public.live_status.lobby_summary is 'Small optional summary published by the owner''s app (max 4 KB).';

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger friend_requests_set_updated_at before update on public.friend_requests
  for each row execute function private.set_updated_at();

-- live_status.updated_at is always server time, so clients cannot fake freshness.
create or replace function private.live_status_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.live_status_touch() from public, anon, authenticated;

create trigger live_status_touch before insert or update on public.live_status
  for each row execute function private.live_status_touch();

-- Guard direct updates on friend_requests: parties never change, and only the
-- allowed status transitions happen. SECURITY DEFINER RPCs run as the owner and skip it.
create or replace function private.guard_friend_request_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.id <> old.id or new.requester_id <> old.requester_id
     or new.addressee_id <> old.addressee_id or new.created_at <> old.created_at then
    raise exception 'friend request parties cannot be changed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'pending' and v_uid = old.addressee_id and new.status in ('accepted', 'declined') then
      new.responded_at := now();
    elsif old.status = 'pending' and v_uid = old.requester_id and new.status = 'cancelled' then
      new.responded_at := now();
    elsif old.status = 'accepted' and new.status = 'cancelled' then
      -- either party can unfriend
      new.responded_at := now();
    else
      raise exception 'status change % -> % is not allowed', old.status, new.status using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_friend_request_update() from public, anon, authenticated;

create trigger friend_requests_guard before update on public.friend_requests
  for each row execute function private.guard_friend_request_update();

-- ---------------------------------------------------------------------------
-- Helpers (private schema, not exposed through the Data API)
-- ---------------------------------------------------------------------------

create or replace function private.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friend_requests fr
    where fr.status = 'accepted'
      and ((fr.requester_id = p_a and fr.addressee_id = p_b)
        or (fr.requester_id = p_b and fr.addressee_id = p_a))
  );
$$;
revoke all on function private.are_friends(uuid, uuid) from public, anon;
grant execute on function private.are_friends(uuid, uuid) to authenticated;

-- Accepted friend ids of the caller (used by the live_status read policy).
create or replace function private.my_friend_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when fr.requester_id = (select auth.uid()) then fr.addressee_id else fr.requester_id end
  from public.friend_requests fr
  where fr.status = 'accepted'
    and (select auth.uid()) in (fr.requester_id, fr.addressee_id);
$$;
revoke all on function private.my_friend_ids() from public, anon;
grant execute on function private.my_friend_ids() to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.friend_requests enable row level security;
alter table public.live_status enable row level security;

revoke all on public.profiles, public.friend_requests, public.live_status from anon, authenticated;
grant select, insert, delete on public.profiles to authenticated;
grant update (username, riot_id, puuid) on public.profiles to authenticated;
grant select on public.friend_requests to authenticated;
grant insert (requester_id, addressee_id) on public.friend_requests to authenticated;
grant update (status) on public.friend_requests to authenticated;
grant select, insert, delete on public.live_status to authenticated;
grant update (in_game, game_phase, champion, queue, game_start, lobby_summary) on public.live_status to authenticated;

-- profiles: own row only. Lookup of other users goes through the RPCs below,
-- which return a minimal column set (id, username).
create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
create policy profiles_delete_own on public.profiles
  for delete to authenticated
  using ((select auth.uid()) = id);

-- friend_requests: both parties read. Only the requester inserts, always as pending.
create policy friend_requests_insert_requester on public.friend_requests
  for insert to authenticated
  with check (
    (select auth.uid()) = requester_id
    and status = 'pending'
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()))
  );
create policy friend_requests_select_party on public.friend_requests
  for select to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));
-- Updates: addressee accepts/declines a pending request, requester cancels a
-- pending one, either party ends an accepted friendship (transition rules are
-- enforced by the guard trigger).
create policy friend_requests_update_party on public.friend_requests
  for update to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id))
  with check ((select auth.uid()) in (requester_id, addressee_id));

-- live_status: owner reads and writes; accepted friends read.
create policy live_status_select_own_or_friend on public.live_status
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    or user_id in (select private.my_friend_ids())
  );
create policy live_status_insert_own on public.live_status
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy live_status_update_own on public.live_status
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy live_status_delete_own on public.live_status
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

-- Create or update the caller's profile (Mayhem Notes username).
create or replace function public.claim_username(p_username text)
returns table (id uuid, username text, riot_id text, puuid text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(p_username);
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if v_name is null or v_name !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'username must be 3-20 letters, digits or underscores' using errcode = '22023';
  end if;
  begin
    insert into public.profiles as p (id, username) values (v_uid, v_name)
    on conflict (id) do update set username = excluded.username;
  exception when unique_violation then
    raise exception 'username is taken' using errcode = '23505';
  end;
  return query select p.id, p.username, p.riot_id, p.puuid, p.created_at
    from public.profiles p where p.id = v_uid;
end;
$$;

-- Exact (case-insensitive) username lookup. Returns only id and username.
create or replace function public.lookup_profile_by_username(p_username text)
returns table (id uuid, username text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username
  from public.profiles p
  where (select auth.uid()) is not null
    and lower(p.username) = lower(btrim(p_username))
  limit 1;
$$;

-- Send a friend request by exact username.
-- If the other user already sent the caller a pending request, it is accepted.
create or replace function public.send_friend_request(p_username text)
returns public.friend_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target uuid;
  v_row public.friend_requests;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select p.id into v_target from public.profiles p
    where lower(p.username) = lower(btrim(p_username));
  if v_target is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  if v_target = v_uid then
    raise exception 'cannot send a friend request to yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'claim a username before sending friend requests' using errcode = 'P0002';
  end if;

  select * into v_row from public.friend_requests fr
    where least(fr.requester_id, fr.addressee_id) = least(v_uid, v_target)
      and greatest(fr.requester_id, fr.addressee_id) = greatest(v_uid, v_target)
    for update;

  if not found then
    insert into public.friend_requests (requester_id, addressee_id, status)
      values (v_uid, v_target, 'pending')
      returning * into v_row;
    return v_row;
  end if;

  if v_row.status = 'accepted' then
    return v_row;
  elsif v_row.status = 'pending' then
    if v_row.addressee_id = v_uid then
      update public.friend_requests set status = 'accepted', responded_at = now()
        where id = v_row.id returning * into v_row;
    end if;
    return v_row;
  else
    -- declined or cancelled earlier: reopen as a new pending request from the caller
    update public.friend_requests
      set requester_id = v_uid, addressee_id = v_target, status = 'pending',
          created_at = now(), responded_at = null
      where id = v_row.id returning * into v_row;
    return v_row;
  end if;
end;
$$;

-- Respond to a request addressed to the caller: accept, decline, or cancel
-- (cancel = requester withdraws a pending request, or either party unfriends).
create or replace function public.respond_friend_request(p_request_id uuid, p_action text)
returns public.friend_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.friend_requests;
  v_action text := lower(btrim(p_action));
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if v_action not in ('accept', 'decline', 'cancel') then
    raise exception 'action must be accept, decline or cancel' using errcode = '22023';
  end if;
  select * into v_row from public.friend_requests fr where fr.id = p_request_id for update;
  if not found or v_uid not in (v_row.requester_id, v_row.addressee_id) then
    raise exception 'request not found' using errcode = 'P0002';
  end if;

  if v_action in ('accept', 'decline') then
    if v_uid <> v_row.addressee_id then
      raise exception 'only the recipient can accept or decline' using errcode = '42501';
    end if;
    if v_row.status <> 'pending' then
      raise exception 'request is not pending' using errcode = '22023';
    end if;
    update public.friend_requests
      set status = case when v_action = 'accept' then 'accepted' else 'declined' end,
          responded_at = now()
      where id = v_row.id returning * into v_row;
  else
    if v_row.status = 'pending' and v_uid <> v_row.requester_id then
      raise exception 'only the sender can cancel a pending request' using errcode = '42501';
    end if;
    if v_row.status not in ('pending', 'accepted') then
      raise exception 'request cannot be cancelled' using errcode = '22023';
    end if;
    update public.friend_requests set status = 'cancelled', responded_at = now()
      where id = v_row.id returning * into v_row;
  end if;
  return v_row;
end;
$$;

-- Incoming and outgoing requests for the caller, with the other user's username.
create or replace function public.list_friend_requests()
returns table (
  id uuid,
  direction text,
  status text,
  other_id uuid,
  other_username text,
  created_at timestamptz,
  responded_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select fr.id,
         case when fr.requester_id = (select auth.uid()) then 'outgoing' else 'incoming' end,
         fr.status,
         p.id,
         p.username,
         fr.created_at,
         fr.responded_at
  from public.friend_requests fr
  join public.profiles p
    on p.id = case when fr.requester_id = (select auth.uid()) then fr.addressee_id else fr.requester_id end
  where (select auth.uid()) in (fr.requester_id, fr.addressee_id)
  order by fr.updated_at desc;
$$;

-- Accepted friends of the caller with their live status.
-- is_stale is true when the friend's app has not published for 45 seconds.
create or replace function public.list_friends()
returns table (
  friend_id uuid,
  username text,
  friends_since timestamptz,
  in_game boolean,
  game_phase text,
  champion text,
  queue text,
  game_start timestamptz,
  lobby_summary jsonb,
  status_updated_at timestamptz,
  is_stale boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         p.username,
         coalesce(fr.responded_at, fr.updated_at),
         coalesce(ls.in_game, false),
         ls.game_phase,
         ls.champion,
         ls.queue,
         ls.game_start,
         ls.lobby_summary,
         ls.updated_at,
         ls.updated_at is null or ls.updated_at < now() - interval '45 seconds'
  from public.friend_requests fr
  join public.profiles p
    on p.id = case when fr.requester_id = (select auth.uid()) then fr.addressee_id else fr.requester_id end
  left join public.live_status ls on ls.user_id = p.id
  where fr.status = 'accepted'
    and (select auth.uid()) in (fr.requester_id, fr.addressee_id)
  order by lower(p.username);
$$;

revoke all on function public.claim_username(text) from public, anon;
revoke all on function public.lookup_profile_by_username(text) from public, anon;
revoke all on function public.send_friend_request(text) from public, anon;
revoke all on function public.respond_friend_request(uuid, text) from public, anon;
revoke all on function public.list_friend_requests() from public, anon;
revoke all on function public.list_friends() from public, anon;
grant execute on function public.claim_username(text) to authenticated;
grant execute on function public.lookup_profile_by_username(text) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, text) to authenticated;
grant execute on function public.list_friend_requests() to authenticated;
grant execute on function public.list_friends() to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

alter table public.friend_requests replica identity full;
alter table public.live_status replica identity full;
alter publication supabase_realtime add table public.friend_requests, public.live_status;
