-- two cups made within half an hour by the same person: one reminder for both, when the second is due
alter table push_due add column with_brew_id uuid references brew_sessions(id) on delete set null;
create or replace function push_schedule() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare who uuid := coalesce(new.created_by, auth.uid()); mate uuid;
begin
  select q.brew_session_id into mate from push_due q join brew_sessions b on b.id = q.brew_session_id
    where q.user_id = who and q.sent_at is null and q.with_brew_id is null and b.id <> new.id and b.created_by = who and b.household_id = new.household_id
      and b.status <> 'cancelled' and b.created_at > now() - interval '30 minutes'
    order by b.created_at desc limit 1 for update of q skip locked;
  insert into push_due(brew_session_id, user_id, send_at, with_brew_id) values (new.id, who, now() + remind_after(new.equipment_snapshot), mate) on conflict do nothing;
  if mate is not null then update push_due set sent_at = now() where brew_session_id = mate and user_id = who; end if;
  return new;
end $$;
