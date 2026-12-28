-- Run only in the disposable database harness, with synthetic records.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '1s';
set local statement_timeout = '10s';
insert into public.users (id,email,role) values
 ('a3600000-0000-4000-8000-000000000001','timetable@example.test','teacher'),
 ('a3600000-0000-4000-8000-000000000002','other-timetable@example.test','teacher');
do $contract$
declare
  rel regclass := 'public.teacher_today_timetables'::regclass;
  client text;
begin
  if not (select relrowsecurity from pg_class where oid = rel) then
    raise exception 'Timetable must have RLS';
  end if;
  foreach client in array array['anon','authenticated'] loop
    if has_table_privilege(client, rel, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
      raise exception 'Unexpected timetable privilege for %', client;
    end if;
  end loop;
  if has_table_privilege('service_role', rel, 'DELETE, TRUNCATE, REFERENCES, TRIGGER') then
    raise exception 'Unexpected server privileges';
  end if;
end $contract$;
set local role service_role;
do $contract$
declare
  first_teacher uuid := 'a3600000-0000-4000-8000-000000000001';
  second_teacher uuid := 'a3600000-0000-4000-8000-000000000002';
  original uuid := gen_random_uuid();
  cleared uuid := gen_random_uuid();
  sample jsonb := '{"periods":[{"name":"P3","roomIds":["a3600000-0000-4000-8000-000000000010"],"regular":{"start":"10:10","end":"11:25"},"short":null}],"override":null}';
begin
  insert into public.teacher_today_timetables(teacher_id, revision, config)
    values (first_teacher, original, sample), (second_teacher, original, sample);
  begin
    insert into public.teacher_today_timetables(teacher_id, revision, config)
      values (first_teacher, gen_random_uuid(), null);
    raise exception 'Concurrent first insert did not conflict';
  exception when unique_violation then null;
  end;
  begin
    update public.teacher_today_timetables set config='{"periods":[]}' where teacher_id=first_teacher;
    raise exception 'Empty timetable needs a null config';
  exception when check_violation then null;
  end;
  update public.teacher_today_timetables set revision=cleared, config=null
    where teacher_id=first_teacher and revision=original;
  if not found then raise exception 'Failed to clear timetable'; end if;
  update public.teacher_today_timetables set config=sample
    where teacher_id=first_teacher and revision=original;
  if found then raise exception 'Stale save re-created cleared periods'; end if;
  if not exists (select 1 from public.teacher_today_timetables where teacher_id=second_teacher and config=sample)
     or not exists (select 1 from public.teacher_today_timetables where teacher_id=first_teacher and revision=cleared and config is null)
    then raise exception 'Timetable identity boundary failed'; end if;
end $contract$;
reset role;
delete from public.users where id='a3600000-0000-4000-8000-000000000001';
do $contract$
begin
  if exists (select 1 from public.teacher_today_timetables where teacher_id='a3600000-0000-4000-8000-000000000001') then
    raise exception 'Deleted account retained its timetable';
  end if;
end $contract$;
rollback;
