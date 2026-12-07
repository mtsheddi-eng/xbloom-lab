-- Rating reminder push: subscriptions + a queue row per brew (sent ~18 min after «بدأت التحضير»).
-- Only the edge function `push` (service role) reads/writes these; RLS on, no client policies.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

create table if not exists public.push_due (
  brew_session_id uuid primary key references public.brew_sessions(id) on delete cascade,
  user_id uuid not null,
  send_at timestamptz not null,
  sent_at timestamptz
);
alter table public.push_due enable row level security;
revoke all on public.push_due from anon, authenticated;

create or replace function public.push_schedule() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.push_due(brew_session_id, user_id, send_at)
  values (new.id, coalesce(new.created_by, auth.uid()), now() + interval '18 minutes')
  on conflict do nothing;
  return new;
end $$;
revoke all on function public.push_schedule() from public, anon, authenticated;
drop trigger if exists trg_push_schedule on public.brew_sessions;
create trigger trg_push_schedule after insert on public.brew_sessions for each row execute function public.push_schedule();
-- The once-a-minute sender job (pg_cron + pg_net → edge function `push`) is created separately because it embeds a secret key.
