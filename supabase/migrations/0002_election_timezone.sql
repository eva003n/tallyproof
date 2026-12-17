-- Organizers pick the election's time zone. The app formats every time in that
-- zone, so only accept real IANA names (e.g. 'Asia/Karachi', 'America/New_York',
-- 'UTC'): not POSIX strings like 'UTC+5' or the posix/ and right/ copies.

create or replace function public.elections_check_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.timezone is null
     or new.timezone !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$'
     or new.timezone ~ '^(posix|right)/'
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone: %', new.timezone
      using errcode = '22023', hint = 'Use an IANA time zone name such as Asia/Karachi or UTC.';
  end if;
  return new;
end;
$$;

drop trigger if exists elections_check_timezone on public.elections;
create trigger elections_check_timezone
  before insert or update of timezone on public.elections
  for each row execute function public.elections_check_timezone();
