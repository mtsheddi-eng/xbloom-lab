-- letters and digits only: a link ending in «-» or «_» can be cut by chat apps
do $$ declare s text; begin
  s := pg_get_functiondef('create_invite(integer,uuid)'::regprocedure);
  s := replace(s, 'translate(encode(gen_random_bytes(24), ''base64''), ''+/='', ''-_'')', 'encode(gen_random_bytes(20), ''hex'')');
  if s not like '%gen_random_bytes(20), ''hex''%' then raise exception 'not patched'; end if;
  execute s;
end $$;
