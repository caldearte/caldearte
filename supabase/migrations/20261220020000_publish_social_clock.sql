-- Supabase as the clock for the Instagram carousel (2026-12-19).
--
-- GitHub's own `schedule` started publish-social.yml up to 22 h late: 3 of
-- 11 carousels went out on time between 2026-11-24 and 2026-12-17, and one
-- never did. pg_cron fires on time, so from here it asks GitHub to start
-- the workflow (workflow_dispatch) at 19:30 Santiago on Sunday, Tuesday and
-- Thursday. GitHub still does the publishing, and its own schedule stays as
-- the fallback: run.ts posts each evening's carousels only once.
--
-- Needs a Vault secret named `github_actions_token`: a fine-grained GitHub
-- token limited to this repository with "Actions: read and write". It's
-- created by hand and is NOT in this file. To renew it, edit that same
-- secret (Dashboard > Integrations > Vault) — updated_at drives the expiry
-- warning in the daily digest.
--
-- Only adds objects: no table or row is read, changed or deleted.
-- Stop the clock at any time with:
--   select cron.unschedule('publish-social-clock');
-- Full rollback at the bottom of this file.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Not exposed through PostgREST, so nobody can call it with the anon key.
create schema if not exists private;
revoke all on schema private from public;

-- pg_cron runs in UTC and Santiago moves between UTC-3 and UTC-4, so the job
-- fires at both 22:30 and 23:30 UTC and this lets exactly one through.
create or replace function private.is_carousel_time(at_time timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select extract(dow from at_time at time zone 'America/Santiago') in (0, 2, 4)
     and extract(hour from at_time at time zone 'America/Santiago') = 19;
$$;

-- Returns pg_net's request id, or null when it isn't time. pg_net sends the
-- request after commit; GitHub's answer stays in net._http_response ~6 h.
create or replace function private.dispatch_publish_social(at_time timestamptz default now())
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  token text;
begin
  if not private.is_carousel_time(at_time) then
    return null;
  end if;

  select decrypted_secret into token
  from vault.decrypted_secrets
  where name = 'github_actions_token';

  -- Raised, not skipped: it shows up as a failed run in cron.job_run_details.
  if token is null then
    raise exception 'Vault secret github_actions_token is missing';
  end if;

  return net.http_post(
    url := 'https://api.github.com/repos/caldearte/caldearte/actions/workflows/publish-social.yml/dispatches',
    -- The workflow's dry_run input defaults to true; the clock publishes.
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('dry_run', 'false')),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || token,
      'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'caldearte-clock'
    ),
    timeout_milliseconds := 15000
  );
end;
$$;

revoke execute on function private.is_carousel_time(timestamptz) from public;
revoke execute on function private.dispatch_publish_social(timestamptz) from public;

-- For the daily digest's expiry warning: when the token was last saved,
-- never the token. Service role only.
create or replace function public.github_clock_token_updated_at()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select updated_at from vault.secrets where name = 'github_actions_token';
$$;

revoke execute on function public.github_clock_token_updated_at() from public, anon, authenticated;
grant execute on function public.github_clock_token_updated_at() to service_role;

select cron.schedule(
  'publish-social-clock',
  '30 22,23 * * 0,2,4',
  $$select private.dispatch_publish_social()$$
);

-- Rollback (run by hand only if this has to be undone):
-- select cron.unschedule('publish-social-clock');
-- drop function public.github_clock_token_updated_at();
-- drop function private.dispatch_publish_social(timestamptz);
-- drop function private.is_carousel_time(timestamptz);
