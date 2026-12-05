-- xBloom integration: connection metadata (no secrets), sync job details, mapping verification.
-- All writes happen in the `xbloom` edge function with the service role; clients can only read.

alter table public.xbloom_connections
  add column if not exists account_hint text,          -- masked e-mail, e.g. m•••@gmail.com
  add column if not exists member_fp text,             -- HMAC of the xBloom member id (detects a different account on reconnect)
  add column if not exists last_checked_at timestamptz,
  add column if not exists last_error text,
  add column if not exists last_test jsonb;            -- report of the last live connection test

create unique index if not exists xbloom_one_household_conn
  on public.xbloom_connections(household_id) where scope = 'household';
create unique index if not exists xbloom_one_personal_conn
  on public.xbloom_connections(household_id, owner_user_id) where scope = 'personal';

alter table public.sync_jobs
  add column if not exists external_recipe_id text,
  add column if not exists share_url text,
  add column if not exists report jsonb,
  add column if not exists attempts int not null default 0;

alter table public.external_recipe_mappings
  add column if not exists share_verified boolean not null default false,
  add column if not exists diffs jsonb,
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists updated_at timestamptz not null default now();

-- personal connections are visible only to their owner; household ones to all members
create policy p_sel_scoped on public.xbloom_connections as restrictive for select to authenticated
  using (scope = 'household' or owner_user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['xbloom_connections','sync_jobs','external_recipe_mappings'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

-- members may delete their household's bag photos (replace / remove a photo)
create policy "xbl photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'coffee-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
