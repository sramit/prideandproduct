-- Who may use the dashboard. Add a person: insert into allowed_emails values ('name@gmail.com');
create table public.allowed_emails (email text primary key check (email = lower(email)));

create table public.members (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null,
  share boolean not null default false  -- visible to other invited people
);
create table public.google_tokens (
  user_id uuid primary key references auth.users on delete cascade,
  refresh_token text not null
);
create table public.snapshots (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null,
  synced_at timestamptz not null default now()
);

alter table public.allowed_emails enable row level security;
alter table public.members enable row level security;
alter table public.google_tokens enable row level security;
alter table public.snapshots enable row level security;

-- Browsers get nothing unless granted here. allowed_emails and google_tokens are server only.
revoke all on public.allowed_emails, public.members, public.google_tokens, public.snapshots from anon, authenticated;
grant select on public.members, public.snapshots to authenticated;
grant update (share) on public.members to authenticated;
grant all on public.allowed_emails, public.members, public.google_tokens, public.snapshots to service_role;

create function public.is_invited() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.allowed_emails where email = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function public.is_invited() from public, anon;
grant execute on function public.is_invited() to authenticated;

create policy "own or shared" on public.members for select to authenticated
  using (user_id = auth.uid() or (share and public.is_invited()));
create policy "change own sharing" on public.members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own or shared" on public.snapshots for select to authenticated
  using (user_id = auth.uid() or (public.is_invited() and exists (
    select 1 from public.members m where m.user_id = snapshots.user_id and m.share)));

insert into public.allowed_emails values ('srivastavaamit.bhu@gmail.com');
