-- 1) a cup compared with an earlier one of mine: 1 better, 0 the same, -1 less
alter table tastings add column vs_brew_id uuid references brew_sessions(id) on delete set null, add column vs smallint check (vs in (-1,0,1));
create or replace function guard_tasting() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then new.user_id := auth.uid(); end if;
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id; new.brew_session_id := old.brew_session_id; new.household_id := old.household_id;
  end if;
  if new.vs_brew_id is not null and (tg_op = 'INSERT' or new.vs_brew_id is distinct from old.vs_brew_id)
     and (new.vs_brew_id = new.brew_session_id or not exists (select 1 from brew_sessions b where b.id = new.vs_brew_id and b.household_id = new.household_id)) then
    raise exception 'not_found';
  end if;
  return new;
end $$;

-- 2) who drank it with me: each of them is asked (and reminded) for their own rating
alter table brew_sessions add column shared_with uuid[] not null default '{}';
alter table push_due drop constraint push_due_pkey;
alter table push_due add primary key (brew_session_id, user_id);
create function remind_after(p_snapshot jsonb) returns interval language sql immutable set search_path to 'public' as $$
  select case when p_snapshot->'brewed'->>'mode' = 'iced' then interval '8 minutes' else interval '18 minutes' end;   -- iced is drunk at once
$$;
create or replace function push_schedule() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into public.push_due(brew_session_id, user_id, send_at)
  values (new.id, coalesce(new.created_by, auth.uid()), now() + remind_after(new.equipment_snapshot)) on conflict do nothing;
  return new;
end $$;
create function share_brew(p_session uuid, p_users uuid[]) returns void language plpgsql security definer set search_path to 'public' as $$
declare u uuid := require_uid(); b brew_sessions%rowtype; who uuid[];
begin
  select * into b from brew_sessions where id = p_session for update;
  if not found or not is_member(b.household_id) then raise exception 'not_found'; end if;
  if b.created_by is distinct from u then raise exception 'not_allowed'; end if;
  select coalesce(array_agg(m.user_id order by m.user_id), '{}') into who from household_members m where m.household_id = b.household_id and m.user_id = any(p_users) and m.user_id <> u;
  update brew_sessions set shared_with = who where id = b.id;
  delete from push_due where brew_session_id = b.id and user_id <> u and sent_at is null and not user_id = any(who);
  if b.status <> 'cancelled' and b.created_at > now() - interval '1 day' then
    insert into push_due(brew_session_id, user_id, send_at)
      select b.id, x, greatest(b.created_at + remind_after(b.equipment_snapshot), now() + interval '1 minute') from unnest(who) x on conflict do nothing;
  end if;
end $$;
revoke all on function share_brew(uuid,uuid[]) from public, anon; grant execute on function share_brew(uuid,uuid[]) to authenticated, service_role;

-- 3) what was sent to the machine and what it answered, and errors of the app itself. Written by the person's own app; read on the server only
create table machine_logs(
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, household_id uuid references households(id) on delete cascade,
  brew_id uuid, kind text not null check (kind in ('brew','rinse','error')), outcome text not null check (char_length(outcome) <= 200), app text check (char_length(app) <= 60),
  data jsonb not null default '{}' check (pg_column_size(data) < 60000));
create index machine_logs_at on machine_logs(at desc);
alter table machine_logs enable row level security;
create policy p_ins on machine_logs for insert to authenticated with check (user_id = auth.uid() and (household_id is null or is_member(household_id)));
revoke all on machine_logs from anon, authenticated; grant insert on machine_logs to authenticated;
select cron.schedule('xbl-log-clean', '41 1 * * *', $c$delete from public.machine_logs where at < now() - interval '60 days'$c$);

-- 4) a recovery code: made while signed in, works once, kept as a hash
create table recovery_codes(user_id uuid primary key references auth.users(id) on delete cascade, hash text not null, made_at timestamptz not null default now(), tries int not null default 0, tried_at timestamptz);
alter table recovery_codes enable row level security;
revoke all on recovery_codes from anon, authenticated;
create function make_recovery_code() returns text language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare u uuid := require_uid(); b bytea := gen_random_bytes(16); abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text := '';
begin
  for i in 0..15 loop c := c || substr(abc, 1 + get_byte(b, i) % 31, 1); end loop;
  insert into recovery_codes(user_id, hash) values (u, encode(digest(u::text || c, 'sha256'), 'hex'))
    on conflict (user_id) do update set hash = excluded.hash, made_at = now(), tries = 0, tried_at = null;
  return substr(c,1,4)||'-'||substr(c,5,4)||'-'||substr(c,9,4)||'-'||substr(c,13,4);
end $$;
create function has_recovery_code() returns timestamptz language sql stable security definer set search_path to 'public' as $$ select made_at from recovery_codes where user_id = auth.uid() $$;
-- server only (the «recover» function): the account a code opens, once; ten wrong tries close it for an hour
create function use_recovery_code(p_email text, p_code text) returns uuid language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare r recovery_codes%rowtype;
begin
  select c.* into r from recovery_codes c join auth.users a on a.id = c.user_id where lower(a.email) = lower(trim(p_email)) for update of c;
  if not found then return null; end if;
  if r.tries >= 10 and r.tried_at > now() - interval '1 hour' then return null; end if;
  if r.hash = encode(digest(r.user_id::text || upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex') then
    delete from recovery_codes where user_id = r.user_id; return r.user_id;
  end if;
  update recovery_codes set tries = case when tried_at < now() - interval '1 hour' then 1 else tries + 1 end, tried_at = now() where user_id = r.user_id;
  return null;
end $$;
revoke all on function make_recovery_code() from public, anon; grant execute on function make_recovery_code() to authenticated;
revoke all on function has_recovery_code() from public, anon; grant execute on function has_recovery_code() to authenticated;
revoke all on function use_recovery_code(text,text) from public, anon, authenticated; grant execute on function use_recovery_code(text,text) to service_role;
