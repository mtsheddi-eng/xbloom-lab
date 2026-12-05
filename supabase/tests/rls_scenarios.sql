-- Database acceptance scenarios (A01, A02, A05, A14–A18). Runs inside a transaction and rolls back.
-- Usage: paste into the SQL editor (or execute_sql). Output: one row per check with ok=true/false.
begin;
create temp table _r(n serial, check_name text, ok boolean, detail text) on commit drop;
grant all on _r to authenticated; grant usage on sequence _r_n_seq to authenticated;

insert into auth.users(id, email, aud, role, instance_id) values
 ('00000000-0000-0000-0000-0000000000a1','a@test.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-0000000000b2','b@test.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
 ('00000000-0000-0000-0000-0000000000c3','c@test.local','authenticated','authenticated','00000000-0000-0000-0000-000000000000');

create or replace function pg_temp.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;

do $$
declare hid uuid; tok text; cid uuid; lid uuid; rid uuid; vid uuid; v2 uuid; sid uuid; sid2 uuid; res jsonb; n int; x text;
  A uuid := '00000000-0000-0000-0000-0000000000a1'; B uuid := '00000000-0000-0000-0000-0000000000b2'; C uuid := '00000000-0000-0000-0000-0000000000c3';
  pp jsonb := '{"schemaVersion":1,"mode":"hot","doseG":18,"brewWaterMl":288,"pours":[{"volumeMl":288}]}';
begin
  -- A01: create household + invite + accept
  perform pg_temp.as_user(A);
  hid := create_household('بيتنا', 'أبو');
  tok := create_invite(72);
  perform pg_temp.as_user(B);
  perform accept_invite(tok, 'أم');
  select count(*) into n from household_members where household_id = hid;
  insert into _r(check_name, ok) values ('A01 two members after invite', n = 2);
  perform pg_temp.as_user(C);
  begin perform accept_invite(tok); insert into _r(check_name, ok) values ('A01 invite reuse rejected', false);
  exception when others then insert into _r(check_name, ok, detail) values ('A01 invite reuse rejected', sqlerrm = 'invite_used', sqlerrm); end;

  -- shared data visible to partner
  perform pg_temp.as_user(A);
  insert into coffees(household_id, name, country) values (hid, 'شلشلي ضحى', 'إثيوبيا') returning id into cid;
  lid := add_lot(cid, current_date, 250);
  rid := create_recipe(jsonb_build_object('title','وصفة اختبار','coffee_id',cid,'params',pp,'source_type','paste_json'));
  perform pg_temp.as_user(B);
  select count(*) into n from coffees where household_id = hid;
  insert into _r(check_name, ok) values ('A01 partner sees shared coffee', n = 1);

  -- A02: outsider C sees nothing and cannot write
  perform pg_temp.as_user(C);
  select count(*) into n from coffees; insert into _r(check_name, ok, detail) values ('A02 outsider reads 0 coffees', n = 0, n::text);
  select count(*) into n from recipes; insert into _r(check_name, ok) values ('A02 outsider reads 0 recipes', n = 0);
  select count(*) into n from households; insert into _r(check_name, ok) values ('A02 outsider reads 0 households', n = 0);
  select count(*) into n from profiles where id in (A, B); insert into _r(check_name, ok) values ('A02 outsider cannot read profiles', n = 0);
  begin insert into coffees(household_id, name) values (hid, 'دخيل'); insert into _r(check_name, ok) values ('A02 outsider insert blocked', false);
  exception when others then insert into _r(check_name, ok, detail) values ('A02 outsider insert blocked', true, sqlerrm); end;
  update coffees set name = 'hacked' where id = cid; get diagnostics n = row_count;
  insert into _r(check_name, ok) values ('A02 outsider update affects 0 rows', n = 0);
  begin perform confirm_brew(gen_random_uuid()); insert into _r(check_name, ok) values ('A02 outsider rpc blocked', false);
  exception when others then insert into _r(check_name, ok) values ('A02 outsider rpc blocked', true); end;
  begin perform adjust_stock(lid, 0, 'x'); insert into _r(check_name, ok) values ('A02 outsider stock rpc blocked', false);
  exception when others then insert into _r(check_name, ok, detail) values ('A02 outsider stock rpc blocked', sqlerrm = 'not_found', sqlerrm); end;

  -- direct stock tampering by a member is blocked by column privileges
  perform pg_temp.as_user(B);
  begin update coffee_lots set remaining_g = 9999 where id = lid; insert into _r(check_name, ok) values ('stock direct update blocked', false);
  exception when others then insert into _r(check_name, ok, detail) values ('stock direct update blocked', true, sqlerrm); end;
  -- B cannot read A's private settings
  select count(*) into n from user_settings where user_id = A; insert into _r(check_name, ok) values ('partner cannot read my settings', n = 0);

  -- A05: A changes dose pref; B unaffected
  perform pg_temp.as_user(A);
  update user_settings set prefs = prefs || '{"doseG":15}' where user_id = A;
  perform pg_temp.as_user(B);
  update user_settings set prefs = prefs || '{"doseG":15}' where user_id = A; get diagnostics n = row_count;
  insert into _r(check_name, ok) values ('A05 partner cannot edit my settings', n = 0);
  select (prefs->>'doseG')::int into n from user_settings where user_id = B;
  insert into _r(check_name, ok) values ('A05 partner prefs unchanged (18)', n = 18);

  -- A14: opening/starting a brew without confirming does not deduct
  select current_version_id into vid from recipes where id = rid;
  insert into brew_sessions(household_id, recipe_id, recipe_version_id, lot_id, dose_g) values (hid, rid, vid, lid, 18) returning id into sid;
  select remaining_g into n from coffee_lots where id = lid;
  insert into _r(check_name, ok) values ('A14 no deduction before confirm', n = 250);
  -- B cannot self-confirm by direct update
  begin update brew_sessions set status = 'brewed' where id = sid; insert into _r(check_name, ok) values ('status only via rpc', false);
  exception when others then insert into _r(check_name, ok) values ('status only via rpc', true); end;

  -- A15: confirm twice (two phones) → one deduction
  res := confirm_brew(sid);
  perform pg_temp.as_user(A);
  res := confirm_brew(sid);
  select remaining_g into n from coffee_lots where id = lid;
  select count(*) into x from stock_movements where brew_session_id = sid and kind = 'brew';
  insert into _r(check_name, ok, detail) values ('A15 double confirm deducts once', n = 232 and x = '1', n || 'g, moves=' || x);

  -- A17: two tastings, independent, no extra deduction
  insert into tastings(household_id, brew_session_id, verdict, stars) values (hid, sid, 'great', 5);
  perform pg_temp.as_user(B);
  insert into tastings(household_id, brew_session_id, verdict, stars) values (hid, sid, 'needs_work', 3);
  update tastings set verdict = 'ok' where brew_session_id = sid and user_id = A; get diagnostics n = row_count;
  insert into _r(check_name, ok) values ('A17 cannot edit partner tasting', n = 0);
  begin insert into tastings(household_id, brew_session_id, verdict) values (hid, sid, 'ok'); insert into _r(check_name, ok) values ('A17 one tasting per user', false);
  exception when unique_violation then insert into _r(check_name, ok) values ('A17 one tasting per user', true); end;
  select count(*) into n from tastings where brew_session_id = sid;
  select remaining_g into x from coffee_lots where id = lid;
  insert into _r(check_name, ok, detail) values ('A17 two separate tastings, stock unchanged', n = 2 and x::numeric = 232, x);

  -- A16 (sequential proxy): insufficient stock never goes negative
  perform adjust_stock(lid, 10, 'تصحيح');
  insert into brew_sessions(household_id, recipe_id, recipe_version_id, lot_id, dose_g) values (hid, rid, vid, lid, 18) returning id into sid2;
  res := confirm_brew(sid2);
  insert into _r(check_name, ok, detail) values ('A16 insufficient asks first', res->>'status' = 'insufficient', res::text);
  res := confirm_brew(sid2, true);
  select remaining_g into x from coffee_lots where id = lid;
  insert into _r(check_name, ok, detail) values ('A16 shortfall clamps at 0', x::numeric = 0, x);

  -- A18: editing a recipe makes a new version, old untouched
  select revision into n from recipes where id = rid;
  v2 := add_recipe_version(rid, pp || '{"doseG":15}', 'الجرعة 18 ← 15', n);
  select count(*) into n from recipe_versions where recipe_id = rid;
  insert into _r(check_name, ok) values ('A18 two versions exist', n = 2);
  select (params->>'doseG') into x from recipe_versions where id = vid;
  insert into _r(check_name, ok) values ('A18 old version unchanged', x = '18');
  begin perform add_recipe_version(rid, pp || '{"doseG":14}', 'stale', 1); insert into _r(check_name, ok) values ('A04 stale revision rejected', false);
  exception when others then insert into _r(check_name, ok, detail) values ('A04 stale revision rejected', sqlerrm = 'conflict', sqlerrm); end;

  -- duplicate link detection (A30)
  perform create_recipe(jsonb_build_object('title','رابط','source_url','https://share-h5.xbloom.com/?id=MTIz','source_url_norm','share-h5.xbloom.com/?id=MTIz','source_type','link'));
  begin perform create_recipe(jsonb_build_object('title','رابط2','source_url_norm','share-h5.xbloom.com/?id=MTIz','source_type','link'));
    insert into _r(check_name, ok) values ('A30 duplicate link detected', false);
  exception when others then insert into _r(check_name, ok, detail) values ('A30 duplicate link detected', sqlerrm like 'duplicate_link:%', sqlerrm); end;

  -- household capped at 2
  perform pg_temp.as_user(A);
  begin perform create_invite(); insert into _r(check_name, ok) values ('household full blocks invite', false);
  exception when others then insert into _r(check_name, ok) values ('household full blocks invite', sqlerrm = 'household_full'); end;
end $$;

reset role;
select n, check_name, ok, detail from _r order by n;
rollback;
