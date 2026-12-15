begin;
create function public.read_session_admission_v1(p_token_hash text, p_after timestamptz)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select coalesce((
  select jsonb_build_object(
   's',jsonb_build_object('id',s.user_id,'v',s.credential_version,'source',s.auth_source,'workos',s.workos_user_id,'expiry',s.expires_at),
   'u',jsonb_build_object('id',u.id,'role',u.role,'email',u.email,'workos',u.workos_user_id,'v',u.auth_credential_version),
   'a',public.read_classroom_experience_admission_v2(s.user_id))
  from public.auth_sessions s join public.users u on u.id=s.user_id
  where s.token_hash=p_token_hash and p_after is not null
   and s.expires_at>greatest(statement_timestamp(),p_after)
   and s.credential_version=u.auth_credential_version
 ),'{"s":null,"u":null,"a":null}'::jsonb)
$$;
revoke all on function public.read_session_admission_v1(text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.read_session_admission_v1(text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
