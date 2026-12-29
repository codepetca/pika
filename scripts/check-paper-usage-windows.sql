-- Rollback-only checks on a fresh, owned disposable replay through 364.
\set ON_ERROR_STOP on
begin;
set local statement_timeout = '10s';
set local plpgsql.check_asserts = on;
do $contract$
declare
  rpc regprocedure := 'public.observe_paper_usage_v1(uuid,uuid,integer,text,uuid)'::regprocedure;
  client text;
  owner_a uuid := gen_random_uuid();
  owner_b uuid := gen_random_uuid();
  sponsor uuid;
  room uuid;
  exam uuid;
  scan uuid;
  object_id uuid;
  token uuid;
  fingerprint_key text := repeat('a',64);
  answer jsonb;
  today date := (clock_timestamp() at time zone 'America/Toronto')::date;
begin
  assert (select relrowsecurity from pg_class where oid='private.paper_usage_windows'::regclass);
  foreach client in array array['anon','authenticated','service_role'] loop
    assert not has_table_privilege(client,'private.paper_usage_windows','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');
    assert not has_column_privilege(client,'private.paper_writing_drafts','observed_lease','SELECT,INSERT,UPDATE,REFERENCES');
    assert has_function_privilege(client,rpc,'EXECUTE')=(client='service_role');
  end loop;
  assert not exists(select from private.paper_usage_windows);
  insert into public.users(id,email,role) values
    (owner_a,'owner-a-364@example.invalid','teacher'),(owner_b,'owner-b-364@example.invalid','teacher');
  -- Two rooms for one owner, then another sponsor. No uploaded files.
  for i in 1..3 loop
    sponsor := case when i<3 then owner_a else owner_b end;
    insert into public.classrooms(teacher_id,title,class_code)
      values(sponsor,'Synthetic budget contract','OBS364'||i) returning id into room;
    insert into public.tests(classroom_id,title,created_by,status,documents)
      values(room,'Synthetic',sponsor,'closed','[]') returning id into exam;
    insert into public.managed_storage_objects(storage_bucket,storage_path,classroom_id,purpose,status,
      resource_type,resource_id,content_type,byte_size,verified_at,ready_at)
      values('paper-test-scans','synthetic/'||exam,room,'teacher_test_material','ready',
        'paper_scan_test',exam,'application/pdf',100,now(),now()) returning id into object_id;
    insert into private.paper_scan_batches(test_id,managed_object_id,sha256,pages)
      values(exam,object_id,repeat('b',64),'[{}]') returning id into scan;
    token := gen_random_uuid();
    insert into private.paper_writing_drafts(batch_id,fingerprint,lease) values(scan,fingerprint_key,token);
    begin
      perform public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,gen_random_uuid());
      raise exception 'Wrong lease accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='paper_usage_stale'; end;
    begin
      perform public.observe_paper_usage_v1(exam,scan,2,fingerprint_key,token);
      raise exception 'Wrong scan version accepted';
    exception when sqlstate 'PT409' then assert sqlerrm='paper_usage_stale'; end;
    answer := public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,token);
    assert answer=jsonb_build_object('recorded',true,'ownerCount',case when i=3 then 1 else i end,'sharedCount',i);
    assert public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,token)='{"recorded":false}'::jsonb;
    if i=1 then
      update public.classrooms set archived_at=now() where id=room;
    end if;
  end loop;
  assert (select count(*)=3 and bool_and(local_day=today) from private.paper_usage_windows);
  assert (select suggestions=2 from private.paper_usage_windows where teacher_id=owner_a);

  -- An expired lease cannot count. A fresh takeover can, including at rollover.
  update private.paper_writing_drafts set started_at=now()-interval '7 minutes' where batch_id=scan;
  begin
    perform public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,token);
    raise exception 'Expired lease accepted';
  exception when sqlstate 'PT409' then assert sqlerrm='paper_usage_stale'; end;
  token := gen_random_uuid();
  update private.paper_writing_drafts set lease=token,started_at=clock_timestamp() where batch_id=scan;
  update private.paper_usage_windows set local_day=today+1 where teacher_id is null;
  begin
    perform public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,token);
    raise exception 'Future window reset';
  exception when sqlstate 'PT409' then assert sqlerrm='paper_usage_clock'; end;
  assert (select suggestions=1 from private.paper_usage_windows where teacher_id=owner_b);
  update private.paper_usage_windows set local_day=today-1;
  assert public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,token)
    ='{"recorded":true,"ownerCount":1,"sharedCount":1}'::jsonb;
  assert (select count(*)=2 and bool_and(local_day=today) from private.paper_usage_windows);
  update private.paper_writing_drafts set suggestion='{"score":1}' where batch_id=scan;
  begin
    perform public.observe_paper_usage_v1(exam,scan,1,fingerprint_key,token);
    raise exception 'Finished draft counted';
  exception when sqlstate 'PT409' then assert sqlerrm='paper_usage_stale'; end;
end;
$contract$;
rollback;
