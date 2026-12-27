-- someone holding a valid link sees the group's name before having an account (nothing else is told; the token is 160 random bits)
create or replace function public.invite_name(p_token text) returns text language sql stable security definer set search_path to 'public', 'extensions' as $$
  select h.name from invites i join households h on h.id = i.household_id
   where i.token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex') and i.revoked_at is null and i.used_at is null and i.expires_at > now();
$$;
grant execute on function public.invite_name(text) to anon;
