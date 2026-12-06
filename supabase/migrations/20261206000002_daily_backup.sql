-- Daily in-database snapshot of household data (no secrets). Keeps the last 14 automatic copies.
-- NOTE: pending approval — not yet applied to the live project.
create extension if not exists pg_cron;
create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;
create table if not exists backup.snapshots (id bigserial primary key, taken_at timestamptz default now(), note text, data jsonb);
revoke all on backup.snapshots from public, anon, authenticated;

create or replace function backup.take_snapshot(p_note text default 'daily') returns bigint
language plpgsql security definer set search_path = public, backup as $$
declare v_id bigint;
begin
  insert into backup.snapshots(note, data) select p_note, json_build_object(
   'households', (select json_agg(h) from households h), 'members', (select json_agg(m) from household_members m),
   'profiles', (select json_agg(p) from profiles p), 'user_settings', (select json_agg(s) from user_settings s),
   'equipment_profiles', (select json_agg(e) from equipment_profiles e), 'coffees', (select json_agg(c) from coffees c),
   'coffee_lots', (select json_agg(l) from coffee_lots l), 'stock_movements', (select json_agg(x) from stock_movements x),
   'recipes', (select json_agg(r) from recipes r), 'recipe_versions', (select json_agg(v) from recipe_versions v),
   'favorites', (select json_agg(f) from favorites f), 'brew_sessions', (select json_agg(b) from brew_sessions b),
   'tastings', (select json_agg(t) from tastings t), 'external_recipe_mappings', (select json_agg(x) from external_recipe_mappings x))::jsonb
  returning id into v_id;
  delete from backup.snapshots where note = 'daily' and id not in (select id from backup.snapshots where note = 'daily' order by id desc limit 14);
  return v_id;
end $$;
revoke all on function backup.take_snapshot(text) from public, anon, authenticated;

select cron.unschedule('xbl-daily-backup') where exists (select 1 from cron.job where jobname = 'xbl-daily-backup');
select cron.schedule('xbl-daily-backup', '17 0 * * *', $$select backup.take_snapshot('daily')$$);
