-- Run in a disposable Supabase database as the migration owner.
begin;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  request_id uuid;
  result jsonb;
  match_one jsonb := jsonb_build_object('key',gen_random_uuid(),'champion','Lux');
begin
  insert into auth.users(id) values(a),(b);
  insert into public.profiles(id,username) values(a,'TestViewer'),(b,'TestPlayer');
  assert not has_table_privilege('authenticated','public.live_status','SELECT');
  assert not has_column_privilege('authenticated','public.friend_requests','status','UPDATE');
  assert not has_function_privilege('anon','public.friend_sync(text,text,uuid,jsonb)','EXECUTE');
  assert has_function_privilege('authenticated','public.friend_sync(text,text,uuid,jsonb)','EXECUTE');

  perform set_config('request.jwt.claim.sub',a::text,true);
  result := public.friend_sync('send','testplayer');
  request_id := (result->'rows'->0->>'id')::uuid;
  assert request_id is not null;
  begin
    perform public.friend_sync('ongoing',null,request_id);
    raise exception 'Requester approved own request';
  exception when raise_exception then
    if sqlerrm <> 'Action unavailable' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',b::text,true);
  result := public.friend_sync('send','TestViewer',null,match_one);
  assert jsonb_array_length(result->'rows') = 2;
  assert not exists (select from public.live_status where user_id = b);
  perform public.friend_sync('once',null,request_id,'{}');
  perform public.friend_sync('sync',null,null,match_one);
  perform set_config('request.jwt.claim.sub',a::text,true);
  result := public.friend_sync();
  assert result->'rows' @> '[{"live":{"champion":"Lux"}}]'::jsonb;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.friend_sync('sync',null,null,jsonb_build_object('key',gen_random_uuid()));
  assert not exists (select from public.friend_requests where id = request_id);

  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.friend_sync('send','TestPlayer');
  select id into strict request_id from public.friend_requests where requester_id = a;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.friend_sync('ongoing',null,request_id,match_one);
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert public.friend_sync()->'rows' @> '[{"incoming":false,"live":{"champion":"Lux"}}]'::jsonb;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.friend_sync('revoke',null,request_id);
  assert not exists (select from public.live_status where user_id = b);
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.friend_sync('send','TestPlayer');
  select id into strict request_id from public.friend_requests where requester_id = a;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.friend_sync('block',null,request_id);
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert public.friend_sync()->'rows' = '[]'::jsonb;
  begin
    perform public.friend_sync('send','TestPlayer');
    raise exception 'Block bypassed';
  exception when raise_exception then
    if sqlerrm <> 'Request unavailable or already sent' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.friend_sync('unblock',null,request_id);
  perform set_config('request.jwt.claim.sub',a::text,true);
  result := public.friend_sync('send','TestPlayer');
  request_id := (result->'rows'->0->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',b::text,true);
  perform public.friend_sync('ongoing',null,request_id,match_one);
  perform public.friend_sync('stop');
  assert not exists (select from public.live_status where user_id = b);
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert public.friend_sync()->'rows' = '[]'::jsonb;
end;
$$;
rollback;
