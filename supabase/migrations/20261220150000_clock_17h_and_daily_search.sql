-- Carousels at 17:00, and the daily Instagram search on the same clock
-- (2026-12-19). Follows 20261220020000, same Vault token.
--
--   publish-social-clock   Sun, Tue, Thu 19:30 -> 17:00 Santiago, before
--                          people leave work, so tonight's openings can be
--                          announced too.
--   instagram-search-clock new: Mon-Sat 11:00 Santiago, so the search is
--                          done before the carousel. On GitHub's schedule it
--                          finished after 17:00 in 12 of its last 24 runs.
--
-- The two carousel-only functions become one that takes the workflow, days
-- and hour. No table or row is read, changed or deleted.
-- Stop either one with: select cron.unschedule('<job name>');
-- Full rollback at the bottom of this file.

-- `days`: Santiago weekdays, 0 = Sunday. pg_cron runs in UTC and Santiago is
-- UTC-3 or UTC-4, so each job fires at both possible UTC hours and this lets
-- through only the one that reads `at_hour` in Santiago. Returns pg_net's
-- request id, or null when it isn't time.
create function private.dispatch_workflow_at(
  workflow text,
  days int[],
  at_hour int,
  inputs jsonb default '{}'::jsonb,
  at_time timestamptz default now()
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  santiago timestamp := at_time at time zone 'America/Santiago';
  token text;
begin
  if extract(hour from santiago) <> at_hour or extract(dow from santiago)::int <> all (days) then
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
    url := 'https://api.github.com/repos/caldearte/caldearte/actions/workflows/' || workflow || '/dispatches',
    body := jsonb_build_object('ref', 'main', 'inputs', inputs),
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

revoke execute on function private.dispatch_workflow_at(text, int[], int, jsonb, timestamptz) from public;

-- Same job name: this replaces the 19:30 schedule, it doesn't add a second.
-- publish-social.yml's dry_run input defaults to true; the clock publishes.
select cron.schedule(
  'publish-social-clock',
  '0 20,21 * * 0,2,4',
  $$select private.dispatch_workflow_at('publish-social.yml', '{0,2,4}', 17, '{"dry_run": "false"}')$$
);

select cron.schedule(
  'instagram-search-clock',
  '0 14,15 * * 1-6',
  $$select private.dispatch_workflow_at('instagram-bright-sources.yml', '{1,2,3,4,5,6}', 11)$$
);

drop function private.dispatch_publish_social(timestamptz);
drop function private.is_carousel_time(timestamptz);

-- Rollback (run by hand only if this has to be undone):
-- select cron.unschedule('instagram-search-clock');
-- then re-run the two `create function private.*` blocks, their `revoke`s and
-- the `cron.schedule` of 20261220020000_publish_social_clock.sql, and:
-- drop function private.dispatch_workflow_at(text, int[], int, jsonb, timestamptz);
