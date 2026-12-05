-- xBloom Lab — Row Level Security, column privileges and atomic RPCs

-- display name derived from e-mail must fit the 40-char check
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, display_name) values (new.id, left(coalesce(split_part(new.email, '@', 1), ''), 40))
    on conflict do nothing;
  insert into user_settings(user_id, prefs) values (new.id, jsonb_build_object(
    'doseG', 18, 'brewWaterMl', 288, 'ratio', 16, 'mode', 'hot', 'mugMl', 380, 'useServer', true
  )) on conflict do nothing;
  return new;
end $$;

-- ───────────────────────── lock down defaults ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['profiles','user_settings','households','household_members','invites','equipment_profiles',
    'coffees','coffee_lots','stock_movements','recipes','recipe_versions','favorites','brew_sessions','tastings',
    'xbloom_connections','xbloom_connection_secrets','external_recipe_mappings','sync_jobs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- read access (RLS filters rows)
grant select on public.profiles, public.user_settings, public.households, public.household_members, public.invites,
  public.equipment_profiles, public.coffees, public.coffee_lots, public.stock_movements, public.recipes,
  public.recipe_versions, public.favorites, public.brew_sessions, public.tastings,
  public.xbloom_connections, public.external_recipe_mappings, public.sync_jobs to authenticated;
-- xbloom_connection_secrets: no grants at all to clients.

-- write access: only the columns a client may legitimately change
grant update (display_name, avatar) on public.profiles to authenticated;
grant insert (user_id, prefs), update (prefs) on public.user_settings to authenticated;
grant update (name) on public.households to authenticated;
grant insert (household_id, name, device, dripper, filter, water, server, mug, is_default),
      update (name, device, dripper, filter, water, server, mug, is_default) on public.equipment_profiles to authenticated;
grant insert (household_id, name, roaster, country, region, farm, variety, process, roast_level, altitude,
              flavor_notes, field_sources, source_url, photo_paths),
      update (name, roaster, country, region, farm, variety, process, roast_level, altitude,
              flavor_notes, field_sources, source_url, photo_paths, archived_at) on public.coffees to authenticated;
grant update (roast_date, bag_weight_g) on public.coffee_lots to authenticated;   -- stock via RPC only
grant update (title, coffee_id, mode, tags, notes, source_label, archived_at) on public.recipes to authenticated;
grant insert (user_id, recipe_id, household_id), delete on public.favorites to authenticated;
grant insert (household_id, recipe_id, recipe_version_id, lot_id, dose_g, equipment_snapshot) on public.brew_sessions to authenticated;
grant insert (household_id, brew_session_id, verdict, descriptors, stars, note),
      update (verdict, descriptors, stars, note) on public.tastings to authenticated;

-- ───────────────────────── policies ─────────────────────────
-- profiles: me + my household partner (display fields only exist in this table)
drop policy if exists p_sel on public.profiles;
create policy p_sel on public.profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from household_members a join household_members b on a.household_id = b.household_id
    where a.user_id = auth.uid() and b.user_id = profiles.id));
drop policy if exists p_upd on public.profiles;
create policy p_upd on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists p_all on public.user_settings;
create policy p_all on public.user_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists p_sel on public.households;
create policy p_sel on public.households for select to authenticated using (is_member(id));
drop policy if exists p_upd on public.households;
create policy p_upd on public.households for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

drop policy if exists p_sel on public.household_members;
create policy p_sel on public.household_members for select to authenticated using (is_member(household_id));

drop policy if exists p_sel on public.invites;
create policy p_sel on public.invites for select to authenticated using (
  exists (select 1 from household_members m where m.household_id = invites.household_id
          and m.user_id = auth.uid() and m.role = 'owner'));

-- shared household tables: member can read/insert/update; no hard delete (archive instead)
do $$
declare t text;
begin
  foreach t in array array['equipment_profiles','coffees','coffee_lots','recipes'] loop
    execute format('drop policy if exists p_sel on public.%I', t);
    execute format('create policy p_sel on public.%I for select to authenticated using (is_member(household_id))', t);
    execute format('drop policy if exists p_ins on public.%I', t);
    execute format('create policy p_ins on public.%I for insert to authenticated with check (is_member(household_id))', t);
    execute format('drop policy if exists p_upd on public.%I', t);
    execute format('create policy p_upd on public.%I for update to authenticated using (is_member(household_id)) with check (is_member(household_id))', t);
  end loop;
  foreach t in array array['stock_movements','recipe_versions','xbloom_connections','external_recipe_mappings','sync_jobs'] loop
    execute format('drop policy if exists p_sel on public.%I', t);
    execute format('create policy p_sel on public.%I for select to authenticated using (is_member(household_id))', t);
  end loop;
end $$;

drop policy if exists p_sel on public.favorites;
create policy p_sel on public.favorites for select to authenticated using (is_member(household_id));
drop policy if exists p_ins on public.favorites;
create policy p_ins on public.favorites for insert to authenticated with check (user_id = auth.uid() and is_member(household_id));
drop policy if exists p_del on public.favorites;
create policy p_del on public.favorites for delete to authenticated using (user_id = auth.uid());

drop policy if exists p_sel on public.brew_sessions;
create policy p_sel on public.brew_sessions for select to authenticated using (is_member(household_id));
drop policy if exists p_ins on public.brew_sessions;
create policy p_ins on public.brew_sessions for insert to authenticated with check (is_member(household_id));

drop policy if exists p_sel on public.tastings;
create policy p_sel on public.tastings for select to authenticated using (is_member(household_id));
drop policy if exists p_ins on public.tastings;
create policy p_ins on public.tastings for insert to authenticated with check (
  is_member(household_id) and exists (select 1 from brew_sessions b where b.id = brew_session_id
    and b.household_id = tastings.household_id and b.status = 'brewed'));
drop policy if exists p_upd on public.tastings;
create policy p_upd on public.tastings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ───────────────────────── RPCs ─────────────────────────
create or replace function public.require_uid() returns uuid language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  return u;
end $$;

create or replace function public.create_household(p_name text, p_display_name text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := require_uid(); hid uuid;
begin
  if exists (select 1 from household_members where user_id = u) then raise exception 'already_in_household'; end if;
  insert into households(name, created_by) values (trim(p_name), u) returning id into hid;
  insert into household_members(household_id, user_id, role, can_manage_integration) values (hid, u, 'owner', true);
  insert into equipment_profiles(household_id, name, is_default, created_by)
    values (hid, 'الأدوات المنزلية', true, u);
  if p_display_name is not null and trim(p_display_name) <> '' then
    update profiles set display_name = trim(p_display_name) where id = u;
  end if;
  return hid;
end $$;

-- returns the raw token once; only its sha256 is stored
create or replace function public.create_invite(p_hours int default 72)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := require_uid(); hid uuid; tok text; n int;
begin
  select household_id into hid from household_members where user_id = u and role = 'owner';
  if hid is null then raise exception 'not_owner'; end if;
  select count(*) into n from household_members where household_id = hid;
  if n >= (select max_members from households where id = hid) then raise exception 'household_full'; end if;
  -- one live invite at a time
  update invites set revoked_at = now() where household_id = hid and used_at is null and revoked_at is null;
  tok := translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into invites(household_id, token_hash, created_by, expires_at)
    values (hid, encode(digest(tok, 'sha256'), 'hex'), u, now() + make_interval(hours => least(greatest(p_hours, 1), 168)));
  return tok;
end $$;

create or replace function public.revoke_invites()
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); hid uuid;
begin
  select household_id into hid from household_members where user_id = u and role = 'owner';
  if hid is null then raise exception 'not_owner'; end if;
  update invites set revoked_at = now() where household_id = hid and used_at is null and revoked_at is null;
end $$;

create or replace function public.accept_invite(p_token text, p_display_name text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := require_uid(); inv invites%rowtype; n int;
begin
  select * into inv from invites where token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex') for update;
  if not found then raise exception 'invite_invalid'; end if;
  if inv.revoked_at is not null then raise exception 'invite_revoked'; end if;
  if inv.used_at is not null then raise exception 'invite_used'; end if;
  if inv.expires_at < now() then raise exception 'invite_expired'; end if;
  if exists (select 1 from household_members where user_id = u) then raise exception 'already_in_household'; end if;
  perform 1 from households where id = inv.household_id for update;
  select count(*) into n from household_members where household_id = inv.household_id;
  if n >= (select max_members from households where id = inv.household_id) then raise exception 'household_full'; end if;
  insert into household_members(household_id, user_id, role) values (inv.household_id, u, 'member');
  update invites set used_at = now(), used_by = u where id = inv.id;
  if p_display_name is not null and trim(p_display_name) <> '' then
    update profiles set display_name = trim(p_display_name) where id = u;
  end if;
  return inv.household_id;
end $$;

-- create a recipe (+ first version if params given) atomically
create or replace function public.create_recipe(p jsonb)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := require_uid(); hid uuid := my_household(); rid uuid; vid uuid; existing uuid; v_params jsonb := p->'params';
begin
  if hid is null then raise exception 'no_household'; end if;
  if nullif(p->>'source_url_norm','') is not null then
    select id into existing from recipes
      where household_id = hid and source_url_norm = p->>'source_url_norm' and archived_at is null;
    if existing is not null then raise exception 'duplicate_link:%', existing; end if;
  end if;
  if v_params is not null and jsonb_typeof(v_params) = 'object' then
    select r.id into existing from recipe_versions v join recipes r on r.current_version_id = v.id
      where v.household_id = hid and r.archived_at is null
        and v.fingerprint = encode(digest(v_params::text, 'sha256'), 'hex')
        and coalesce((p->>'allow_duplicate')::boolean, false) = false
      limit 1;
    if existing is not null then raise exception 'duplicate_params:%', existing; end if;
  end if;
  if (p->>'coffee_id') is not null and not exists (select 1 from coffees where id = (p->>'coffee_id')::uuid and household_id = hid) then
    raise exception 'coffee_not_in_household';
  end if;
  if (p->>'parent_recipe_id') is not null and not exists (select 1 from recipes where id = (p->>'parent_recipe_id')::uuid and household_id = hid) then
    raise exception 'parent_not_in_household';
  end if;
  insert into recipes(household_id, title, coffee_id, kind, source_type, source_url, source_url_norm, source_label,
                      mode, tags, notes, parent_recipe_id)
  values (hid, trim(p->>'title'), (p->>'coffee_id')::uuid,
          case when v_params is null then 'link_only' else 'structured' end,
          coalesce(p->>'source_type','manual'), nullif(p->>'source_url',''), nullif(p->>'source_url_norm',''),
          nullif(p->>'source_label',''), coalesce(p->>'mode', v_params->>'mode'),
          coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'), nullif(p->>'notes',''),
          (p->>'parent_recipe_id')::uuid)
  returning id into rid;
  if v_params is not null then
    insert into recipe_versions(household_id, recipe_id, version_no, params, fingerprint, equipment_snapshot, goal, explanation, change_summary)
    values (hid, rid, 1, v_params, encode(digest(v_params::text, 'sha256'), 'hex'), p->'equipment_snapshot',
            nullif(p->>'goal',''), nullif(p->>'explanation',''), nullif(p->>'change_summary',''))
    returning id into vid;
    update recipes set current_version_id = vid where id = rid;
  end if;
  return rid;
end $$;

-- new immutable version with optimistic concurrency on the recipe
create or replace function public.add_recipe_version(p_recipe_id uuid, p_params jsonb, p_change_summary text,
                                                     p_expected_revision int, p_goal text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := require_uid(); r recipes%rowtype; vid uuid; nextno int; cur jsonb;
begin
  select * into r from recipes where id = p_recipe_id for update;
  if not found or not is_member(r.household_id) then raise exception 'not_found'; end if;
  if r.revision <> p_expected_revision then raise exception 'conflict'; end if;
  select params into cur from recipe_versions where id = r.current_version_id;
  if cur = p_params then raise exception 'no_change'; end if;
  select coalesce(max(version_no), 0) + 1 into nextno from recipe_versions where recipe_id = r.id;
  insert into recipe_versions(household_id, recipe_id, version_no, params, fingerprint, change_summary, goal,
                              equipment_snapshot)
  values (r.household_id, r.id, nextno, p_params, encode(digest(p_params::text, 'sha256'), 'hex'),
          nullif(p_change_summary,''), p_goal,
          (select equipment_snapshot from recipe_versions where id = r.current_version_id))
  returning id into vid;
  update recipes set current_version_id = vid, kind = 'structured', mode = coalesce(p_params->>'mode', mode) where id = r.id;
  return vid;
end $$;

-- stock: add a new physical bag under an existing coffee
create or replace function public.add_lot(p_coffee_id uuid, p_roast_date date, p_bag_weight_g numeric, p_remaining_g numeric default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); hid uuid; lid uuid; rem numeric := coalesce(p_remaining_g, p_bag_weight_g);
begin
  select household_id into hid from coffees where id = p_coffee_id;
  if hid is null or not is_member(hid) then raise exception 'not_found'; end if;
  insert into coffee_lots(household_id, coffee_id, roast_date, bag_weight_g, remaining_g)
    values (hid, p_coffee_id, p_roast_date, p_bag_weight_g, rem) returning id into lid;
  insert into stock_movements(household_id, lot_id, kind, delta_g, note, created_by)
    values (hid, lid, 'add', coalesce(rem, 0), case when rem is null then 'كمية غير معروفة' end, u);
  return lid;
end $$;

-- manual correction: set remaining to a known value (or null = unknown)
create or replace function public.adjust_stock(p_lot_id uuid, p_remaining_g numeric, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); l coffee_lots%rowtype;
begin
  select * into l from coffee_lots where id = p_lot_id for update;
  if not found or not is_member(l.household_id) then raise exception 'not_found'; end if;
  if p_remaining_g is not null and p_remaining_g < 0 then raise exception 'negative_stock'; end if;
  update coffee_lots set remaining_g = p_remaining_g where id = l.id;
  insert into stock_movements(household_id, lot_id, kind, delta_g, note, created_by)
    values (l.household_id, l.id, 'adjust', coalesce(p_remaining_g, 0) - coalesce(l.remaining_g, 0), p_note, u);
end $$;

create or replace function public.archive_lot(p_lot_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); l coffee_lots%rowtype;
begin
  select * into l from coffee_lots where id = p_lot_id for update;
  if not found or not is_member(l.household_id) then raise exception 'not_found'; end if;
  update coffee_lots set archived_at = now() where id = l.id;
  insert into stock_movements(household_id, lot_id, kind, delta_g, created_by) values (l.household_id, l.id, 'archive', 0, u);
end $$;

-- confirm "حضّرت": idempotent, one deduction per session, never negative
create or replace function public.confirm_brew(p_session_id uuid, p_allow_shortfall boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); s brew_sessions%rowtype; l coffee_lots%rowtype; take numeric; short numeric := 0;
begin
  select * into s from brew_sessions where id = p_session_id for update;
  if not found or not is_member(s.household_id) then raise exception 'not_found'; end if;
  if s.status = 'brewed' then return jsonb_build_object('status','already_confirmed','deducted',0); end if;
  if s.status = 'cancelled' then raise exception 'session_cancelled'; end if;
  if s.lot_id is not null then
    select * into l from coffee_lots where id = s.lot_id for update;
    if l.remaining_g is not null then
      take := least(s.dose_g, l.remaining_g);
      short := s.dose_g - take;
      if short > 0 and not p_allow_shortfall then
        return jsonb_build_object('status','insufficient','remaining',l.remaining_g,'dose',s.dose_g);
      end if;
      update coffee_lots set remaining_g = l.remaining_g - take where id = l.id;
      insert into stock_movements(household_id, lot_id, kind, delta_g, brew_session_id, note, created_by)
        values (s.household_id, l.id, 'brew', -take, s.id,
                case when short > 0 then 'المخزون كان أقل من الجرعة بـ ' || short || ' غ' end, u);
    end if;
  end if;
  update brew_sessions set status = 'brewed', confirmed_at = now(), confirmed_by = u where id = s.id;
  return jsonb_build_object('status','confirmed','deducted',coalesce(take,0),'shortfall',short);
end $$;

create or replace function public.cancel_brew(p_session_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); s brew_sessions%rowtype;
begin
  select * into s from brew_sessions where id = p_session_id for update;
  if not found or not is_member(s.household_id) then raise exception 'not_found'; end if;
  if s.status = 'brewed' then raise exception 'already_brewed'; end if;
  update brew_sessions set status = 'cancelled' where id = s.id;
end $$;

-- documented correction of a confirmed brew: puts the coffee back, keeps history
create or replace function public.reverse_brew(p_session_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); s brew_sessions%rowtype; m stock_movements%rowtype;
begin
  select * into s from brew_sessions where id = p_session_id for update;
  if not found or not is_member(s.household_id) then raise exception 'not_found'; end if;
  if s.status <> 'brewed' then raise exception 'not_brewed'; end if;
  select * into m from stock_movements where brew_session_id = s.id and kind = 'brew';
  if found then
    update coffee_lots set remaining_g = coalesce(remaining_g, 0) - m.delta_g where id = m.lot_id;
    insert into stock_movements(household_id, lot_id, kind, delta_g, brew_session_id, note, created_by)
      values (s.household_id, m.lot_id, 'reverse', -m.delta_g, s.id, coalesce(p_note, 'تصحيح تحضير'), u);
  end if;
  update brew_sessions set status = 'cancelled' where id = s.id;
end $$;

-- RPC execution: authenticated only
do $$
declare f text;
begin
  foreach f in array array['create_household(text,text)','create_invite(int)','revoke_invites()','accept_invite(text,text)',
    'create_recipe(jsonb)','add_recipe_version(uuid,jsonb,text,int,text)','add_lot(uuid,date,numeric,numeric)',
    'adjust_stock(uuid,numeric,text)','archive_lot(uuid)','confirm_brew(uuid,boolean)','cancel_brew(uuid)',
    'reverse_brew(uuid,text)','is_member(uuid)','my_household()','require_uid()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ───────────────────────── storage: private bag photos per household ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coffee-photos', 'coffee-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "xbl photos read" on storage.objects;
create policy "xbl photos read" on storage.objects for select to authenticated
  using (bucket_id = 'coffee-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "xbl photos write" on storage.objects;
create policy "xbl photos write" on storage.objects for insert to authenticated
  with check (bucket_id = 'coffee-photos' and public.is_member(((storage.foldername(name))[1])::uuid));

-- ───────────────────────── realtime ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['coffees','coffee_lots','recipes','recipe_versions','brew_sessions','tastings','favorites','household_members','profiles'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;
