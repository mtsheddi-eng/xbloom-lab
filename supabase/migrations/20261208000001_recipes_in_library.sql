-- Experiments (brewed from «حضّر») stay out of the library until rated «ممتازة» or saved by hand.
alter table public.recipes add column if not exists in_library boolean not null default true;
-- create_recipe now also takes p->>'in_library' (default true); full body applied as migration "recipes_in_library".
