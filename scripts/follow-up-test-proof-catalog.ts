import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const trigger = 'follow_up_class_access'
const routine = 'private.remember_follow_up_test_access_v1()'
// Exact prosrc from migration 363, including whitespace.
const bodyMd5 = '027995573a4ed80eeef4fd4ebe22c383'

/** Choose the expected capability from the reviewed source, never the database under test. */
export function followUpTestProofCatalog(repository: string) {
  const expected = existsSync(resolve(repository, 'supabase/migrations/363_teacher_follow_up.sql'))
  const checkSql = expected ? `if not exists(
    select 1 from pg_catalog.pg_trigger access_trigger
    join pg_catalog.pg_proc access_fn on access_fn.oid=access_trigger.tgfoid
    join pg_catalog.pg_attribute status_col on status_col.attrelid=access_trigger.tgrelid
      and status_col.attname='status' and not status_col.attisdropped
    where access_trigger.tgrelid='public.tests'::regclass and access_trigger.tgname='${trigger}'
      and not access_trigger.tgisinternal and access_trigger.tgenabled='O'
      and not access_trigger.tgdeferrable and not access_trigger.tginitdeferred
      and access_trigger.tgtype=17 and access_trigger.tgattr::text=status_col.attnum::text
      and access_trigger.tgnargs=0
      and pg_catalog.substring(pg_catalog.pg_get_triggerdef(access_trigger.oid,false),' WHEN [(](.*)[)] EXECUTE FUNCTION ')
        ='(((old.status = ''closed''::text) AND (new.status = ''active''::text)) OR (new.status = ''draft''::text))'
      and access_fn.oid=pg_catalog.to_regprocedure('${routine}')
      and access_fn.prorettype='trigger'::regtype and access_fn.prosecdef and access_fn.provolatile='v'
      and pg_catalog.pg_get_userbyid(access_fn.proowner)='postgres'
      and access_fn.prolang=(select oid from pg_catalog.pg_language where lanname='plpgsql')
      and access_fn.proconfig=array['search_path=""']::text[]
      and pg_catalog.md5(access_fn.prosrc)='${bodyMd5}'
      and not exists(select 1 from pg_catalog.aclexplode(coalesce(access_fn.proacl,pg_catalog.acldefault('f',access_fn.proowner))) acl
        where acl.grantee<>access_fn.proowner)
  ) then raise exception 'Follow up Test access trigger or routine differs';end if;`
    : `if pg_catalog.to_regprocedure('${routine}') is not null then raise exception 'Unexpected Follow up Test access routine';end if;`
  return {
    checkSql,
    directFks: expected ? ['teacher_follow_up_test_access_test_id_fkey'] : [],
    triggerRowSql: (includeTable: boolean) => `select ${includeTable ? "'tests'::text," : ''}'${trigger}'::text,
 'private'::text,'remember_follow_up_test_access_v1'::text,17 where ${expected}`,
  }
}
