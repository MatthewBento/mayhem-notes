-- Fix ambiguous column reference in claim_username.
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
    on conflict on constraint profiles_pkey do update set username = excluded.username;
  exception when unique_violation then
    raise exception 'username is taken' using errcode = '23505';
  end;
  return query select p.id, p.username, p.riot_id, p.puuid, p.created_at
    from public.profiles p where p.id = v_uid;
end;
$$;
revoke all on function public.claim_username(text) from public, anon;
grant execute on function public.claim_username(text) to authenticated;
