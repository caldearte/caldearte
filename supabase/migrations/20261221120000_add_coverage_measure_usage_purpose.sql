-- New api_usage_log purpose for the monthly coverage measurement
-- (apps/curator/src/coverage-measure), so its Haiku cost shows on its own
-- instead of inside event_discovery. Only widens the allowed list: no
-- existing row changes. Reversible by re-adding the previous check.
alter table public.api_usage_log
  drop constraint api_usage_log_purpose_check,
  add constraint api_usage_log_purpose_check
  check (purpose in ('event_discovery', 'newsletter_intro', 'coverage_measure'));
