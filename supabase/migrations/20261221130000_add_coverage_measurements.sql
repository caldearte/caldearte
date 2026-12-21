-- One row per measured month (apps/curator/src/coverage-measure), so the
-- Misión page can show whether coverage is going up. Re-measuring a month
-- replaces its row. New table only: touches no existing data. Reversible
-- with a drop table.
create table public.coverage_measurements (
  month text primary key check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  found integer not null check (found >= 0),
  total integer not null check (total >= found), -- shows we took down by hand are not counted
  maybe integer not null default 0,              -- doubtful ones, inside total but not found
  zones jsonb not null,                          -- [{zone, found, total}]
  shows jsonb not null,                          -- [{title, venue, comuna, openingDate, link, status, note}]
  articles_read integer not null,
  cost_usd numeric not null,
  measured_at timestamptz not null default now()
);

alter table public.coverage_measurements enable row level security;
revoke all on public.coverage_measurements from anon, authenticated;
grant all on public.coverage_measurements to service_role;
