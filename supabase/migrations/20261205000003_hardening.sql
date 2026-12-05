-- Advisor fixes: pin search_path on trigger helpers; signup trigger not callable via the API.
alter function public.require_uid() set search_path = public;
alter function public.guard_tasting() set search_path = public;
alter function public.forbid_update() set search_path = public;
alter function public.touch_row() set search_path = public;
alter function public.touch_updated_at() set search_path = public;
alter function public.set_created_by() set search_path = public;
alter function public.freeze_household() set search_path = public;
revoke all on function public.handle_new_user() from public, anon, authenticated;
-- xbloom_connection_secrets intentionally has RLS on and no policies: service role only.
comment on table public.xbloom_connection_secrets is 'Encrypted xBloom sessions. No client policies by design; edge functions (service role) only.';
