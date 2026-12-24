create or replace function public.patch_prefs(p jsonb) returns jsonb
language plpgsql security invoker set search_path to 'public' as $$
declare u uuid := auth.uid(); cur jsonb; nxt jsonb; k text;
begin
  if u is null then raise exception 'not_authenticated'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'bad_input'; end if;
  insert into user_settings(user_id, prefs) values (u, '{}'::jsonb) on conflict (user_id) do nothing;
  select coalesce(prefs, '{}'::jsonb) into cur from user_settings where user_id = u for update;
  nxt := cur || p;
  -- one entry per coffee inside these two: entries that were not sent stay
  foreach k in array array['lastBrew','learnReset'] loop
    if jsonb_typeof(p->k) = 'object' and jsonb_typeof(cur->k) = 'object' then nxt := jsonb_set(nxt, array[k], (cur->k) || (p->k)); end if;
  end loop;
  for k in select key from jsonb_each(p) where value = 'null'::jsonb loop nxt := nxt - k; end loop;
  update user_settings set prefs = nxt where user_id = u;
  return nxt;
end $$;
revoke all on function public.patch_prefs(jsonb) from public, anon;
grant execute on function public.patch_prefs(jsonb) to authenticated;

-- this app belongs to one house: a new account can only join it with an invite, never open another house (and spend its services)
create or replace function public.create_household(p_name text, p_display_name text default null) returns uuid
language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare u uuid := require_uid(); hid uuid;
begin
  if exists (select 1 from household_members where user_id = u) then raise exception 'already_in_household'; end if;
  if exists (select 1 from households) then raise exception 'signup_closed'; end if;
  insert into households(name, created_by) values (trim(p_name), u) returning id into hid;
  insert into household_members(household_id, user_id, role, can_manage_integration) values (hid, u, 'owner', true);
  insert into equipment_profiles(household_id, name, is_default, created_by)
    values (hid, 'الأدوات المنزلية', true, u);
  if p_display_name is not null and trim(p_display_name) <> '' then
    update profiles set display_name = trim(p_display_name) where id = u;
  end if;
  return hid;
end $function$;

-- a daily ceiling for automatic bag reading (counted by the server function only)
create table if not exists public.ai_usage (household_id uuid not null references public.households(id) on delete cascade, day date not null default (now() at time zone 'Asia/Riyadh')::date, n int not null default 0, primary key (household_id, day));
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
create or replace function public.ai_take(p_household uuid, p_max int) returns boolean
language plpgsql security definer set search_path to 'public' as $$
declare c int;
begin
  insert into ai_usage(household_id, n) values (p_household, 1) on conflict (household_id, day) do update set n = ai_usage.n + 1 returning n into c;
  return c <= p_max;
end $$;
revoke all on function public.ai_take(uuid, int) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, int) to service_role;
