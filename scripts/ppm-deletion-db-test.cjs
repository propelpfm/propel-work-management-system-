const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  let checks = 0;
  const check = (value, message) => { assert.ok(value, message); checks++; };
  const rows = async (sql, values = []) => (await db.query(sql, values)).rows;
  const denied = async (sql, values = []) => { let rejected = false; try { await db.query(sql, values); } catch { rejected = true; } check(rejected, 'Invalid operation rejected'); };
  const actor = id => db.query("select set_config('fixture.actor',$1,false)", [id]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
      create table profiles(id text primary key,auth_user_id uuid,role text,name text,active boolean default true,site_ids text[]);
      insert into profiles values
        ('fm','00000000-0000-4000-8000-000000000001','facility_manager','Fixture FM',true,array['alpha','beta']),
        ('super','00000000-0000-4000-8000-000000000002','supervisor','Fixture Supervisor',true,array[]::text[]),
        ('admin','00000000-0000-4000-8000-000000000003','admin','Fixture Admin',true,array[]::text[]),
        ('tech','00000000-0000-4000-8000-000000000004','technician','Fixture Technician',true,array['alpha']),
        ('finance','00000000-0000-4000-8000-000000000005','finance','Fixture Finance',true,array[]::text[]);
      create function public.current_site_ids() returns text[] language sql as $$select site_ids from public.profiles where auth_user_id=auth.uid()$$;
      create table ppm_schedules(id text primary key,site_id text,title text,service_history jsonb default '[]',completion_photos jsonb default '[]',updated_at timestamptz default now());
      insert into ppm_schedules(id,site_id,title,service_history,completion_photos) values
        ('first','alpha','Historical task','["2026-10-01"]','[{"url":"fixture-photo"}]'),
        ('second','beta','Secondary facility task','[]','[]'),('foreign','gamma','Other facility','[]','[]'),
        ('admin-task','gamma','Admin task','[]','[]'),('active','alpha','Still active','[]','[]');
      create table job_completions(id text primary key,ppm_schedule_id text references ppm_schedules(id) on delete set null);
      insert into job_completions values('job','first');
      create table requests(id text primary key,description text);
      insert into requests values('work-order','Existing work order');
      create table audit_logs(actor_profile_id text,action text,entity_type text,entity_id text,metadata jsonb);
    `);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261119000001_ppm_schedule_deletion.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    check((await rows('select count(*)::int as n from ppm_schedules where deleted_at is null'))[0].n === 5, 'Migration does not remove existing schedules');
    await denied("select delete_ppm_schedule('first')");
    await actor('00000000-0000-4000-8000-000000000004');
    await denied("select delete_ppm_schedule('first')");
    await actor('00000000-0000-4000-8000-000000000005');
    await denied("select delete_ppm_schedule('first')");
    await actor('00000000-0000-4000-8000-000000000001');
    await db.exec('grant usage on schema public to authenticated; grant select, update on public.ppm_schedules to authenticated; set role authenticated');
    await db.query("update public.ppm_schedules set title='Edited active schedule' where id='active'");
    await db.exec('reset role');
    check((await rows("select title from ppm_schedules where id='active'"))[0].title === 'Edited active schedule', 'Deletion guard permits ordinary authenticated edits');
    await denied("select delete_ppm_schedule('foreign')");
    await db.exec("select delete_ppm_schedule('first')");
    const first = (await rows("select * from ppm_schedules where id='first'"))[0];
    check(first.deleted_at && first.deleted_by === 'fm', 'Authorised FM deletion is recorded on the retained row');
    check(first.service_history.length === 1 && first.completion_photos[0].url === 'fixture-photo', 'Service history and photos remain intact');
    check((await rows("select ppm_schedule_id from job_completions where id='job'"))[0].ppm_schedule_id === 'first', 'Job-completion link remains intact');
    check((await rows('select count(*)::int as n from requests'))[0].n === 1, 'Existing work orders are not deleted');
    check(!(await rows("select id from ppm_schedules where deleted_at is null")).some(row => row.id === 'first'), 'Deleted schedule leaves the active plan');
    const audit = (await rows("select * from audit_logs where entity_id='first'"))[0];
    check(audit.actor_profile_id === 'fm' && audit.metadata.actorName === 'Fixture FM' && audit.action === 'PPM_SCHEDULE_DELETED', 'Deletion has an attributed audit event');
    await db.exec("select delete_ppm_schedule('first')");
    check((await rows("select count(*)::int as n from audit_logs where entity_id='first'"))[0].n === 1, 'Retry does not duplicate deletion history');
    await denied("update ppm_schedules set title='Replaced history' where id='first'");
    await denied("update ppm_schedules set deleted_at=null where id='first'");
    await denied("delete from ppm_schedules where id='first'");
    await denied("delete from ppm_schedules where id='active'");
    await denied("insert into ppm_schedules(id,site_id,title,deleted_at) values('forged','alpha','Forged',now())");
    await denied("update ppm_schedules set title='Different title',deleted_at=now() where id='active'");
    await db.exec("select delete_ppm_schedule('second')");
    check((await rows("select deleted_by from ppm_schedules where id='second'"))[0].deleted_by === 'fm', 'FM can delete at a second assigned facility');
    await db.exec("update profiles set site_ids=null where id='fm'");
    await denied("select delete_ppm_schedule('active')");
    await db.exec("update profiles set active=false where id='fm'");
    await denied("select delete_ppm_schedule('active')");
    await actor('00000000-0000-4000-8000-000000000002');
    await db.exec("select delete_ppm_schedule('foreign')");
    check((await rows("select deleted_by from ppm_schedules where id='foreign'"))[0].deleted_by === 'super', 'Supervisor can manage facilities globally');
    await actor('00000000-0000-4000-8000-000000000003');
    await db.exec("select delete_ppm_schedule('admin-task')");
    check((await rows("select deleted_by from ppm_schedules where id='admin-task'"))[0].deleted_by === 'admin', 'Admin can manage facilities globally');
    await denied("select delete_ppm_schedule('missing')");
    await db.exec('set role anon');
    await denied("select public.delete_ppm_schedule('active')");
    console.log(`PASS: ${checks} PPM database checks for authorised removal, retained history, immutable archives and unaffected work orders. In-memory database only.`);
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
