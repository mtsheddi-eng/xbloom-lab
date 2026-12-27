-- A person may belong to several groups («البيت», «الربع»). Everything a group holds stays behind is_member(household_id), as before.
-- Bags alone (name, facts, photo, the roaster's own recipe) are offered to every signed-in member of any group when they add a coffee; nothing says whose they were.

alter table household_members drop constraint household_members_user_id_key;
create index if not exists household_members_user_idx on household_members(user_id, joined_at);
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'households'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%max_members%';
  execute format('alter table households drop constraint %I', c);
end $$;
alter table households add constraint households_max_members_check check (max_members between 1 and 6);
alter table households alter column max_members set default 6;
update households set max_members = 6;

-- without a named group: the first one joined (what an app opened before this change means)
create or replace function my_household() returns uuid language sql stable security definer set search_path to 'public' as $$
  select household_id from household_members where user_id = auth.uid() order by joined_at, household_id limit 1;
$$;

create or replace function create_group(p_name text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare u uuid := require_uid(); hid uuid; cid uuid; c xbloom_connections%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('create_group' || u::text));
  if not exists (select 1 from household_members where user_id = u) then raise exception 'signup_closed'; end if;
  if (select count(*) from households where created_by = u) >= 6 then raise exception 'too_many_groups'; end if;
  insert into households(name, created_by) values (left(trim(p_name), 60), u) returning id into hid;
  insert into household_members(household_id, user_id, role, can_manage_integration) values (hid, u, 'owner', true);
  insert into equipment_profiles(household_id, name, is_default, created_by) values (hid, 'الأدوات المنزلية', true, u);
  -- my own xBloom account comes along, as MINE: nobody else in the group sees it or sends through it
  select x.* into c from xbloom_connections x where x.connected_by = u and x.status = 'connected' and is_member(x.household_id)
    order by (x.scope = 'personal') desc, x.connected_at desc limit 1;
  if found then
    insert into xbloom_connections(household_id, owner_user_id, scope, label, status, connected_by, connected_at, account_hint, member_fp, last_checked_at)
      values (hid, u, 'personal', 'حسابي', 'connected', u, c.connected_at, c.account_hint, c.member_fp, c.last_checked_at) returning id into cid;
    insert into xbloom_connection_secrets(connection_id, encrypted_session) select cid, encrypted_session from xbloom_connection_secrets where connection_id = c.id;
  end if;
  return hid;
end $$;

drop function create_invite(integer);
create function create_invite(p_hours integer default 72, p_household uuid default null) returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare u uuid := require_uid(); hid uuid := coalesce(p_household, my_household()); tok text; n int; room int;
begin
  if not exists (select 1 from household_members where household_id = hid and user_id = u and role = 'owner') then raise exception 'not_owner'; end if;
  perform 1 from households where id = hid for update;
  select count(*) into n from household_members where household_id = hid;
  select max_members - n into room from households where id = hid;
  if room <= 0 then raise exception 'household_full'; end if;
  -- one link per person: never more open links than free places (the oldest ones stop)
  update invites set revoked_at = now() where id in (
    select id from invites where household_id = hid and used_at is null and revoked_at is null and expires_at > now() order by created_at desc offset room - 1);
  tok := translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into invites(household_id, token_hash, created_by, expires_at)
    values (hid, encode(digest(tok, 'sha256'), 'hex'), u, now() + make_interval(hours => least(greatest(p_hours, 1), 168)));
  return tok;
end $$;

drop function revoke_invites();
create function revoke_invites(p_household uuid default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare u uuid := require_uid(); hid uuid := coalesce(p_household, my_household());
begin
  if not exists (select 1 from household_members where household_id = hid and user_id = u and role = 'owner') then raise exception 'not_owner'; end if;
  update invites set revoked_at = now() where household_id = hid and used_at is null and revoked_at is null;
end $$;

create or replace function accept_invite(p_token text, p_display_name text default null) returns uuid language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare u uuid := require_uid(); inv invites%rowtype; n int;
begin
  select * into inv from invites where token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex') for update;
  if not found then raise exception 'invite_invalid'; end if;
  if exists (select 1 from household_members where user_id = u and household_id = inv.household_id) then raise exception 'already_in_household'; end if;
  if inv.revoked_at is not null then raise exception 'invite_revoked'; end if;
  if inv.used_at is not null then raise exception 'invite_used'; end if;
  if inv.expires_at < now() then raise exception 'invite_expired'; end if;
  perform 1 from households where id = inv.household_id for update;
  select count(*) into n from household_members where household_id = inv.household_id;
  if n >= (select max_members from households where id = inv.household_id) then raise exception 'household_full'; end if;
  insert into household_members(household_id, user_id, role) values (inv.household_id, u, 'member');
  update invites set used_at = now(), used_by = u where id = inv.id;
  if p_display_name is not null and trim(p_display_name) <> '' then update profiles set display_name = trim(p_display_name) where id = u; end if;
  return inv.household_id;
end $$;

-- the name of the group behind a link, for someone who holds the link
create function invite_name(p_token text) returns text language sql stable security definer set search_path to 'public', 'extensions' as $$
  select h.name from invites i join households h on h.id = i.household_id
   where auth.uid() is not null and i.token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex') and i.revoked_at is null and i.used_at is null and i.expires_at > now();
$$;

-- leave a group (or its owner takes someone out). What the person added stays with the group
create function leave_group(p_household uuid, p_user uuid default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare u uuid := require_uid(); who uuid := coalesce(p_user, auth.uid()); boss boolean;
begin
  perform 1 from households where id = p_household for update;
  select role = 'owner' into boss from household_members where household_id = p_household and user_id = u;
  if boss is null then raise exception 'not_found'; end if;
  if who <> u and not boss then raise exception 'not_owner'; end if;
  if who = u and boss and exists (select 1 from household_members where household_id = p_household and user_id <> u) then raise exception 'owner_stays'; end if;
  if who = u and (select count(*) from household_members where user_id = u) < 2 then raise exception 'last_group'; end if;
  delete from xbloom_connections where household_id = p_household and scope = 'personal' and owner_user_id = who;
  delete from household_members where household_id = p_household and user_id = who;
  update invites set revoked_at = now() where household_id = p_household and used_at is null and revoked_at is null and who = u;
end $$;

-- recipes and cups name their group themselves
do $$ declare s text; begin
  s := pg_get_functiondef('create_recipe(jsonb)'::regprocedure);
  s := replace(s, 'hid uuid := my_household();', 'hid uuid := coalesce(nullif(p->>''household_id'','''')::uuid, my_household());');
  s := replace(s, 'if hid is null then raise exception ''no_household''; end if;', 'if hid is null or not is_member(hid) then raise exception ''no_household''; end if;');
  if s not like '%not is_member(hid)%' or s not like '%p->>''household_id''%' then raise exception 'create_recipe not patched'; end if;
  execute s;
  s := pg_get_functiondef('sync_brew(jsonb)'::regprocedure);
  s := replace(s, 'hid uuid := my_household();', 'hid uuid := (select v.household_id from recipe_versions v where v.id = (p->>''recipe_version_id'')::uuid);');
  s := replace(s, 'if hid is null then raise exception ''no_household''; end if;', 'if hid is null or not is_member(hid) then raise exception ''not_found''; end if;');
  if s not like '%not is_member(hid)%' or s like '%my_household%' then raise exception 'sync_brew not patched'; end if;
  execute s;
end $$;

-- ───── ready coffees ─────
create function coffee_key(p_name text, p_roaster text) returns text language sql immutable set search_path to 'public' as $$
  select regexp_replace(lower(regexp_replace(coalesce(p_name,''), '\(.*?\)', '', 'g')), '\s+', '', 'g') || '|' || regexp_replace(lower(regexp_replace(coalesce(p_roaster,''), '\(.*?\)', '', 'g')), '\s+', '', 'g');
$$;

create function ready_coffees(p_household uuid) returns table(id uuid, name text, roaster text, country text, region text, farm text, process text, variety text, altitude text, roast_level text, flavor_notes text[], photo text, has_recipe boolean)
language sql stable security definer set search_path to 'public' as $$
  select * from (
    select distinct on (coffee_key(c.name, c.roaster)) c.id, c.name, c.roaster, c.country, c.region, c.farm, c.process, c.variety, c.altitude, c.roast_level, c.flavor_notes,
      coalesce((select x from unnest(c.photo_paths) x where x not like '%/today-%' limit 1), c.photo_paths[1]),
      exists (select 1 from recipes r where r.coffee_id = c.id and r.archived_at is null and '·original' = any(r.tags) and r.current_version_id is not null)
    from coffees c where is_member(p_household) and c.household_id <> p_household
    order by coffee_key(c.name, c.roaster), (cardinality(c.photo_paths) > 0) desc, c.created_at
  ) q order by 2 limit 300;
$$;

-- a bag's photo may be read by any member of any group (the bucket itself stays private)
create function is_bag_photo(p_path text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from household_members where user_id = auth.uid()) and exists (select 1 from coffees where photo_paths @> array[p_path]);
$$;
create policy "xbl bag photos read" on storage.objects for select to authenticated using (bucket_id = 'coffee-photos' and public.is_bag_photo(name));

create function copy_recipe_into(p_recipe uuid, p_household uuid, p_coffee uuid) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare r recipes%rowtype; v recipe_versions%rowtype; rid uuid; vid uuid;
begin
  select * into r from recipes where id = p_recipe;
  select * into v from recipe_versions where id = r.current_version_id;
  if r.id is null or v.id is null then raise exception 'not_found'; end if;
  select x.id into rid from recipes x join recipe_versions y on y.id = x.current_version_id
    where x.household_id = p_household and x.archived_at is null and x.coffee_id is not distinct from p_coffee and y.fingerprint = v.fingerprint limit 1;
  if rid is not null then return rid; end if;
  insert into recipes(household_id, title, coffee_id, kind, source_type, source_url, source_label, mode, tags, in_library)
    values (p_household, r.title, p_coffee, 'structured', case when r.source_type = 'fork' then 'manual' else r.source_type end, r.source_url, r.source_label, r.mode,
            case when '·original' = any(r.tags) then array['·original'] else '{}'::text[] end, true) returning id into rid;
  insert into recipe_versions(household_id, recipe_id, version_no, params, fingerprint, equipment_snapshot, goal, explanation)
    values (p_household, rid, 1, v.params, v.fingerprint, v.equipment_snapshot, v.goal, v.explanation) returning id into vid;
  update recipes set current_version_id = vid where id = rid;
  return rid;
end $$;

-- p_photos: copies already made inside the group's own folder
create function add_ready_coffee(p_household uuid, p_source uuid, p_photos text[] default '{}') returns uuid language plpgsql security definer set search_path to 'public' as $$
declare u uuid := require_uid(); c coffees%rowtype; cid uuid; r record;
begin
  if not is_member(p_household) then raise exception 'no_household'; end if;
  if exists (select 1 from unnest(p_photos) x where x not like p_household::text || '/%') or cardinality(p_photos) > 4 then raise exception 'not_found'; end if;
  perform pg_advisory_xact_lock(hashtext('ready' || p_household::text));
  select * into c from coffees where id = p_source;
  if not found then raise exception 'not_found'; end if;
  select x.id into cid from coffees x where x.household_id = p_household and x.archived_at is null and coffee_key(x.name, x.roaster) = coffee_key(c.name, c.roaster) limit 1;
  if cid is not null then return cid; end if;
  insert into coffees(household_id, name, roaster, country, region, farm, process, variety, altitude, roast_level, flavor_notes, source_url, field_sources, photo_paths)
    values (p_household, c.name, c.roaster, c.country, c.region, c.farm, c.process, c.variety, c.altitude, case when c.roast_level like '<%' then null else c.roast_level end,
            c.flavor_notes, c.source_url, c.field_sources, p_photos) returning id into cid;
  for r in select id from recipes where coffee_id = c.id and archived_at is null and '·original' = any(tags) and current_version_id is not null loop
    perform copy_recipe_into(r.id, p_household, cid);
  end loop;
  return cid;
end $$;

-- all the photos of a ready bag (to copy them)
create function ready_photos(p_source uuid) returns text[] language sql stable security definer set search_path to 'public' as $$
  select photo_paths from coffees where id = p_source and exists (select 1 from household_members where user_id = auth.uid());
$$;

-- my recipe into another group of mine; its coffee is already there (add_ready_coffee first)
create function copy_recipe(p_recipe uuid, p_household uuid, p_coffee uuid) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare u uuid := require_uid();
begin
  if not exists (select 1 from recipes where id = p_recipe and is_member(household_id)) or not is_member(p_household) then raise exception 'not_found'; end if;
  if p_coffee is not null and not exists (select 1 from coffees where id = p_coffee and household_id = p_household) then raise exception 'not_found'; end if;
  return copy_recipe_into(p_recipe, p_household, p_coffee);
end $$;

do $$ declare f text; begin
  foreach f in array array['create_group(text)','create_invite(integer,uuid)','revoke_invites(uuid)','invite_name(text)','leave_group(uuid,uuid)','ready_coffees(uuid)','is_bag_photo(text)','add_ready_coffee(uuid,uuid,text[])','ready_photos(uuid)','copy_recipe(uuid,uuid,uuid)'] loop
    execute format('revoke all on function %s from public, anon', f); execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  revoke all on function copy_recipe_into(uuid,uuid,uuid) from public, anon, authenticated;
  revoke all on function coffee_key(text,text) from public, anon;
end $$;
