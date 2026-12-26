# Caldearte — Architecture

## Stack

- **Monorepo:** lightweight pnpm workspace (`apps/web`, `apps/curator`,
  `packages/shared-types`, `packages/curation-policy`).
- **Frontend:** Next.js on Vercel Hobby (free; non-commercial use only — see
  "Free-tier posture" below).
- **Backend/data:** Supabase (Postgres + PostGIS + Storage + Edge Functions),
  free tier while volume stays low.
- **Automation:** GitHub Actions (public repo, standard runners are free and
  unlimited) for the curator's cron jobs.
- **AI:** Claude Haiku 4.5 via the Anthropic API for all curation — text
  axes, image selection, and the Axis 5 vision check — across both Event
  Discovery and the Event Crawler. Originally Sonnet was used for Event
  Discovery on the assumption bigger-model judgment was needed there; real
  side-by-side testing showed Haiku reaching identical classification
  decisions at roughly a quarter of the cost — see
  [region-discovery.md](region-discovery.md).
- **Search:** two sources feed Event Discovery today, both cheap and
  actually productive — **bright sources** (known-rich venue/gallery sites,
  fetched directly) and **Instagram via Apify** (`apify-client`, actor
  `apify/instagram-post-scraper`). The general per-comuna **Tavily**
  search (a separate, LLM-oriented search API, chosen over Anthropic's own
  `web_search` tool for its social-media coverage) is still in the
  codebase but its cron has been **paused since 2026-08-23** — months of
  runs produced zero real events (approved or rejected) at a measured
  ~$16.48 in Haiku spend plus Tavily credits, while bright-source and
  Instagram cost cents per run and work. See
  [region-discovery.md](region-discovery.md) for the full comparison, the
  pause rationale, and cost data.
- **Email:** Resend (free tier, 3,000/month) for approval and inbound-mail
  flows (Phase 1b).
- **Geocoding:** no external service — `nearestCityIdByCoords`
  (`apps/web/src/lib/cities.ts`) matches a lat/lng (from Vercel's IP
  headers or the browser's own Geolocation API) against each comuna's
  already-seeded centroid coordinates
  (`20260730005132_backfill_region_coordinates.sql`) via plain haversine
  distance, capped at 50km before falling back to the coarser name-only
  match. Nominatim was evaluated early on but never actually wired in —
  no per-venue geocoding is needed since location stays freeform text,
  and the one remaining coordinate need (visitor-side "which comuna am I
  near") is fully covered by matching against Chile's own fixed,
  already-known 346 comuna centroids.

## Free-tier posture: upgrade reactively, not preemptively

Standing policy for all third-party services (Supabase, Vercel, Resend): stay
on the free tier by default, and upgrade only once an actual limit is hit in
production — not ahead of time based on projected growth.

If a real limit is hit: Vercel Pro is $20/month per seat and, at this
project's expected volume, its included usage credit alone covers roughly
50–80x the Hobby image-transformation cap before any additional overage — so
crossing into Pro, if it ever happens, is a small and predictable cost, not
an open-ended one.

The same "build visibility, don't pay ahead of need" philosophy governs
Anthropic API spend specifically — see
[region-discovery.md](region-discovery.md#cost-governance) for the
self-tracked $10/month ceiling.

## Admin mode

**Shipped 2026-08-05/06.** A single-admin (not multi-user) tooling layer,
built as the first real consumer of the Auth.js decision in
[roadmap.md](roadmap.md#phase-2--community)'s Phase 2.1 — but scoped
narrowly to admin-only actions, NOT the general visitor accounts
("quiero ir"/"ya la vi") that phase still describes as unbuilt. When 2.1
eventually ships real user accounts, only the session/JWT plumbing below
gets reused; there is no `users` table yet and none of this exposes
sign-in to regular visitors.

- **Auth.js v5** (`next-auth@5`), Google OAuth provider only, JWT session
  strategy, no database adapter, no `users` table
  (`apps/web/src/lib/auth.ts`). A `jwt`/`session` callback compares the
  signed-in email against `ADMIN_EMAIL` (server-side only) and attaches
  the result as an `isAdmin` claim on the session
  (`apps/web/src/next-auth.d.ts` module augmentation) — the raw email
  comparison itself never reaches the client, only the boolean.
  `isAdminSession(session)` is the one place that check lives, reused by
  every admin API route.
- **`/login`** (`apps/web/src/app/login/page.tsx`) is the ONLY sign-in
  surface on the whole site — never linked from the header, footer, or
  menu drawer, and disallowed in `robots.ts`. Reaching it means typing
  the URL directly. Framed to visitors as "estamos construyendo las
  cuentas de usuario" (the real, forward-looking Phase 2.1 framing) since
  anyone can technically sign in with their own Google account — signing
  in without being the admin just grants no extra capability, per the
  `isAdmin` gate above.
- **`useIsAdmin()`** (`apps/web/src/lib/useIsAdmin.ts`) — client hook
  gating which admin UI renders at all. Purely a UX convenience; the real
  enforcement is server-side (below), so this hook being wrong/bypassed
  client-side grants no actual access.
- **Admin action pattern** — every privileged write goes through the same
  three-step chain, first established for "Quitar" (soft-remove) and
  reused as-is for "Marcar como sensible" (toggle):
  1. Browser → a Next.js API route under `apps/web/src/app/api/admin/*`
     that calls `auth()` + `isAdminSession()` and 401s/403s before doing
     anything else.
  2. That route forwards the request to a Supabase Edge Function
     (`supabase/functions/admin-*`), authenticated by a shared
     `x-admin-secret` header matching `ADMIN_ACTIONS_SECRET` — the same
     "our own server, not the public internet" trust boundary every Edge
     Function in this repo already relies on (see `newsletter-confirm`/
     `newsletter-unsubscribe`). Deployed with `--no-verify-jwt`, since
     none of these functions receive a Supabase JWT from their caller.
  3. The Edge Function holds `SUPABASE_SERVICE_ROLE_KEY` and does the
     actual privileged write. `apps/web`'s own `lib/supabase-client.ts`
     never holds the service-role key (`assertAnonRole` guard) — this
     three-step indirection is what keeps that invariant intact while
     still letting an admin action reach past RLS.
  Both shipped actions soft-modify a row rather than hard-deleting or
  overwriting pipeline-owned columns — see data-model.md's `removed_at`/
  `removed_reason`/`admin_sensitive_marked_at` entries for why each stays
  a separate column from the AI-owned ones (`curation_status`,
  `sensitivity_tags`).

## Admin analytics dashboard

**Built 2026-08-15 through 2026-08-17**, on top of the same
`isAdminSession`/`ADMIN_EMAIL` gate as Admin mode above, but a distinct
read-only reporting layer, not another privileged-write action — no
`api/admin/*` route needed (see `AdminPageShell`/`requireAdminSession`
below), and no `x-admin-secret` reaches the browser (fetched server-side
only).

**Data flow**: one Supabase Edge Function, `admin-analytics`
(`supabase/functions/admin-analytics/index.ts`), ships lightweight
ROW-LEVEL data (events, `rejected_candidates`, cost logs, etc. —
un-aggregated) in one response, authenticated by the same shared
`x-admin-secret` pattern the privileged-write actions use. Every
`/admin/*` page's own React Server Component calls
`requireAdminSession()` + `fetchAdminAnalytics()`
(`apps/web/src/lib/adminAnalytics.ts`) once, then hands the whole
payload to a client component. All bucketing (week/month/year/total) and
filtering happens **client-side**
(`apps/web/src/lib/adminAnalyticsBucketing.ts`'s `bucketLabel`/
`sumFlowByPeriod`/`countActiveByPeriod`/`sumAmountByPeriod`/
`isEventInPeriod`) — no re-fetch when a visitor toggles granularity, and
the Edge Function never needs a separate query per time window.

**Update 2026-10-25: `/admin` is now Misión** (Daniel). The old
current-period summary described below is gone. The page shows KPI tiles
against the June 2027 goals: Instagram followers, confirmed subscribers,
events in the last 30 days, % outside the RM, venue submissions and
intent clicks. Below them come the venue-kind share (`venues.kind`) and
one coverage-by-región table, which replaces the 2 donuts. It has fixed
windows and no period toggle, and it renders on the server
(`MisionDashboard`, logic in `lib/misionKpis.ts`). "Señales fuera de
alcance" moved to `/admin/fuentes`. `admin-analytics` now also ships
`events[].venueId/venueKind` and `webEvents`, and pages every all-time
query past PostgREST's 1000-row cap (`fetchAll`). Before that,
`rejected_candidates` (5,000+ rows) had been silently truncated, so the
source approval rates were wrong. This is step 1 of the admin redesign.

**`/admin/espacios`** (step 2, same day) is the venue catalog with an
editable `venues.kind`. Filter chips by kind come with counts, plus
región, search and "solo con eventos publicados"; `?tipo=sin_clasificar`
is the target of the Misión page's link. Each row saves on change
through `/api/admin/set-venue-kind` → the `admin-set-venue-kind` Edge
Function, same trust boundary as admin-toggle-sensitive and also
deployed with `--no-verify-jwt`. It does no cache revalidation, because
the kind is private. `admin-analytics` ships the catalog as `venues[]`
with live-event counts. Filter logic is in `lib/espaciosFilter.ts`.

**`/admin/maquina`** (step 3, same day) replaces `/admin/fuentes`,
`/admin/costos`, `/admin/modelo-sombra` and `/admin/eventos`, which
were deleted along with the period toggle, `adminAnalyticsBucketing.ts`
and recharts. It holds:
- spend: Anthropic this month vs `system_config.monthly_budget_usd`,
  which `admin-analytics` now ships as `monthlyBudgetUsd`, and Apify for
  the current billing cycle vs the plan's credit;
- sources that are read but have never produced a single candidate;
- runs from the last 7 days, with failed inserts or empty runs flagged;
- the safety net, as comparisons and vetoes per pipeline over 30 days;
- approval and cost per source;
- out-of-scope signals, as one line.

`/admin/instagram` now shows only the last 30 days and the post table.
The engagement chart and the per-type comparison were dropped: every
post has been an "agenda" carousel since 2026-08-31. Logic is in
`lib/maquina.ts`. With this, the admin is 4 pages: Misión, Espacios,
Máquina, Instagram. The "Four pages, split 2026-08-17" description
below is history.

**Four pages, split 2026-08-17** (originally one long `/admin` page):
- **`/admin`** — a quick CURRENT-period-only summary, not a historical
  view (`GranularityToggle`'s `hideTotal` prop hides "Total" here
  specifically — "período actual" has no meaningful all-time reading).
  **Above everything else, and visually set apart (magenta frame):
  "Señales de uso"** (`AudienceSignals`, 2026-09-14, Daniel's request) —
  the three numbers that say whether anyone actually *uses* Caldearte, as
  opposed to whether the machine works: Instagram followers (latest
  `instagram_account_snapshots`), confirmed-and-active newsletter
  subscribers (`newsletter_subscribers`, double opt-in — an unconfirmed
  signup isn't a reader), and exhibitions venues submitted themselves
  (`events` with `source='submitted'`, removed ones included — the signal
  is that a venue reached out). Each tile: value now, net change over a
  fixed 30-day window (deliberately NOT tied to the period toggle below,
  so the number means the same thing every visit; a series younger than
  30 days shows "+N desde el <fecha>" instead), and a 90-day cumulative
  sparkline (inline SVG, no recharts) so a flat line is visibly flat.
  Pure logic in `lib/audienceSignals.ts` (tested); the Edge Function
  ships the two new row-level arrays as optional fields so a web deploy
  landing before the function redeploy renders empty rather than
  crashing. These are the gate for every "next phase" decision (leaving
  the free tiers, the community layer, a second country, any talk of
  revenue) — as of 2026-09-14: 85 / 2 / 0. The contact form is NOT a
  fourth signal because `api/contact` deliberately stores nothing (a
  Resend relay only); counting it would need its own table.
  Then, in order: **Costos** (one executive line — effective cost this period,
  Apify's free tier called out separately, see Cost governance above),
  **Chile — eventos** (stacked bar: inauguraciones vs. exposiciones
  activas, plus the period's real DISTINCT event total —
  `isEventInPeriod` dedupes an event that's both at once, rather than
  summing the two bars), **Chile — regiones** (2 donut charts — Santiago
  vs. resto, and the full 16-región breakdown — first `PieChart` usage in
  the repo), **Fuentes** (same stacked-bar component as Chile — eventos,
  reused generically — grouped by fuente instead of by
  inauguración/exposición), **Señales fuera de alcance**
  (`OutOfScopeTrends`, full historical view, not period-scoped).
- **`/admin/eventos`** — the historical event detail that used to live on
  `/admin` itself: one `EventosPeriodBlock` for "Chile — total" plus one
  per región (all 16, always, north→south order — a región with zero
  events stays visible rather than disappearing, same posture as the
  public site's CityPicker). Each block is a chart+table pair
  (`EventosChart`/`EventosDetailTable`) with a hover-sync interaction
  that combines two patterns that used to be separate: the "you are here"
  reference line defaults to the CURRENT period (not hover-only), moves
  to whatever row is hovered in the table, and reverts to the current
  period on mouseleave — the table's detail rows also auto-scroll into
  view on mount/granularity change, so the current period is visible
  without manual scrolling.
- **`/admin/fuentes`** — per-fuente detail: `FuentesPorPipelineChart` +
  `SourceComparisonTable` (chart left, table right), `BrightSourcesTable`/
  `InstagramSourcesTable` (per-source yield + a `possiblyDead` heuristic;
  since 2026-09-14 the "Calidad" % excludes rejections that were
  duplicate re-listings — a rolling agenda like artes.uchile.cl lists the
  same exhibition once per day and Haiku rejects the repeats, which read
  as 42% for a source whose real content approval was ~67%; detected by
  a regex over the rejection text in the Edge Function, labeled as a
  heuristic in the column's tooltip and shown apart as "N dup."),
  and `CoberturaTable` (see "Cobertura por corrida" below). The
  pending-curation-conflicts count that used to sit here was removed
  2026-09-07 along with the escalation flow itself.
- **`/admin/costos`** — Anthropic + Apify cost history, `TotalCostChart`/
  `CostHistoryChart`/`CostTable`, same hover-sync `ReferenceLine` pattern
  as `/admin/eventos` (hover-only here, no current-period default — see
  Cost governance above for the Apify free-tier split this table/chart
  both apply). The page's Apify hard-limit status line windows on Apify's
  **billing anniversary (the 13th)**, not the calendar month — summing
  from the 1st was a real bug that printed a false "$4.99 disponibles"
  for a week while Apify was blocking every run (fixed 2026-09-06, see
  region-discovery.md's "Apify's billing cycle is an anniversary").

**Pipeline grouping, not raw pipeline values** (`pipelineGrouping.ts`,
2026-08-17): `bright_source` and `headless` (MAVI — a single website
source scraped via headless browser, not a genuinely distinct discovery
mechanism from the other web sources) both display as **"Web"**
everywhere in this dashboard — `groupPipelineLabel`/
`mergePipelineComparison` are the one shared place this merge happens,
reused by every chart/table that groups by fuente, so `/admin`'s summary
and `/admin/fuentes`' detail can never drift into showing MAVI two
different ways (a real inconsistency found and fixed the same day it was
introduced). `comuna_search` (Tavily-based comuna search, disabled since
the bright-sources pivot — see Event Discovery above) keeps its own row
wherever pipelines are compared, but its label is suffixed
**"— inactiva"** (`pipelineLabels.ts`) so a permanent 0/0 row reads as
"off on purpose," not broken.

**Cobertura por corrida** (`discovery_run_summaries` table, migration
`20260817120000_add_discovery_run_summaries.sql`) — every curator
entrypoint (`event_discovery`/`headless`/`instagram`/`google_alerts`)
already computed a rich per-run summary object every run
(`apps/curator/src/lib/notify.ts`'s `RunSummary` and its 3 siblings,
including the real per-candidate `outcome` —
`inserted`/`replaced`/`duplicate_skipped`/`axis_blocked`/`expired`/
`insert_failed`, distinct from Haiku's own approved/rejected verdict) —
it just fed a summary email whose Resend half was never actually
configured in production (`RESEND_API_KEY` reads as unset in every real
run's own logs), so the object was built and discarded every time.
`recordRunSummary` (`apps/curator/src/lib/run-summary-store.ts`)
persists a compact, typed projection of that same object regardless of
whether the email sends — full original object kept in a `raw_summary`
jsonb column for anything not promoted to its own column yet, same
"ship raw, aggregate client-side" posture the rest of this dashboard
uses. Surfaced in `/admin/fuentes` as `CoberturaTable`, last 90 days,
most recent first — the first place this data has ever been visible
outside ephemeral GitHub Actions logs.

**Cross-source axis safety net** (2026-09-07) — replaced the
"pending curation-conflict count" that used to be described here, along
with the whole escalation flow behind it: the
`curation-escalation-decide` Edge Function, `sendEscalationEmail` and the
accept/reject tokens are all deleted, and the `curation_escalations`
table is left orphaned in the schema (kept for its 15 rows of history,
read and written by nothing). The conflict DETECTION machinery survives
unchanged — `findConflictingApprovedEvent`/
`findConflictingRejectedCandidate` in `apps/curator/src/event-discovery/
run.ts` — but what happens on a hit is now deterministic instead of
emailing a human: if either side rejected on one of the five axes, the
event stays out (an approved candidate is blocked; an already-published
event is soft-removed via the same `removed_at`/`removed_reason` columns
the admin "Quitar" button writes). Everything else flows through the
ordinary dedup path.

The rationale, with the full breakdown of the 15 conflicts the old flow
produced, is in
[curation-policy.md](curation-policy.md#cross-source-axis-safety-net--replaced-the-escalation-flow-2026-09-07)
— that's the editorial half of the decision, so it lives with the policy.
Short version: 15 fired in 5 weeks, 0 were ever resolved, and 14 of them
weren't editorial disagreements at all but metadata-completeness
artifacts where a code filter had forced one side to `rejected`.

## User location detection: región, not comuna

**Chosen approach: Vercel's native IP geolocation as a silent default (SSR) +
a manual región selector as a cookie-persisted override. The Browser
Geolocation API is an optional enhancement, not the default.**

**Selection unit changed from comuna to región, 2026-08-12** (real
feedback: picking "Santiago" as a comuna hid real events in Vitacura,
Providencia, etc. — comunas within Región Metropolitana that are
realistically visitable the same day; separating them by comuna felt
arbitrary). The site's own location-selection cookie is now a **región**
slug (16 real Chilean admin regions), not one of the 346 comunas — a
comuna's own name is still shown next to its venue on every card
(`useEventCardActions.ts`'s `venueLine`, via `deriveComuna`/
`displayNameForCity`), it's just no longer the thing being filtered/
selected. This is the same architecture the newsletter already used
(región-scoped subscriptions, comuna kept only as a display detail on
each digest item) — the site's own navigation just hadn't caught up to it
until now.

Key finding (unchanged): Vercel injects IP-geolocation headers
(`x-vercel-ip-city`, country, region, approximate lat/lng) on every
request to Vercel Functions/Edge Middleware, for free, with no external
service call, available in SSR. This makes contracting a third-party
IP-geolocation service unnecessary: the ones evaluated (ipapi.co,
ipinfo.io) are either not production-viable on their free tier, or their
free tier only gives country-level precision, not city.

Actual implementation:

1. `resolveCityPickerContext` (`apps/web/src/lib/cityPickerContext.ts`,
   extracted 2026-08-06 once both the home page and the event detail page
   needed the exact same location-resolution + picker-sidebar-data logic
   — a server-only function, reads `cookies()`/`headers()` directly, no
   edge middleware) is the single place a visitor's active región gets
   resolved, for every page that needs it. It still resolves a comuna
   internally too (`cityId`) — geolocation and comuna-level dedup/display
   logic both still work at comuna granularity — but that comuna is only
   ever used to DERIVE the visitor's admin región, never exposed as a
   separate selection.
2. If a `caldearte_region` cookie is set, it wins — validated against the
   real 16-región list (`allAdminRegions(regions)`, deduped from all 346
   seeded comunas' own `admin_region_name`). The old comuna-level
   `caldearte_city` cookie is no longer written or read anywhere;
   `CITY_COOKIE` stays defined in `lib/cookies.ts` only so a stray old
   cookie value from before this change doesn't collide with anything —
   a returning visitor just resolves through step 3 below once, same as
   any fresh visitor.
3. With no `caldearte_region` cookie, the visitor's región is derived from
   `resolveDefaultCityId` (`apps/web/src/lib/cities.ts`, unchanged) — the
   IP-geolocated comuna's own admin región wins; with no geo signal at
   all, falls back to Región Metropolitana de Santiago.
4. **The manual location selector** (`CityPickerPanel.tsx`) — collapsed
   2026-08-12 from a 3-step wizard (Zona → Región → Comuna, shipped
   2026-08-03) down to a **single step**: a flat, scrollable list of all
   16 regions (same `max-h` + `overflow-y-auto` pattern the old step-3
   comuna list used, since 16 regions plus badges still don't all fit on
   one mobile screen). Selecting a región sets `caldearte_region` client-
   side, taking precedence over IP resolution on every later visit. Every
   región stays visible regardless of whether it currently has an event
   (unlike the old per-comuna list, which only ever listed comunas with
   something to show) — a whole región disappearing from the map would
   read as "this part of Chile doesn't exist," the same reasoning that
   used to keep the now-removed 5 zonas always visible. Search inside the
   picker still matches a comuna's own name (e.g. typing "Vitacura"), but
   resolves and selects that comuna's parent región, not the comuna
   itself — there's no comuna-level selection left anywhere in the picker.
5. Browser Geolocation API as an optional action ("Usar ubicación exacta")
   is still built and opt-in only (`requestPreciseCityId`,
   `PRECISE_CITY_COOKIE`, still comuna-level internally since lat/lng
   naturally resolves to a comuna centroid first) — never automatic,
   surfaced inside the picker and via `GeoLocationChangedBanner`'s own
   silent re-check, which now compares at RÉGIÓN level too (moving
   between two comunas in the same región no longer re-triggers the
   "tu ubicación cambió" prompt — the whole point of the comuna→región
   change was that this shouldn't matter).
6. `/privacidad` (`apps/web/src/app/privacidad/page.tsx`) explains IP-based
   location inference in plain terms, without tying it to an account or
   storing it beyond the preference cookie.

Limitation to keep in mind: IP geolocation doesn't work on `localhost` in
development — the geo headers are absent there, so location resolution
always falls through to Región Metropolitana de Santiago locally; real
geo-detection only happens on an actual Vercel deploy.

**"Expos Anteriores" removed, 2026-08-12** — the statically generated
past-events archive (`/expos-anteriores/[year]/[month]`, shipped
2026-07-19) had already been dropped from the menu earlier; the route,
components, and now-orphaned helper functions (`listArchiveMonths`,
`eventsForMonth`, `isArchivableMonth`, `monthBounds`, `fmtMonthYear`) were
deleted outright in the same pass as the región selector change, per an
explicit request rather than as a side effect of it. `events` retention
(~1 year past close, approved rows never pruned) is unaffected — see
data-model.md, whose own comment explaining *why* approved rows are
exempt needed a matching update since it used to cite this archive as the
reason.

Sources: [Vercel — geolocation IP headers](https://vercel.com/kb/guide/geo-ip-headers-geolocation-vercel-functions), [ipapi.co pricing](https://ipapi.co/pricing/), [IPinfo pricing](https://ipinfo.io/pricing), [IPinfo Lite](https://ipinfo.io/lite).

## Home page: cached default + client-side personalization

**Real incident that forced this (2026-08-06): a Fast Origin Transfer
spike hit 94% of Vercel's Hobby free-tier limit.** Root cause: the home
page (`app/page.tsx`) used to call `cookies()`/`headers()` directly at the
top level to resolve a visitor's real city/family-mode/etc — either of
those forces Next.js to render the route fresh, from scratch, on *every*
single request, no caching possible. At real traffic volume that was
84K uncached requests to one route in the period that tripped the usage
warning. Never documented until this note (2026-08-08) — this section
exists specifically to close that gap.

**Fix, still in place**: `page.tsx` now calls neither `cookies()`,
`headers()`, nor reads `searchParams` — it computes exactly ONE default
view (`computeHomeViewModel` with `EMPTY_COOKIE_READER`: Región
Metropolitana de Santiago, the current week, family mode ON — the same
fallback a cookie-less first-time visitor already got) and lets Next.js
serve that from cache/ISR (`revalidate = 60`) to most visitors.
Personalization moves to the client: `HomeClient.tsx` reads the visitor's
real cookies/URL params in a `useEffect` after the cached HTML has
already painted, and — only when `hasPersonalizationSignal` finds
something that could differ from the default (a región cookie,
family-mode-off, `?semana=`/`?newsletter=`, etc.) — fetches
`/api/home-data` (same `computeHomeViewModel`
computation, real `cookies()`/`headers()`, just a small JSON response
instead of a full page render) and swaps the personalized view in.

**The default must always be the safe-to-flash-briefly state, never the
one that needs correcting-away-from.** Family mode ON is safe (worst
case: a visitor whose real preference is OFF briefly sees the
*more*-filtered view, never less). This same principle has a real
counter-example, found and fixed 2026-08-08: `showGeoConsentPrompt` in
the cached default came back `true` for every visitor (an empty cookie
reader always reads as "cookie absent"), so the location-sharing banner
flashed on for everyone — including visitors who'd already answered it —
then vanished once the personalization fetch loaded the real answer.
Fixed two ways at once: the cached default now forces
`showGeoConsentPrompt: false` (never flash content that might be
unwanted), and `HomeClient.tsx` runs a *second*, independent `useEffect`
that checks the real cookie directly on mount — independent of
`hasPersonalizationSignal`/`refresh()`, because a genuinely fresh visitor
has no cookies at all, so that fetch never fires, and the banner still
needs to appear for them. Lesson for anything added to this cached
default later: ask which direction is safe to flash, and if hiding
something is the safe direction, don't rely on the personalization fetch
alone to reveal it — a zero-cookie visitor may never trigger that fetch.

**Venue-facing section, 2026-09-14** (`EspaciosSection`, between the AI
disclaimer and `NewsletterSection`): "¿Tienes un espacio?" with one
button to `/agrega-tu-expo`. Until then the only path from the home to
the submission form was a footer link, and two venues that had asked
whether they could submit an opening never used it. Exists because
"expos enviadas por espacios" is now one of the three señales de uso on
`/admin` (see the admin section above) — a metric with no path to it
isn't measuring anything. Same visual grammar as the newsletter section
(Lato Black headline, magenta highlight, one bordered button), on the
sage surface so the visitor-facing ask (subscribe) and the venue-facing
ask (submit) read as two distinct blocks back to back. Static server
component, no state, so the home's caching posture above is untouched.

**Home layout, 2026-10-12** (once Instagram passed 200 followers and the
site had to convert the visits it got): the first event used to appear
~1.4 screens down on a phone (geo-consent banner, two-line 96px
wordmark, location button, count rings) and the content sat in three
paged sliders ("1/15" for Santiago's exposiciones on mobile). Now, in
order: a fixed top bar with the "CALDE / ARTE." wordmark, search and menu
(`Header` — on desktop, lg+, also centered links to the home's parts:
Destacado · Curatoría · Últimos días · Cartelera · Boletín, the one being
read in magenta); "EL ARTE MÁS CERCA" on the left (swapping to "CURATORÍA" /
"ÚLTIMOS DÍAS" / "AÚN EN CARTELERA" once those parts — marked
`data-sticky-section` — reach the bar; `useHomeSection` decides it for both
the label and the links) and
the h1 "[Esta semana ⌄] en [Santiago ⌄]" on the right, each word a
gray-bordered box (`WeekHeading` — stacked on a phone, tagline hidden
once stuck; sticky under the top bar since the whole page is that
week + región's data, tighter once scrolled, sliding away on scroll-down
only from the venue section on; any change scrolls back to the top), both words
dropdowns built on `HeadingDropdown` (full screen width under the h1 on a
phone; while open the page behind is frozen and dimmed, the panel scrolls
on its own, and a tap outside only closes it): the week (`WeekDropdown` — a month
calendar where each row is a whole Monday-to-Sunday week, from SEMANA N°1
to two months ahead, each row a real `?semana=` link; the h1 names it
"Esta semana / Semana pasada / Próxima semana / Semana del 28 de
septiembre"; replaces the chevrons and "SEMANA N°X") and the región (`RegionDropdown` — a search
box on top that filters the same list by región or any of the 346
comunas, always listing the región (`searchRegions`: "villa alemana" →
Valparaíso); regions north to south with their count, the ones with
nothing this week dimmed at the end, "Usar mi ubicación" at the bottom,
replacing the yellow `GeoConsentBanner`; a row of 16 chips was tried
first and was too much chrome); the week's inauguraciones and visitas guiadas merged
into one agenda grouped by day, Monday to Sunday, of cards in the
Instagram flyer's look (`AgendaSection` — a clean 4:5 photo first, then
one tag under it, not over it: the artist line, the "Inauguración: …" /
"Visita guiada: …" title line, the magenta "COMUNA · HORA" pill with the
venue beside it, and full-width stacked "Cómo llegar" / "Agregar al
calendario" buttons — the card's link is an overlay so those can be links
of their own; one continuous grid Monday to
Sunday, the day's name over its first card and an invisible copy over
the rest, so no column is left empty and photos in a row line up; on the
current week, past days fold to one line in place; text rules shared with `flyer-v2.tsx` through
`lib/social/flyerText.ts`); on a current week with no inauguración left
in the región, "Próximas inauguraciones" (`ProximasSection`, 2026-12-26:
says so and shows up to 4 upcoming ones in the región and 4 elsewhere in
Chile, from `findUpcomingOpenings`; it goes after the agenda if a visita
guiada is still ahead, before it if the week is over, and also replaces
the empty state of a región with nothing on); the unchanged `CuratoriaBanner`; the
cartelera (`CarteleraSection` — "Últimos días" first, then a grid with
comuna chips and "Ver las N" instead of pages); then this section's
`EspaciosSection` and `NewsletterSection` side by side from lg up,
touching, same height and type scale — the venue ask and the visitor ask
as two faces of one coin (the newsletter's composition scaled down).
The same two card styles are used wherever events are listed outside
the home — the ficha's "También esta semana" / "También en cartelera" and
the venue and artist pages — split by `splitAgendaAndCartelera`
(upcoming inauguraciones and visitas guiadas → `AgendaCard`, the rest →
`ExpoTile` — the same photo-then-white-tag build a size smaller: artist,
magenta title, magenta "HASTA…" pill, venue). On the current week an exhibition that already closed is
left out of the cartelera and the counts (day-level, same rule as
`lib/catalogPage.ts`); `isCurrentOrUpcoming`'s month grain still decides
what's in range elsewhere.
Per-región counts come from `activityByRegion` (distinct events, so an
opening that is also a running show counts once), computed in the same
`computeHomeViewModel` as everything else — still no cookies in the
cached render. `showGeoConsentPrompt` and the Chile-wide ring counts were
removed from the view model with the components that used them.

## Site search (2026-10-13)

One box (`SearchPanel`, opened from the top bar's search icon, ⌘K or `/`)
reaches everything Caldearte has: places (región or comuna — picking one
switches the home to that región; from another page it sets the región
cookie and goes home), venues and artists with at least one show (their
`/espacios` / `/artistas` pages), and every approved event, past ones
included. Results come grouped as you type, the group with the best match
first (`lib/search.ts`'s `searchAll`: exact → name starts → a word starts →
anywhere, accent-insensitive); under 3 letters only places, venues and
artists whose name starts so. Events: an exact title first, then good
matches by date — ahead (soonest), running (closing soonest), past (most
recent). Recent searches stay in the visitor's browser (localStorage);
nothing is logged server-side (Daniel's call).

The data comes from `/api/search-index` — static, revalidated every
hour (10 minutes until 2026-11-20), no cookies (events without description/address; ~90 KB gzip at
~530 events), fetched once per page load the first time the panel opens
(`useSearchIndex`), family mode applied in the browser. That replaced the
home's `searchableEvents` (no longer shipped with the home) and the ficha's
call to the uncached `/api/home-data`.

## SEO: structured data

**Added 2026-08-08** (a Search Console coverage audit found zero
structured data anywhere on the site): every `/eventos/[id]` page now
emits a `VisualArtsEvent` JSON-LD block (`lib/eventJsonLd.ts`) — the
schema.org subtype for exhibitions (no `ExhibitionEvent` type exists).
Same anti-fabrication posture as the rest of the app: dates come from
`activeRange()` (the same "full run" range every other feature already
derives from `openingDatetime`/`runStartDate`/`runEndDate`, date-only,
never a fabricated hour), and `image` is included only when
`resolveCardImage` confirms a real photo — never one of the generic
domain/city placeholders. Beyond enabling Google's event rich results,
this also gives AI answer engines that ground on schema.org markup a
structured, unambiguous source instead of having to infer date/place
from prose.

**Canonical URLs (2026-10-10):** Search Console's page-indexing report
listed 31 pages as "Duplicate without user-selected canonical" — the
`?semana=` / `?suscribir=` variants of `/` and `/eventos/[id]` (the other
indexing buckets — noindex'd retired events, 404s of the removed
`/expos-anteriores`, apex/http redirects, `/api/` blocked by robots.txt —
are intentional or expected). `/` and `/eventos/[id]` now declare
`alternates.canonical` (resolved against layout.tsx's `metadataBase`, www),
as `/artistas` and `/espacios` already did. The home's lives in `page.tsx`,
not the layout, because layout metadata is inherited by every route that
doesn't set its own `alternates`.

**Home title/description (2026-10-10):** a manual check of Google Chile
(first page, 8 generic queries like "exposiciones de arte santiago" and
"... esta semana") showed Caldearte on none of them — arteinformado.com,
the big museums/centers and Instagram hold them — while the brand query
ranks first. The home's title/description were brand-only ("Calendario de
inauguraciones de arte en Chile."), naming neither "exposiciones" nor
"Santiago". `page.tsx` now sets its own (`esCL.homeMetaTitle` /
`homeMetaDescription`), restating `openGraph`/`twitter` in full because
Next.js merges metadata shallowly. This is the necessary condition, not a
ranking promise; the H1 (the wordmark in `Header.tsx`) is unchanged. Next
lever, if worth it: indexable per-region/per-week routes — needs its own
plan (ISR cost, what gets indexed).

## Mobile performance/accessibility audit (2026-08-17/18)

A real Lighthouse report the user ran locally (mobile: Performance 76,
Accessibility 87) triggered a focused pass, verified against a second
mobile report afterward (97/92) and against production directly.

**Image optimization was fully off** (`next.config.ts`'s
`images.unoptimized: true`) on the premise that event photos come from
"unknown domains, no fixed allowlist possible." Checked against
production data and found false: `bright_source` (the dominant non-
Instagram pipeline) draws from only ~20 distinct hostnames total — a
small, hand-curated set, since each bright source is registered in code
one at a time. Replaced with an explicit `remotePatterns` allowlist (the
verified real hostnames + the Supabase Storage host) — a new bright
source whose images live on a not-yet-listed host now 400s loudly until
added, an intentional tripwire. `minimumCacheTTL` raised from the 4-hour
default to 90 days (`7776000`) — event photos never change at the same
URL once curated, and with Vercel's monthly quota reset, 90 days keeps
every calendar month at the "new content only" floor instead of paying
for repeat re-transformations of the same photo under real traffic.

**A real regression, found by the user within hours of the image-
optimization change going live**: `InauguracionBentoCard`'s image panel
combines `flex-1` (flex-basis: 0%) with an explicit `h-[220px]` — on
mobile (`flex-col` stacking), flex-basis wins over the height property
per the CSS flexbox spec, collapsing the panel to 0px tall. A plain
`<img>` used to mask this (its own intrinsic size fed back into layout
as a backstop); switching `CardImage` to `next/image`'s `fill` mode
(`position: absolute`, out of flow) removed that backstop, and the
collapse became visible — photos disappeared from "Inauguraciones de la
semana" on mobile. Fixed with `min-h-[220px] md:min-h-[500px]` alongside
the existing `h-`, which isn't subject to the same flex-basis override.
Lesson: `flex-1` + a fixed height on a flex item is a latent trap the
moment anything inside stops being a normal-flow, intrinsically-sized
element — worth a second look anywhere else that combination appears.

**The home page's client JS bundle carried the full
`@supabase/supabase-js` SDK** (~78KB gzip) for every anonymous visitor —
not because of `next-auth` (a real but wrong initial hypothesis; that
chunk is only ~4.6KB gzip), but because two value (not type-only)
imports dragged `events.ts` — and its `getSupabaseClient` — into the
client: `useNewsletterSubscribe.ts` called the SDK directly from the
browser just to read `regions_public`, and `SearchPanel.tsx` imported
pure filter/sort functions from the same module that also exports the
server-only `fetchApprovedEvents`. Fixed by (1) replacing the SDK call
with a plain `fetch()` against Supabase's REST endpoint, and (2)
splitting the ~20 pure, client-safe utilities (filtering/sorting/
grouping over an already-fetched `EventRecord[]`) out of `events.ts`
into a new `event-utils.ts` that never imports `getSupabaseClient`/
`unstable_cache` — `events.ts` now holds only the DB-fetching surface,
server-only by construction of the module boundary, not by discipline of
who happens to call it. Also broke a preexisting circular import
(`cities.ts` ↔ `events.ts`, via `sumCounts`). Verified against a real
production build (`next build` + `next start`): the 299KB/78KB-gzip
chunk disappears entirely from the home page's served chunk list; total
home JS drops from ~282KB to ~223KB gzip.

## Second Vercel free-tier incident (2026-08-28): ISR Writes + Fast Origin Transfer, and dropping `/eventos/[id]`'s "list mode"

Two Vercel usage warnings hit the same day: **ISR Writes** at 196K/200K
(2026-08-27/28) and **Fast Origin Transfer** exceeded at 12.68/10GB. Both
traced back to real code, not noise — and unlike the 2026-08-06 incident
above (home page only), this one implicated a second route.

**ISR Writes fix**: `app/page.tsx`'s `revalidate` and
`fetchApprovedEvents`'s own `unstable_cache` window (`lib/events.ts`) both
bumped 60s → 600s. Real content (curation/discovery) changes at most a
few times a day, never per-minute, so 60s was regenerating the cache far
more often than the underlying data could possibly have changed.

**Fast Origin Transfer fix — the bigger one**: `/eventos/[id]`'s "list
mode" (added 2026-08-06, PR #203 — position-in-list indicator, prev/next
navigation, a full región+semana picker in a sticky top nav, the
visitor's own current Inauguraciones/Exposiciones lists at the bottom)
read `cookies()`/`headers()` to personalize all of that, which forces
Next.js to render fresh on *every single request* — no ISR, no cache,
ever. That was fine at low traffic; once the Instagram launch
(2026-08-23) started sending real volume straight to individual event
pages, and since `robots.ts` allows `/eventos/*` freely for crawlers too,
this became the real driver of the Fast Origin Transfer spike.

Rebuilding list mode as a client-side-personalized fetch (the same
`HomeClient`/`api/home-data` pattern the home page already uses above)
was seriously considered, but rejected: list mode touches nearly the
whole page (top nav, position indicator, two full sections), so the
"flash of standalone-then-list-mode" on every load would have been far
more visually disruptive than home's own equivalent (which only nudges
counts/filters within an already-settled layout). The user's call
(2026-08-28): **drop list mode entirely.** `EventPageTopNav.tsx`,
`EventPageCityPicker.tsx`, and the `/api/eventos/go-to-city` route were
deleted outright. In its place, `/eventos/[id]` now computes a small,
fully deterministic teaser — up to 4 other current exposiciones in the
same región, same result for every visitor, no cookies — so the page is
cache-eligible again: `generateStaticParams` + `revalidate = 600` flips
it from `ƒ` (dynamic, on-demand) to `●` (SSG via `generateStaticParams`)
in `next build`'s own route table. Verified live in production with
`curl -sI` against real event URLs: `x-vercel-cache: PRERENDER` on first
hit, `HIT` with incrementing `age` afterward.

PRs: #438 (ISR Writes), #439 (Fast Origin Transfer / list-mode removal).

## Vercel ISR Writes warning (2026-09-18): rolling-window badge, not a cycle overage — and two waste fixes

Correction recorded the same day (Daniel): the "Exceeded free resources"
badge is the Overview's rolling "Last 30 Days" view; the Usage page
showed no overage, and Vercel never paused the project or emailed —
Hobby limits are enforced per billing cycle (account anniversary, see
Settings → Billing), not per rolling window. So this was a warning, not
an incident. The two changes below stand on their own as waste reduction.


Found while opening Vercel Analytics for the first time: **ISR Writes at
294K of the Hobby plan's 200K** for the Aug 19 – Sep 18 window, plus
Deployment Storage at 6/10 GB. Same metric as 2026-08-28, different
cause: `revalidate` was already 600s everywhere; what changed was the
work rhythm — 239 PRs merged in 30 days, each producing a preview and a
production build, and every build pre-rendered all ~360 event pages
through `generateStaticParams` (~360 writes per build, ~170K a month from
builds alone).

**Fix (PR #569):** `/eventos/[id]` now returns an empty
`generateStaticParams` with `dynamicParams = true` — the documented
"all paths at runtime" ISR pattern. A build writes nothing; a page is
written on its first visit and every 600s while visited, same as before
for the visitor (first hit `MISS`, then `HIT`). And `apps/web/vercel.json`
sets `ignoreCommand` to `git diff --quiet HEAD^ HEAD -- ':/apps/web'
':/packages'` so builds run only when the site or a shared package
changed — docs-, curator-, workflow- and migration-only merges no longer
build at all. Gotcha worth keeping: the command runs from the project's
Root Directory (`apps/web`), so plain `apps/web` pathspecs resolve to
`apps/web/apps/web` and would skip every build; the `:/` prefix anchors
them at the repo root. Verified locally against real commits (a
packages/ change → build, a docs-only merge → skip). Hobby doesn't bill
overages but can pause the project; the number is worth a glance in
Vercel's Usage page whenever the PR rate spikes.

**Analytics, first read (30 days):** 155 visitors, 451 page views,
bounce 52%; ~34 of the visitors are us (`/admin*`), so ~120 real
visitors a month, ~4 a day. Referrers: Google 32, Instagram 14, Facebook
7 (superseded 2026-10-16: Instagram is split across two referrer rows
and Facebook is Meta bots — see "Web analytics" below). `/agrega-tu-expo`:
6 visitors, 0 submissions. UTM breakdown is a paid feature on Hobby.
The chain of signals, in order: ~100 followers → ~120 visitors/month →
2 subscribers → 0 submissions (see roadmap.md, "Audience, staged").

## Web analytics: Meta bots and first-party intent tracking (2026-10-16)

**Read Vercel Analytics filtered to Chile, always.** The 30-day view on
2026-10-16 said 228 visitors (+37%), 438 views, bounce 65%. Split by
country it's two different populations:

| | Visitors | Bounce | Referrers |
|---|---|---|---|
| US + Sweden + Ireland | 68 | 79–88% | 100% facebook.com / m.facebook.com |
| Chile | 151 | 57% | Google 29, Instagram 31 (two rows: instagram.com + l.instagram.com), Medium 2, Facebook 1 |

The first row is not people: one view each, Windows-heavy, spread
across single event pages, and US / Luleå / Clonee are exactly Meta's
datacenter locations — Meta's link scanners running JavaScript. Every
facebook.com referral in the dashboard is one of them (Chile has 1).
So "Facebook is the biggest referrer" (read on 2026-10-10) was bot
traffic, the headline growth is mostly those bots (US +206%), and the
real audience is ~150 visitors/month in Chile (still including our own
`/admin` visits), +4%, with page views −30%. Google and Instagram are
the two real channels and weigh about the same — the earlier "Google
twice Instagram" was reading one of Instagram's two referrer rows.
Search Console agrees on Google: 30 clicks / 647 impressions / avg
position 7.5 over 28 days, against ~35 google.com visitors in Vercel.
Filter in the dashboard via the country row's filter button (URL param
`filter={"country":{"values":["CL"],"operator":"eq"}}`).

**Reading the numbers without the dashboard (2026-11-22).** Since
2026-11-16 the Analytics page never loads in an automated Chrome tab
(it hydrates with a React #418 error and never requests the project's
data), while the same session in a normal window works. Vercel's Web
Analytics query API returns the same numbers and doesn't depend on the
UI: `GET /api/v1/query/web-analytics/visits/count` for totals and
`/visits/aggregate?by=country|requestPath|referrerHostname|day&limit=N`
for breakdowns (`by` is required), with `projectId`, `teamId`, `since`
and `until` (ISO; `from`/`to` are silently ignored and you get all
history). Buckets snap to UTC days, so "24h" means a UTC day, not a
Santiago one. Called same-origin from any vercel.com page it uses the
dashboard session, no token needed; `api.vercel.com` with a Bearer token
is the documented route (vercel.com/docs/analytics/web-analytics-api).
The Meta-bot rows show up here too (US 20 of 87 visitors on the first
read), so the Chile rule above still applies — read `by=country` first.

**Intent tracking, own table (PR #665).** Visits don't measure what
Caldearte is for (people going to shows), Vercel's custom events need
Pro, and Google Analytics was considered and declined: it needs cookies
and a consent banner (Ley 21.719 in force 2026-12-01, and a banner would
sit on the first screen we just cleaned up), it hands visitors'
browsing to Google, and it wouldn't filter JS-running Meta bots either.
Instead the site counts five clicks that show someone means to go —
`directions` ("Cómo llegar"), `add_to_calendar`, `outbound_source`,
`outbound_instagram`, `newsletter_signup` — into `web_events` (schema in
data-model.md). Client: `lib/track.ts` fires a `navigator.sendBeacon` to
`/api/track` (survives the click opening a new tab), wired through
`TrackClicks` / the agenda, ficha and catalog components. Server:
`app/api/track/route.ts` drops bot user agents (incl.
`facebookexternalhit`/`meta-external`) and cross-site requests
(`Sec-Fetch-Site`), validates the payload, derives `country` from
Vercel's geo header and a 3-value `device`, inserts with the anon key
(INSERT-only grant, on the route's own columns only; per-IP rate limit since
2026-11-22), and always answers 204. Nothing identifying is
stored — no IP, user agent, cookie or visitor id — so it can't count
unique people, only clicks; that's the trade for staying cookie-free.
The page render is untouched (no cookies/headers read in pages, see the
Fast Origin Transfer notes). Known gap: anyone with the public anon key
can insert rows directly; the table's CHECKs bound what they can write,
same posture as `newsletter_subscribers`. Deployed and smoke-tested in
production the same day (test row deleted). Read it with
`where country = 'CL'`; the first meaningful read is ~2 weeks in.

## GitHub cron drift, measured (2026-09-22) — and why the digest waits instead

A week of real firing times, every scheduled workflow in this repo:

| Workflow | Asked for | Actually fired | Late by |
|---|---|---|---|
| instagram-bright-sources | 08:17 | 12:32 – 15:08 | 4.2 – 6.8 h |
| apify-usage-snapshot | 09:33 | 13:19 – 15:59 | 3.8 – 6.4 h |
| daily-digest | 10:30 | 13:57 – 16:32 | 3.5 – 6.0 h |
| publish-social | 12:05 | 16:19 – 18:10 | 4.2 – 6.0 h |

Two conclusions, both of which killed an earlier plan. **Minute choice
is irrelevant**: `:33` drifts exactly like `:05` and `:30`, so the
"move everything to odd minutes" idea (floated 2026-09-21, after the
digest and the carousel both ran hours late the same day) buys nothing.
**Shifting everything two hours earlier is no good either** (Daniel's
question): the spread is ~3 h, so a uniform shift would sometimes land
before the data exists. Nothing in the repo is actually broken by the
delay — the runs land mid-morning Chile time, and because every cron
drifts together and they're scheduled 2 h apart, order has held.

What is thin is the margin: 84 minutes between the Instagram run and the
digest on 2026-09-19. The day the digest drifts 3.5 h while Instagram
drifts 6.8 h, the email goes out without the day's main run. So the fix
is in the digest, not in the schedule: on a day Instagram is due
(Mon-Sat), `daily-digest/run.ts` polls `discovery_run_summaries` for
today's `instagram` row every 5 minutes for up to 90 before reading
anything. A timeout is not an error — the run may genuinely have failed,
and a digest reporting that is exactly what it's for. A failed read
counts as "found" so a database problem can't turn into a spin.
GitHub's own job timeout (6 h default) comfortably covers the wait.

**Update 2026-10-16:** `publish-social` needs its time to hold (it
announces the next day's events at ~19:30), so it uses the drift instead
of fighting it: scheduled at 11:30 Santiago, the job sleeps until 19:30
before doing anything. With the 2.2-9.7 h drift measured across all 10
scheduled workflows, it starts between ~14:40 and ~21:10 and posts at 19:30
nearly every time. If GitHub ever gets punctual the sleep is ~8 h, over the
6 h job limit — the step caps it, so the post would go out early rather than
not at all. The other crons keep plain schedules: nothing they do is
time-critical.

**Update 2026-12-19 — Supabase is the carousel's clock.** The drift grew past
what waiting can absorb: from 2026-11-24 to 2026-12-17 only 3 of 11 carousels
went out on time, runs started up to 22 h late and Tuesday 12-01's never
posted. The watchdog runs on the same schedule, so it was late too. Now a
pg_cron job (`publish-social-clock`, migration `20261220020000`) calls
GitHub's `workflow_dispatch` at 19:30 Santiago on Sunday, Tuesday and
Thursday. GitHub still publishes.

- **Token:** a fine-grained GitHub token, this repo only, "Actions: read and
  write", in Supabase Vault as `github_actions_token`. It lasts 365 days. To
  renew it, edit that same Vault secret: its save date drives a warning at the
  top of the daily digest from 21 days before expiry.
- **Winter and summer time:** pg_cron runs in UTC, so the job fires at 22:30
  and 23:30 UTC and the SQL lets through only the one that is 19:xx in Santiago.
- **Fallback:** GitHub's schedule stays. `run.ts` posts each window's
  carousels once, counting from 14:00 of the posting day — the old "last 12 h"
  check would have let a run arriving at 09:09 the next morning post twice.
- **Blind spot:** if GitHub rejects the token before its date (revoked), the
  only sign is late carousels. The answer stays about 6 h in
  `net._http_response`; 204 means accepted.
- **Stop it:** `select cron.unschedule('publish-social-clock');`

**Same clock, 17:00 and the daily search (migration `20261220150000`).** The
carousel moved from 19:30 to 17:00 so Tuesday's and Thursday's can announce
that same evening (see roadmap.md). That only works if the day's Instagram
search is already done, and on GitHub's schedule it finished after 17:00 in 12
of 24 runs, so `instagram-search-clock` now starts it at 11:00 Santiago,
Monday to Saturday. GitHub's schedule stays as its fallback too, and skips when
a good search started in the last 23 h: Apify bills every check, even the empty
ones. Both jobs call `private.dispatch_workflow_at(workflow, days, hour, …)`.
The newsletter is the next candidate if this holds for two weeks.

## Cron watchdog (2026-08-28)

Same day, a separate but related discovery: GitHub Actions' `schedule`
trigger is documented as "best effort" and can silently skip firing
during high platform load — confirmed empirically when `publish-social.yml`,
`daily-digest.yml`, and `apify-usage-snapshot.yml` all missed their
expected UTC firing time, with `daily-digest.yml` (merged two days
earlier) never having fired even once. GitHub's own status page showed no
reported outage at the time.

`.github/workflows/cron-watchdog.yml` (PR #440) now runs every 4 hours
and, for each of the repo's 10 scheduled workflows, checks how long it's
been since that workflow's last *completed* run (any trigger type, not
just `schedule` — so a previous watchdog-issued dispatch also "clears"
the gap and the watchdog never re-triggers something it already caught
up). If the gap exceeds that workflow's own `max_gap_hours` (real cadence
+ a generous buffer), it re-dispatches it via `workflow_dispatch`, using
only the default `GITHUB_TOKEN` (`permissions: actions: write` — no new
secret needed to dispatch other workflows in the same repo). Self-heals
future silent misses without needing manual intervention.

**Real bug, 2026-08-29 to 2026-08-30 (PR #454):** the watchdog itself was
silently broken for over a day — every single run failed. Root cause: its
`gh api ".../runs" -f status=... -f per_page=...` calls omitted `-X GET`,
and the `gh` CLI version on the runner image defaults to `POST` whenever
any `-f` field flag is present, not `GET`. There's no POST endpoint for
listing runs, so every check 404'd immediately. Fixed by adding `-X GET`
explicitly to all three `gh api` calls. Caught only because Daniel noticed
the watchdog's own failure emails — a good argument for the watchdog
itself someday having a second-order check, but none exists yet.

**Second real bug, found 2026-09-06 (PR #502) — the watchdog had never
once worked.** Same failure mode as the `-X GET` one above, one layer
further in: the dispatch itself, `gh workflow run "<workflow>"`, ran
without `-R "$REPO"`. Unlike `gh api` (whose repo is in the URL path),
`gh workflow run` infers the repo from the local git remote — and this
job deliberately has no `actions/checkout` step, since it only needs the
API. So every dispatch it ever attempted died on `failed to run git:
fatal: not a git repository`, meaning that from 2026-08-28 to 2026-09-06
the watchdog could detect an overdue workflow but never actually recover
one. Fixed by passing `-R "$REPO"` on both `gh workflow run` calls.

It hid for nine days because of a **second, independent bug in the same
entry**: `publish-social.yml`'s `max_gap_hours` was still `30`, left over
from its pre-2026-08-31 cadence (the entry's comment still described
"Mon-Sat + 3x Sunday", worst gap ~18h). Under the real Mon/Wed/Fri cron
the Friday→Monday gap is 72h, so that entry declared publish-social
overdue **every weekend** — and it was the only entry that ever reached
the dispatch line at all. Every other entry exits earlier at "on
schedule, nothing to do" and never exercised the broken path. Raised to
`96`; the other nine entries' thresholds were re-checked against their
real crons and are correct.

Worth naming the general shape, since this is now twice: a watchdog whose
happy path is "do nothing" gets no coverage from running green. Both bugs
lived in the branch that only executes when something is actually wrong,
and both surfaced only because a *false* alarm exercised it.

## Vercel ISR Writes at 100% (2026-11-20): longer revalidate windows

This time it was a real cycle overage: Vercel emailed that the Hobby team
had used 100% of the 200K ISR Writes, and the Usage page showed 242K in
30 days. Unlike 2026-09-18, the daily chart was flat (~8K a day, no build
spikes) — steady regeneration, not builds. Observability → ISR (12h, the
longest Hobby keeps) showed `/eventos/[id]` as two thirds of the units:
171 distinct event pages, each written ~2 times and read ~1 time. Crawlers
and link visits reach a page every few hours, always after the 600s
window, so nearly every visit was a regeneration. The home costs ~47
units per regeneration (HTML + two RSC segments) and could regenerate up
to 144 times a day; `/api/search-index` costs ~82 units per write.

**Fix:** fichas (`/eventos/[id]`, `/espacios/[slug]`, `/artistas/[slug]`)
now regenerate once a day; the home, `/api/search-index`, the sitemap and
the form once an hour. **The catch that makes this more than a constant
change:** a route's ISR window is the *lowest* `revalidate` of everything
it reads, `unstable_cache` included — `fetchApprovedEvents` and the
venue/artist link caches at 600s were capping every page at 10 minutes
whatever the page declared (`next build`'s route table showed `10m` for a
page set to 3600). So `lib/events.ts`, `lib/venues.ts` and `lib/artists.ts`
now keep two copies of the same query under the same tag, `"hourly"`
(default) and `"daily"`, and fichas read the daily one through
`findInWindows`, which falls back to the hourly copy when the id/slug
isn't there — something published since the daily copy was cached renders
instead of becoming a cached 404. Verified with `next start`:
`s-maxage=86400` on the three fichas, `3600` on the home and search index.

Because pages now hold their HTML far longer, the admin routes
(`remove-event`, `toggle-sensitive`) also call
`revalidatePath("/", "layout")` next to `revalidateTag`, so a removal
reaches every page at once instead of trusting the data-cache tag to reach
page entries. Side effect: the Data Cache (separate quota, ~716K write
units/30d, no alert) also drops, from up to 144 rewrites a day to 24 + 1.
