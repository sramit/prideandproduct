# Health dashboard sign-in

The page at `/health/` shows the sample until `health/config.js` is filled in. With it, anyone can sign in with Google and see their own data, stored in Supabase.

## Setup, once

1. Supabase: create a project. Apply `migrations/`, deploy `functions/health` (`config.toml` turns off the gateway JWT check; the function checks the user itself).
2. Google Cloud: enable the Google Health API. Make an OAuth client of type Web with redirect URI `https://<project>.supabase.co/auth/v1/callback`. Add the three `googlehealth` read-only scopes, and set publishing status to In production (in Testing, sign-ins expire after 7 days).
3. Supabase: enter the client ID and secret under Authentication > Providers > Google, and again as the function secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set Authentication > URL configuration > Site URL to `https://prideandproduct.com/health/`.
4. Put the project URL and publishable key in `health/config.js`.

Never commit the client secret or the service role key.

## Add someone to the family list

Anyone can sign in and see their own data. Only family can share dashboards and see shared ones:

    insert into allowed_emails values ('name@gmail.com', true) on conflict (email) do update set family = true;

Google allows at most 100 users while the app is unverified.

## Tests

    python3 supabase/test/parity.py   # JavaScript port matches health-sync/*.py
    sh supabase/test/rls.sh           # database rules, on a local Postgres 16 (not as root)
