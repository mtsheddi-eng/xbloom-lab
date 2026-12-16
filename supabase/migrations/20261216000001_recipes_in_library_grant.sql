-- «احفظها في وصفاتنا» / rating «ممتازة» update recipes.in_library straight from the app, but `authenticated` only had
-- column-level UPDATE on (title, coffee_id, source_label, mode, tags, notes, archived_at). in_library (added 2026-12-08) was never granted,
-- so the save failed with "permission denied for table recipes". One column, same rule as its siblings (RLS still limits it to the household).
grant update (in_library) on public.recipes to authenticated;
