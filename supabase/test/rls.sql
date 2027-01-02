create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_app_meta_data jsonb);
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('test.jwt', true)::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
\i ../migrations/20270102000000_health.sql
\i ../migrations/20270102070000_open_signup.sql

insert into auth.users select ('00000000-0000-0000-0000-00000000000' || n)::uuid, n || '@x.com', '{"providers":["google"]}' from unnest(array['a','b','c']) n;
update allowed_emails set family = true where email in ('a@x.com', 'b@x.com');
insert into members (user_id, name, share) select id, right(id::text, 1), false from auth.users;
insert into snapshots (user_id, data) select id, '{}' from auth.users;
insert into google_tokens select id, 't' from auth.users;

create function check_(ok boolean, what text) returns void language plpgsql as $$ begin if not ok then raise 'FAILED: %', what; end if; end $$;
create function denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when insufficient_privilege then return true; end $$;

set role authenticated;
set test.jwt = '{"sub":"00000000-0000-0000-0000-00000000000a","email":"a@x.com","app_metadata":{"providers":["google"]}}';
select check_((select count(*) from snapshots) = 1, 'sees only own data before sharing');
select check_(denied('select * from google_tokens'), 'tokens are hidden');
select check_(denied('select * from allowed_emails'), 'invite list is hidden');
select check_(denied($q$insert into snapshots (user_id, data) values (auth.uid(), '{}')$q$), 'browser cannot write data');
select check_(denied($q$update members set name = 'z'$q$), 'only share can be changed');
update members set share = true;

set test.jwt = '{"sub":"00000000-0000-0000-0000-00000000000b","email":"b@x.com","app_metadata":{"providers":["google"]}}';
select check_((select count(*) from snapshots) = 2, 'invited person sees shared data');
select check_((select share from members where name = 'b') = false, 'updating share only touched own row');

set test.jwt = '{"sub":"00000000-0000-0000-0000-00000000000c","email":"c@x.com","app_metadata":{"providers":["google"]}}';
select check_((select count(*) from snapshots) = 1, 'stranger sees nothing of others');
select check_((select count(*) from members) = 1, 'stranger sees no names');

set test.jwt = '{"sub":"00000000-0000-0000-0000-00000000000c","email":"b@x.com","app_metadata":{"providers":["email"]}}';
select check_((select count(*) from snapshots) = 1, 'password sign-up with a family address sees nothing of others');

reset role;
select check_((select count(*) from allowed_emails where email = 'c@x.com' and not family) = 1, 'new Google user may use the app but is not family');
insert into auth.users values ('00000000-0000-0000-0000-00000000000d', 'd@x.com', '{"providers":["email"]}');
select check_(not exists (select 1 from allowed_emails where email = 'd@x.com'), 'password sign-up is not let in');

set role anon;
select check_(denied('select * from snapshots'), 'signed-out visitors get nothing');
\echo rules ok
