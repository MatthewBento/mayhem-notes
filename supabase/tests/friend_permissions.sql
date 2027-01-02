-- Run against a migrated Supabase Postgres database as the migration owner.
-- Executes inside a transaction that always rolls back, leaving no test data behind.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  c uuid := gen_random_uuid();
  req_id uuid;
  res jsonb;
  cnt integer;
  match_one jsonb := jsonb_build_object('key', gen_random_uuid(), 'champion', 'Lux', 'queue', 'ARAM Mayhem');
  match_two jsonb := jsonb_build_object('key', gen_random_uuid(), 'champion', 'Ahri', 'queue', 'ARAM Mayhem');
  lookup_cols text[];
begin
  -- Seed 3 auth users and profiles as owner
  insert into auth.users(id) values (a), (b), (c);
  insert into public.profiles(id, username, riot_id, puuid)
    values (a, 'TestViewer', 'Viewer#NA1', 'puuid-a'),
           (b, 'TestPlayer', 'Player#NA1', 'puuid-b'),
           (c, 'TestStranger', 'Stranger#NA1', 'puuid-c');

  -- 0. lookup_profile_by_username exposes only minimal columns (id, username)
  select array_agg(p.parameter_name::text order by p.ordinal_position)
    into lookup_cols
    from information_schema.parameters p
    where p.specific_schema = 'public'
      and p.specific_name like 'lookup_profile_by_username%'
      and p.parameter_mode = 'OUT';
  assert lookup_cols = array['id', 'username'], format('Expected minimal columns [id, username], got %s', lookup_cols);

  -- 1. Anonymous access denied on all tables and RPCs
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '{}', true);

  begin
    perform 1 from public.profiles;
    raise exception 'anon read profiles';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.friend_requests;
    raise exception 'anon read friend_requests';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.live_status;
    raise exception 'anon read live_status';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.friend_sync();
    raise exception 'anon called friend_sync';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.claim_username('AnonUser');
    raise exception 'anon called claim_username';
  exception when insufficient_privilege then null;
  end;

  begin
    perform * from public.lookup_profile_by_username('TestPlayer');
    raise exception 'anon called lookup_profile_by_username';
  exception when insufficient_privilege then null;
  end;

  -- 2. Authenticated user A: profiles RLS + direct table access denied on friend_requests/live_status
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);

  select count(*) into cnt from public.profiles;
  assert cnt = 1, format('User A should only see own profile, saw %s', cnt);

  update public.profiles set riot_id = 'Hacked#NA1' where id = b;
  get diagnostics cnt = row_count;
  assert cnt = 0, 'User A updated User B profile';

  begin
    delete from public.profiles where id = a;
    raise exception 'authenticated deleted own profile';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.friend_requests;
    raise exception 'authenticated directly read friend_requests';
  exception when insufficient_privilege then null;
  end;

  begin
    perform 1 from public.live_status;
    raise exception 'authenticated directly read live_status';
  exception when insufficient_privilege then null;
  end;

  select count(*) into cnt from public.lookup_profile_by_username('testplayer');
  assert cnt = 1, 'lookup_profile_by_username failed case-insensitive match';

  -- 3. Self-request rejected
  begin
    perform public.friend_sync('send', 'TestViewer');
    raise exception 'Self-request allowed';
  exception when raise_exception then
    if sqlerrm <> 'Check the exact Mayhem username' then raise; end if;
  end;

  -- 4. Send request A -> B, duplicate rejected, requester cannot accept/deny
  res := public.friend_sync('send', 'testplayer');
  req_id := (res->'rows'->0->>'id')::uuid;
  assert req_id is not null, 'Request ID missing';

  begin
    perform public.friend_sync('send', 'TestPlayer');
    raise exception 'Duplicate request allowed';
  exception when raise_exception then
    if sqlerrm <> 'Request unavailable or already sent' then raise; end if;
  end;

  begin
    perform public.friend_sync('ongoing', null, req_id);
    raise exception 'Requester accepted own request';
  exception when raise_exception then
    if sqlerrm <> 'Action unavailable' then raise; end if;
  end;

  begin
    perform public.friend_sync('deny', null, req_id);
    raise exception 'Requester denied own request';
  exception when raise_exception then
    if sqlerrm <> 'Action unavailable' then raise; end if;
  end;

  -- 5. Requester A cancels pending request
  res := public.friend_sync('cancel', null, req_id);
  assert res->'rows' = '[]'::jsonb, 'Cancel did not remove pending request';

  res := public.friend_sync('send', 'TestPlayer');
  req_id := (res->'rows'->0->>'id')::uuid;

  -- Stranger C cannot act on A->B request or see B live_status
  perform set_config('request.jwt.claims', json_build_object('sub', c::text, 'role', 'authenticated')::text, true);
  begin
    perform public.friend_sync('ongoing', null, req_id);
    raise exception 'Stranger accepted request';
  exception when raise_exception then
    if sqlerrm <> 'Request no longer available' then raise; end if;
  end;
  assert public.friend_sync()->'rows' = '[]'::jsonb, 'Stranger saw rows';

  -- 6. Addressee B cannot cancel A's request; pending status does not leak live_status
  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  begin
    perform public.friend_sync('cancel', null, req_id);
    raise exception 'Addressee cancelled requester row';
  exception when raise_exception then
    if sqlerrm <> 'Action unavailable' then raise; end if;
  end;

  perform public.friend_sync('sync', null, null, match_one);
  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  res := public.friend_sync();
  assert (res->'rows'->0->'live') is null or (res->'rows'->0->'live') = 'null'::jsonb,
    'Non-accepted requester saw live_status';

  -- 7. Addressee B grants one-game access -> A sees live status -> game changes -> grant expires
  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  perform public.friend_sync('once', null, req_id, '{}'::jsonb);
  perform public.friend_sync('sync', null, null, match_one);

  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  res := public.friend_sync();
  assert res->'rows' @> '[{"incoming":false,"live":{"inGame":true,"champion":"Lux","queue":"ARAM Mayhem"}}]'::jsonb;

  perform set_config('request.jwt.claims', json_build_object('sub', c::text, 'role', 'authenticated')::text, true);
  assert public.friend_sync()->'rows' = '[]'::jsonb, 'Stranger saw live status';

  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  res := public.friend_sync('sync', null, null, match_two);
  assert res->'rows' = '[]'::jsonb, 'One-game grant did not expire on new game';

  -- 8. Ongoing grant, revoke, block, unblock, stop all
  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  res := public.friend_sync('send', 'TestPlayer');
  req_id := (res->'rows'->0->>'id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  perform public.friend_sync('ongoing', null, req_id, match_one);

  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  assert public.friend_sync()->'rows' @> '[{"incoming":false,"status":"ongoing","live":{"inGame":true,"champion":"Lux"}}]'::jsonb;

  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  perform public.friend_sync('revoke', null, req_id);

  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  assert public.friend_sync()->'rows' = '[]'::jsonb, 'Revoked friend still saw row';

  res := public.friend_sync('send', 'TestPlayer');
  req_id := (res->'rows'->0->>'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  perform public.friend_sync('block', null, req_id);

  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  assert public.friend_sync()->'rows' = '[]'::jsonb;
  begin
    perform public.friend_sync('send', 'TestPlayer');
    raise exception 'Blocked user sent request';
  exception when raise_exception then
    if sqlerrm <> 'Request unavailable or already sent' then raise; end if;
  end;

  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  perform public.friend_sync('unblock', null, req_id);

  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  res := public.friend_sync('send', 'TestPlayer');
  req_id := (res->'rows'->0->>'id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', b::text, 'role', 'authenticated')::text, true);
  perform public.friend_sync('ongoing', null, req_id, match_one);
  perform public.friend_sync('stop');

  perform set_config('request.jwt.claims', json_build_object('sub', a::text, 'role', 'authenticated')::text, true);
  assert public.friend_sync()->'rows' = '[]'::jsonb, 'Stop all did not clear access';

  execute 'reset role';
  assert not exists (select 1 from public.live_status where user_id = b), 'live_status not cleared after stop';
end;
$$;
rollback;
