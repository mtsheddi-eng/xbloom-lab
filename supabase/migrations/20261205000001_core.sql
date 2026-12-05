-- xBloom Lab — core schema (households, profiles, equipment, coffees, stock, recipes, brews, tastings)
-- Idempotent where practical. All shared rows carry household_id; RLS ties every operation to real membership.

create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────── helpers ─────────────────────────
create or replace function public.touch_row() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.revision := coalesce(old.revision, 0) + 1;
    new.updated_by := auth.uid();
  end if;
  return new;
end $$;

-- ───────────────────────── identity ─────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  avatar text not null default '☕' check (char_length(avatar) <= 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- private per-user settings (taste defaults); never readable by the partner
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  max_members int not null default 2 check (max_members between 1 and 2),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  can_manage_integration boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id) -- v1: one household per person
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users(id),
  revoked_at timestamptz
);

create or replace function public.is_member(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members m where m.household_id = hid and m.user_id = auth.uid());
$$;

create or replace function public.my_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from household_members where user_id = auth.uid() limit 1;
$$;

-- ───────────────────────── equipment ─────────────────────────
create table if not exists public.equipment_profiles (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null default 'الأدوات المنزلية',
  device text not null default 'xbloom_studio',
  dripper text not null default 'omni_dripper_2',
  filter text, water text, server text, mug text,
  is_default boolean not null default false,
  revision int not null default 1,
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (id, household_id)
);

-- ───────────────────────── coffees & stock ─────────────────────────
create table if not exists public.coffees (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  roaster text, country text, region text, farm text, variety text,
  process text, roast_level text, altitude text,
  flavor_notes text[] not null default '{}',
  -- per-field provenance: {"country":"bag"|"source"|"user"}
  field_sources jsonb not null default '{}'::jsonb,
  source_url text,
  photo_paths text[] not null default '{}',
  archived_at timestamptz,
  revision int not null default 1,
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (id, household_id)
);

create table if not exists public.coffee_lots (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  coffee_id uuid not null,
  roast_date date,
  bag_weight_g numeric(7,1) check (bag_weight_g is null or bag_weight_g > 0),
  remaining_g numeric(7,1) check (remaining_g is null or remaining_g >= 0), -- null = unknown
  archived_at timestamptz,
  revision int not null default 1,
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (id, household_id),
  foreign key (coffee_id, household_id) references public.coffees(id, household_id) on delete cascade
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  lot_id uuid not null,
  kind text not null check (kind in ('add','brew','adjust','reverse','archive')),
  delta_g numeric(7,1) not null default 0,
  brew_session_id uuid,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (lot_id, household_id) references public.coffee_lots(id, household_id) on delete cascade
);
create unique index if not exists stock_one_brew_deduction
  on public.stock_movements(brew_session_id) where kind = 'brew';

-- ───────────────────────── recipes ─────────────────────────
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  coffee_id uuid,
  kind text not null default 'structured' check (kind in ('structured','link_only')),
  source_type text not null default 'manual'
    check (source_type in ('manual','paste_json','paste_text','link','ai','xbloom_import','fork')),
  source_url text,
  source_url_norm text,
  source_label text,
  mode text check (mode in ('hot','iced')),
  tags text[] not null default '{}',
  notes text,
  parent_recipe_id uuid references public.recipes(id) on delete set null,
  current_version_id uuid,
  archived_at timestamptz,
  revision int not null default 1,
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (id, household_id),
  foreign key (coffee_id, household_id) references public.coffees(id, household_id)
);
create unique index if not exists recipes_unique_link
  on public.recipes(household_id, source_url_norm) where source_url_norm is not null and archived_at is null;

create table if not exists public.recipe_versions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  recipe_id uuid not null,
  version_no int not null,
  params jsonb not null,          -- executable recipe contract (schemaVersion 1)
  fingerprint text not null,      -- sha256 of canonical params, for duplicate detection
  equipment_snapshot jsonb,
  goal text,
  explanation text,
  change_summary text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (recipe_id, version_no),
  unique (id, household_id),
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete cascade
);
create index if not exists recipe_versions_fp on public.recipe_versions(household_id, fingerprint);

do $$ begin
  alter table public.recipes add constraint recipes_current_version_fk
    foreign key (current_version_id) references public.recipe_versions(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  household_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, recipe_id),
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete cascade
);

-- ───────────────────────── brews & tastings ─────────────────────────
create table if not exists public.brew_sessions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  recipe_id uuid not null,
  recipe_version_id uuid not null,
  lot_id uuid,
  dose_g numeric(5,1) not null check (dose_g > 0),
  status text not null default 'pending' check (status in ('pending','brewed','cancelled')),
  equipment_snapshot jsonb,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users(id),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (id, household_id),
  foreign key (recipe_id, household_id) references public.recipes(id, household_id) on delete cascade,
  foreign key (recipe_version_id, household_id) references public.recipe_versions(id, household_id),
  foreign key (lot_id, household_id) references public.coffee_lots(id, household_id)
);

do $$ begin
  alter table public.stock_movements add constraint stock_brew_fk
    foreign key (brew_session_id) references public.brew_sessions(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.tastings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  brew_session_id uuid not null,
  user_id uuid not null references auth.users(id) default auth.uid(),
  verdict text not null check (verdict in ('great','ok','needs_work')),
  descriptors text[] not null default '{}',
  stars int check (stars between 1 and 5),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (brew_session_id, user_id),
  foreign key (brew_session_id, household_id) references public.brew_sessions(id, household_id) on delete cascade
);

-- ───────────────────────── xBloom integration (data model only; adapter in phase 0) ─────────────────────────
create table if not exists public.xbloom_connections (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  scope text not null check (scope in ('household','personal')),
  owner_user_id uuid references auth.users(id),   -- set when scope = personal
  label text,
  status text not null default 'disconnected' check (status in ('connected','expired','disconnected')),
  connected_by uuid references auth.users(id),
  connected_at timestamptz,
  created_at timestamptz not null default now()
);
-- secrets live in a table with RLS on and NO policies: only the service role (edge functions) can read it
create table if not exists public.xbloom_connection_secrets (
  connection_id uuid primary key references public.xbloom_connections(id) on delete cascade,
  encrypted_session text not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.external_recipe_mappings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  recipe_version_id uuid not null,
  connection_id uuid not null references public.xbloom_connections(id) on delete cascade,
  external_recipe_id text not null,
  share_url text,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  unique (recipe_version_id, connection_id),
  foreign key (recipe_version_id, household_id) references public.recipe_versions(id, household_id) on delete cascade
);
create table if not exists public.sync_jobs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  recipe_version_id uuid not null,
  connection_id uuid references public.xbloom_connections(id) on delete set null,
  idempotency_key text not null unique,
  status text not null default 'saved' check (status in
    ('saved','sending','synced_verified','synced_unverified','offline','failed','unknown')),
  error text,
  requested_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (recipe_version_id, household_id) references public.recipe_versions(id, household_id) on delete cascade
);

-- ───────────────────────── triggers ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['equipment_profiles','coffees','coffee_lots','recipes'] loop
    execute format('drop trigger if exists trg_touch on public.%I', t);
    execute format('create trigger trg_touch before update on public.%I for each row execute function public.touch_row()', t);
  end loop;
end $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_touch on public.profiles;
create trigger trg_touch before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists trg_touch on public.user_settings;
create trigger trg_touch before update on public.user_settings for each row execute function public.touch_updated_at();
drop trigger if exists trg_touch on public.tastings;
create trigger trg_touch before update on public.tastings for each row execute function public.touch_updated_at();

-- server-set authorship on insert (never trust client-sent ids)
create or replace function public.set_created_by() returns trigger language plpgsql as $$
begin new.created_by := auth.uid(); return new; end $$;
do $$
declare t text;
begin
  foreach t in array array['equipment_profiles','coffees','coffee_lots','recipes','recipe_versions','brew_sessions'] loop
    execute format('drop trigger if exists trg_created_by on public.%I', t);
    execute format('create trigger trg_created_by before insert on public.%I for each row execute function public.set_created_by()', t);
  end loop;
end $$;

-- tastings: user_id always the caller; cannot be moved to another session
create or replace function public.guard_tasting() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.user_id := auth.uid(); end if;
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id; new.brew_session_id := old.brew_session_id; new.household_id := old.household_id;
  end if;
  return new;
end $$;
drop trigger if exists trg_guard on public.tastings;
create trigger trg_guard before insert or update on public.tastings for each row execute function public.guard_tasting();

-- recipe versions are immutable history
create or replace function public.forbid_update() returns trigger language plpgsql as $$
begin raise exception 'immutable'; end $$;
drop trigger if exists trg_immutable on public.recipe_versions;
create trigger trg_immutable before update on public.recipe_versions for each row execute function public.forbid_update();

-- household_id cannot be changed on shared rows
create or replace function public.freeze_household() returns trigger language plpgsql as $$
begin
  if new.household_id is distinct from old.household_id then raise exception 'household_id is immutable'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['equipment_profiles','coffees','coffee_lots','recipes','brew_sessions'] loop
    execute format('drop trigger if exists trg_freeze_hh on public.%I', t);
    execute format('create trigger trg_freeze_hh before update on public.%I for each row execute function public.freeze_household()', t);
  end loop;
end $$;

-- brew sessions: status changes only via RPC (confirm/cancel). Clients may not edit them directly.

-- new auth user → profile + settings
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, display_name) values (new.id, coalesce(split_part(new.email, '@', 1), ''))
    on conflict do nothing;
  insert into user_settings(user_id, prefs) values (new.id, jsonb_build_object(
    'doseG', 18, 'brewWaterMl', 288, 'ratio', 16, 'mode', 'hot', 'mugMl', 380, 'useServer', true
  )) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
