-- Rollback-only contract on a disposable local database.
\set ON_ERROR_STOP on
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  classroom uuid := gen_random_uuid();
  tid uuid := gen_random_uuid();
  digest text := repeat('4',64);
  object_path text;
  batch_id uuid;
  idx jsonb := '[{"offset":12},{"offset":34},null]';
  r jsonb;
begin
  assert has_function_privilege('service_role','public.paper_scan_page_index_v1(uuid,text,text,integer[],jsonb)','execute');
  assert not has_function_privilege('authenticated','public.paper_scan_page_index_v1(uuid,text,text,integer[],jsonb)','execute');
  assert not has_function_privilege('anon','public.paper_scan_page_index_v1(uuid,text,text,integer[],jsonb)','execute');
  insert into public.users(id,email,role) values(owner_id,owner_id||'@example.invalid','teacher');
  insert into public.classrooms(id,teacher_id,title,class_code) values(classroom,owner_id,'Page ranges','SCAN344');
  insert into public.tests(id,classroom_id,title,status,created_by) values(tid,classroom,'Page ranges','closed',owner_id);
  insert into private.paper_test_forms(form_code,test_id,copies,source,question_rows,answer_pages)
    values('INDEXTEST344',tid,1,'{}','{}','[{}]');
  object_path := public.paper_scan_intake_v1(owner_id,'existing',tid,'prepare',jsonb_build_object('sha256',digest,'byteSize',100))->>'path';
  insert into storage.objects(bucket_id,name,metadata) values('paper-test-scans', object_path,'{"mimetype":"application/pdf","size":100}');
  batch_id := (public.paper_scan_intake_v1(owner_id,'existing',tid,'save',jsonb_build_object('sha256',digest,'storagePath',object_path,
    'pages','[{"ordinal":1,"barcode":null,"name":null},{"ordinal":2,"barcode":null,"name":null},{"ordinal":3,"barcode":null,"name":null}]'::jsonb))->>'id')::uuid;
  assert public.paper_scan_page_index_v1(tid,digest,object_path,array[2])->'pages' = 'null'::jsonb;
  r := public.paper_scan_page_index_v1(tid,digest,object_path,array[2,1],idx);
  assert r = '{"size":100,"pages":[{"offset":34},{"offset":12}]}'::jsonb;
  r := public.paper_scan_page_index_v1(tid,digest,object_path,array[1,3],'[null,null,null]'::jsonb);
  assert r->'pages' = '[{"offset":12},null]'::jsonb;
  begin
    perform public.paper_scan_page_index_v1(tid,digest,object_path,array[4]);
    raise exception 'invalid ordinal accepted';
  exception when sqlstate 'PT400' then null; end;
  begin
    perform public.paper_scan_page_index_v1(tid,digest,object_path||'x',array[1]);
    raise exception 'unbound object accepted';
  exception when sqlstate 'PT409' then null; end;
  perform public.paper_scan_intake_v1(owner_id,'existing',tid,'delete',jsonb_build_object('batchId',batch_id));
  begin
    perform public.paper_scan_page_index_v1(tid,digest,object_path,array[1]);
    raise exception 'retired scan still served';
  exception when sqlstate 'PT409' then null; end;
end $$;
rollback;
