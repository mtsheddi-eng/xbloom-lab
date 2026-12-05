-- Permanent recipe delete (owner's request: delete any recipe after an explicit confirmation in the app).
-- Allowed for the recipe's creator or the household owner.
-- Cascades: versions, favorites, xBloom links, brew sessions and their tastings.
-- Stock already deducted stays as it is (movements keep their history, brew link set null).
-- The copy inside the official xBloom app is NOT touched (external recipes are never deleted automatically).
create or replace function public.delete_recipe(p_recipe_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_uid(); r recipes%rowtype;
begin
  select * into r from recipes where id = p_recipe_id for update;
  if not found or not is_member(r.household_id) then raise exception 'not_found'; end if;
  if r.created_by is distinct from u and not exists (
    select 1 from household_members where household_id = r.household_id and user_id = u and role = 'owner') then
    raise exception 'not_owner';
  end if;
  delete from recipes where id = r.id;
end $$;
revoke all on function public.delete_recipe(uuid) from public, anon;
grant execute on function public.delete_recipe(uuid) to authenticated;
