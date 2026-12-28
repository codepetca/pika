-- A single teacher's display preferences for Today. Clearing keeps the revision
-- so an older device cannot recreate an erased timetable with a stale save.
create table public.teacher_today_timetables (
  teacher_id uuid primary key references public.users(id) on delete cascade,
  revision uuid not null,
  config jsonb,
  constraint teacher_today_timetables_config_check check (
    config is null or (
      jsonb_typeof(config) = 'object'
      and config ? 'periods'
      and jsonb_typeof(config -> 'periods') = 'array'
      and jsonb_array_length(config -> 'periods') between 1 and 30
      and octet_length(config::text) <= 32768
    )
  )
);

alter table public.teacher_today_timetables enable row level security;
revoke all on table public.teacher_today_timetables from public, anon, authenticated, service_role;
grant select, insert, update on table public.teacher_today_timetables to service_role;
