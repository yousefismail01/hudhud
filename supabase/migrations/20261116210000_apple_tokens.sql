-- Sign in with Apple: the refresh token Apple gives for a person, kept so that
-- deleting the account can also take back what they authorised with Apple
-- (App Store Review Guideline 5.1.1(v)).
--
-- Run once, as a whole, in the Supabase SQL editor, after every earlier file.
-- Safe to run again.
--
-- The rules:
--   * One row per person, written only by the `apple-token` Edge Function
--     (supabase/functions/apple-token), which exchanges the one-time
--     authorisation code right after an Apple sign-in and saves the refresh
--     token Apple answers with.
--   * No one signed in or signed out can read or write it: row level security
--     is on, there is no policy, and the API roles hold no privilege on the
--     table. Only the service role (the function) does. No function in
--     `public` touches it.
--   * `client_id` is the App ID the token was issued to: Apple revokes a token
--     only for the client it belongs to.
--   * The row goes with the account (cascade), and the function deletes it
--     once Apple has revoked the token.

create table if not exists public.apple_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  refresh_token text not null check (char_length(refresh_token) between 1 and 4096),
  client_id text not null check (char_length(client_id) between 1 and 200),
  updated_at timestamptz not null default now()
);

comment on table public.apple_tokens is 'Sign in with Apple refresh tokens, for revoking on account deletion. Service role only.';

alter table public.apple_tokens enable row level security;
revoke all on table public.apple_tokens from anon, authenticated, public;
grant select, insert, update, delete on table public.apple_tokens to service_role;
