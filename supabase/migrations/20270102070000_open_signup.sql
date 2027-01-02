-- Anyone with a Google account may sign in and see their own data.
-- Seeing other people's shared dashboards stays limited to family.
-- Make someone family:
--   insert into allowed_emails values ('name@gmail.com', true) on conflict (email) do update set family = true;
alter table public.allowed_emails add column family boolean not null default false;
update public.allowed_emails set family = true; -- everyone added by hand so far

create function public.allow_google_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null and new.raw_app_meta_data -> 'providers' ? 'google' then
    insert into public.allowed_emails (email) values (lower(new.email)) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.allow_google_user() from public, anon, authenticated;
create trigger allow_google_user after insert or update of raw_app_meta_data on auth.users
  for each row execute function public.allow_google_user();

insert into public.allowed_emails (email)
  select lower(email) from auth.users where email is not null and raw_app_meta_data -> 'providers' ? 'google'
  on conflict do nothing;

-- Email and password sign-ups never count as family, whatever address they claim.
create or replace function public.is_invited() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_emails where family and email = lower(auth.jwt() ->> 'email'))
     and coalesce(auth.jwt() -> 'app_metadata' -> 'providers' ? 'google', false)
$$;
