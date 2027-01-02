-- Earlier mutual acceptances did not give explicit permission to publish.
drop function public.send_friend_request(text);
drop function public.respond_friend_request(uuid,text);
drop function public.list_friends();
drop function public.list_friend_requests();
revoke all on public.friend_requests, public.live_status from authenticated, anon, public;
revoke delete on public.profiles from authenticated;
-- The RPC replaces direct writes and realtime subscriptions, including DELETE events.
alter publication supabase_realtime drop table public.friend_requests, public.live_status;
drop policy friend_requests_insert_requester on public.friend_requests;
drop policy friend_requests_update_party on public.friend_requests;
drop policy friend_requests_select_party on public.friend_requests;
drop policy live_status_select_own_or_friend on public.live_status;
drop policy live_status_insert_own on public.live_status;
drop policy live_status_update_own on public.live_status;
drop policy live_status_delete_own on public.live_status;
drop trigger friend_requests_guard on public.friend_requests;
drop function private.guard_friend_request_update();
drop function private.my_friend_ids();
drop function private.are_friends(uuid,uuid);
drop index public.friend_requests_pair_key;
delete from public.live_status;
update public.friend_requests set status = 'cancelled' where status = 'accepted';
alter table public.friend_requests
  drop constraint friend_requests_status_check,
  add constraint friend_requests_status_check check (status in
    ('pending','once','ongoing','blocked','declined','cancelled')),
  add unique (requester_id, addressee_id),
  add column game_key uuid;
alter table public.live_status add column game_key uuid;
comment on table public.friend_requests is
  'Directional access to the addressee''s status granted to the requester for one game or ongoing.';

-- Only the addressee publishes. The renderer never receives match identifiers.
create function public.friend_sync(
  p_action text default 'sync', p_username text default null,
  p_id uuid default null, p_presence jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  peer uuid;
  mine text;
  req public.friend_requests%rowtype;
  game uuid := (p_presence->>'key')::uuid;
  rows_json jsonb;
begin
  if me is null then raise exception 'Sign in required'; end if;
  select username into mine from public.profiles where id = me for no key update;
  if mine is null then return jsonb_build_object('username', null, 'rows', '[]'::jsonb); end if;

  if p_action = 'send' then
    select id into peer from public.profiles where lower(username) = lower(btrim(p_username));
    if peer is null or peer = me then raise exception 'Check the exact Mayhem username'; end if;
    if exists (select from public.friend_requests where requester_id = me
        and addressee_id = peer and status in ('pending','once','ongoing','blocked'))
      or exists (select from public.friend_requests where requester_id = peer
        and addressee_id = me and status = 'blocked') then
      raise exception 'Request unavailable or already sent';
    end if;
    insert into public.friend_requests(requester_id,addressee_id) values(me,peer)
      on conflict (requester_id,addressee_id) do update
      set id = gen_random_uuid(), status = 'pending', created_at = now(),
          responded_at = null, game_key = null
      where friend_requests.status in ('cancelled','declined');
    if not found then raise exception 'Request unavailable or already sent'; end if;
  elsif p_action = 'stop' then
    delete from public.friend_requests where addressee_id = me and status in ('once','ongoing');
  elsif p_action <> 'sync' then
    select * into req from public.friend_requests
      where id = p_id and me in (requester_id,addressee_id) for update;
    if not found then raise exception 'Request no longer available'; end if;
    if req.addressee_id = me and req.status = 'pending' and p_action in ('once','ongoing') then
      update public.friend_requests set status = p_action, responded_at = now(),
        game_key = case when p_action = 'once' then game end where id = p_id;
    elsif req.addressee_id = me and p_action = 'block' then
      update public.friend_requests set status = 'blocked', game_key = null where id = p_id;
      delete from public.friend_requests where requester_id = me
        and addressee_id = req.requester_id and status <> 'blocked';
    elsif (req.addressee_id = me and (
        (p_action = 'deny' and req.status = 'pending') or
        (p_action = 'revoke' and req.status in ('once','ongoing')) or
        (p_action = 'unblock' and req.status = 'blocked')))
      or (req.requester_id = me and p_action = 'cancel' and req.status in ('pending','once','ongoing')) then
      delete from public.friend_requests where id = p_id;
    else raise exception 'Action unavailable';
    end if;
  end if;

  if p_presence is not null then
    delete from public.friend_requests where addressee_id = me and status = 'once'
      and game_key is not null and game_key is distinct from game;
    update public.friend_requests set game_key = game where addressee_id = me
      and status = 'once' and game_key is null and game is not null;
  end if;
  if not exists (select from public.friend_requests where addressee_id = me
      and (status = 'ongoing' or (status = 'once' and game_key is not null))) then
    delete from public.live_status where user_id = me;
  elsif p_presence is not null then
    insert into public.live_status(user_id,in_game,game_key,champion,queue)
      values(me,game is not null,game,p_presence->>'champion',p_presence->>'queue')
      on conflict (user_id) do update set in_game = excluded.in_game,
        game_key = excluded.game_key, champion = excluded.champion, queue = excluded.queue;
  end if;

  select jsonb_agg(jsonb_build_object(
    'id', r.id, 'incoming', r.addressee_id = me, 'username', p.username,
    'status', r.status, 'started', r.game_key is not null,
    'live', case when s.updated_at > now() - interval '45 seconds' then
      jsonb_build_object('inGame',s.in_game,'champion',s.champion,'queue',s.queue) end
  ) order by r.created_at desc) into rows_json
  from public.friend_requests r
  join public.profiles p on p.id = case when r.requester_id = me then r.addressee_id else r.requester_id end
  left join public.live_status s on r.requester_id = me and s.user_id = r.addressee_id
    and (r.status = 'ongoing' or (r.status = 'once' and r.game_key = s.game_key))
  where me in (r.requester_id,r.addressee_id)
    and (r.status in ('pending','ongoing','once') or (r.status = 'blocked' and r.addressee_id = me));
  return jsonb_build_object('username', mine, 'rows', coalesce(rows_json,'[]'::jsonb));
end;
$$;
revoke all on function public.friend_sync(text,text,uuid,jsonb) from public, anon;
grant execute on function public.friend_sync(text,text,uuid,jsonb) to authenticated;
