-- Roll back synthetic work on an owned disposable replay only.
\set ON_ERROR_STOP on
begin;
set local statement_timeout = '10s';
set local plpgsql.check_asserts = on;
do $proof$
declare
  owner_id uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  room uuid;
  day date := (clock_timestamp() at time zone 'America/Toronto')::date - 1;
  token uuid;
  stale uuid;
  versions jsonb;
  previous jsonb;
  result jsonb := '{"summary_items":{"overview":"Synthetic"},"initials_map":{},"model":"mock"}';
  client text;
  rpc regprocedure;
begin
  assert (select relrowsecurity from pg_class where oid='private.nightly_summary_claims'::regclass);
  foreach client in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(client,'private.nightly_summary_claims','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
    foreach rpc in array array[
      'public.claim_nightly_summary_v1(uuid,date,jsonb)'::regprocedure,
      'public.start_nightly_summary_v1(uuid,jsonb)'::regprocedure,
      'public.save_nightly_summary_v1(uuid,jsonb)'::regprocedure
    ] loop
      assert has_function_privilege(client,rpc,'EXECUTE') = (client='service_role');
    end loop;
  end loop;
  insert into public.users (id,email,role) values
    (owner_id,'owner-368@example.invalid','teacher'),(student,'learner-368@example.invalid','student');
  insert into public.classrooms (teacher_id,title,class_code,start_date,end_date)
    values (owner_id,'Synthetic','NG368A',day-1,day+1) returning id into room;
  insert into public.class_days (classroom_id,date,is_class_day) values(room,day,true);
  insert into public.classroom_enrollments (classroom_id,student_id) values(room,student);
  insert into public.entries (student_id,classroom_id,date,text,on_time)
    values(student,room,day,'Synthetic reflection',true)
    returning jsonb_build_object(id::text,updated_at) into versions;

  stale := public.claim_nightly_summary_v1(room,day,'{}');
  assert stale is not null;
  assert public.claim_nightly_summary_v1(room,day,'{}') is null;
  assert not public.save_nightly_summary_v1(stale,result);
  update private.nightly_summary_claims set claimed_at=now()-interval '5 minutes' where ticket=stale;
  token := public.claim_nightly_summary_v1(room,day,'{}');
  assert token is not null and token<>stale;
  assert not public.start_nightly_summary_v1(stale,versions);
  assert not public.start_nightly_summary_v1(token,'{}');
  assert public.start_nightly_summary_v1(token,versions);
  assert not public.start_nightly_summary_v1(token,versions);
  update private.nightly_summary_claims set claimed_at=now()-interval '6 minutes', started_at=now()-interval '5 minutes' where ticket=token;
  assert public.claim_nightly_summary_v1(room,day,'{}') is null;
  assert public.save_nightly_summary_v1(token,result);
  assert not public.save_nightly_summary_v1(token,result);
  assert public.claim_nightly_summary_v1(room,day,'{}') is null;
  select jsonb_build_object('id',id,'generated_at',generated_at) into strict previous
    from public.log_summaries where classroom_id=room and date=day and entry_count=1;
  token := public.claim_nightly_summary_v1(room,day,previous);
  assert public.start_nightly_summary_v1(token,versions);
  update public.log_summaries set generated_at=generated_at+interval '1 second' where classroom_id=room;
  assert not public.save_nightly_summary_v1(token,result);
  select jsonb_build_object('id',id,'generated_at',generated_at) into strict previous
    from public.log_summaries where classroom_id=room and date=day;
  token := public.claim_nightly_summary_v1(room,day,previous);
  assert public.start_nightly_summary_v1(token,versions);
  update public.entries set text='New reflection',updated_at=updated_at+interval '1 minute' where classroom_id=room;
  assert not public.save_nightly_summary_v1(token,result);
  token := public.claim_nightly_summary_v1(room,day,previous);
  assert not public.start_nightly_summary_v1(token,versions);
  select jsonb_object_agg(id::text,updated_at) into versions from public.entries where classroom_id=room;
  assert public.start_nightly_summary_v1(token,versions);
  update public.classrooms set archived_at=now() where id=room;
  assert not public.save_nightly_summary_v1(token,result);
  assert (select text='New reflection' from public.entries where classroom_id=room);
  assert not exists(select from private.nightly_summary_claims where classroom_id=room);
end $proof$;
rollback;
