-- a send that died without an answer stayed «sending» for ever and blocked every retry. After 2 minutes its outcome is «unknown»:
-- the xbloom function then looks for the recipe in the account first and creates it only if it is not there.
select cron.schedule('xbl-free-stuck-sync', '*/2 * * * *', $$update public.sync_jobs set status = 'unknown', error = 'no_answer', updated_at = now() where status = 'sending' and updated_at < now() - interval '2 minutes'$$);
