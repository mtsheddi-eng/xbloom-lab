create or replace function public.create_recipe(p jsonb)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare u uuid := require_uid(); hid uuid := my_household(); rid uuid; vid uuid; existing uuid; v_params jsonb := p->'params';
begin
  if hid is null then raise exception 'no_household'; end if;
  if nullif(p->>'source_url_norm','') is not null then
    select id into existing from recipes
      where household_id = hid and source_url_norm = p->>'source_url_norm' and archived_at is null;
    if existing is not null then raise exception 'duplicate_link:%', existing; end if;
  end if;
  if v_params is not null and jsonb_typeof(v_params) = 'object' then
    select r.id into existing from recipe_versions v join recipes r on r.current_version_id = v.id
      where v.household_id = hid and r.archived_at is null
        and v.fingerprint = encode(digest(v_params::text, 'sha256'), 'hex')
        and coalesce((p->>'allow_duplicate')::boolean, false) = false
      limit 1;
    if existing is not null then raise exception 'duplicate_params:%', existing; end if;
  end if;
  if (p->>'coffee_id') is not null and not exists (select 1 from coffees where id = (p->>'coffee_id')::uuid and household_id = hid) then
    raise exception 'coffee_not_in_household';
  end if;
  if (p->>'parent_recipe_id') is not null and not exists (select 1 from recipes where id = (p->>'parent_recipe_id')::uuid and household_id = hid) then
    raise exception 'parent_not_in_household';
  end if;
  insert into recipes(household_id, title, coffee_id, kind, source_type, source_url, source_url_norm, source_label,
                      mode, tags, notes, parent_recipe_id)
  values (hid, trim(p->>'title'), (p->>'coffee_id')::uuid,
          case when v_params is null then 'link_only' else 'structured' end,
          coalesce(p->>'source_type','manual'), nullif(p->>'source_url',''), nullif(p->>'source_url_norm',''),
          nullif(p->>'source_label',''), coalesce(p->>'mode', v_params->>'mode'),
          coalesce(array(select jsonb_array_elements_text(p->'tags')), '{}'), nullif(p->>'notes',''),
          (p->>'parent_recipe_id')::uuid)
  returning id into rid;
  if v_params is not null then
    insert into recipe_versions(household_id, recipe_id, version_no, params, fingerprint, equipment_snapshot, goal, explanation, change_summary)
    values (hid, rid, 1, v_params, encode(digest(v_params::text, 'sha256'), 'hex'), p->'equipment_snapshot',
            nullif(p->>'goal',''), nullif(p->>'explanation',''), nullif(p->>'change_summary',''))
    returning id into vid;
    update recipes set current_version_id = vid where id = rid;
  end if;
  return rid;
end $$;
