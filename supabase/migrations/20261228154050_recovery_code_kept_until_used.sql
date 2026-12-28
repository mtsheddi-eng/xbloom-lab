-- the code is checked here and removed by the «recover» function only after the new password is really saved
create or replace function use_recovery_code(p_email text, p_code text) returns uuid language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare r recovery_codes%rowtype;
begin
  select c.* into r from recovery_codes c join auth.users a on a.id = c.user_id where lower(a.email) = lower(trim(p_email)) for update of c;
  if not found then return null; end if;
  if r.tries >= 10 and r.tried_at > now() - interval '1 hour' then return null; end if;
  if r.hash = encode(digest(r.user_id::text || upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex') then return r.user_id; end if;
  update recovery_codes set tries = case when tried_at < now() - interval '1 hour' then 1 else tries + 1 end, tried_at = now() where user_id = r.user_id;
  return null;
end $$;
