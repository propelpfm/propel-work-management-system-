begin;
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('propel-workflow-email', '* * * * *', 'select public.dispatch_workflow_emails();');
commit;
