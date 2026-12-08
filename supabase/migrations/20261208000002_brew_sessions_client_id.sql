-- the app sends its own random id per brew press, so a retry or double tap can't log the same brew twice
grant insert (id) on public.brew_sessions to authenticated;
