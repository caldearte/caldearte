# Caldearte — Region Discovery, Event Discovery & Cost Governance

Which units (cities/comunas) get searched, how Event Discovery searches and
curates them, and the cost-governance system that keeps it bounded. This
document is required reading before touching any of it.

**Comuna batch (Tavily) paused 2026-08-23** — the monthly full-run cron in
`.github/workflows/event-discovery.yml` is removed. Real data: as of this
date, zero currently-live events have `pipeline='comuna_search'` and zero
`rejected_candidates` rows do either — months of monthly runs produced not
one real event, approved or rejected, while costing a measured ~$16.48 in
Haiku spend (`api_usage_log`) plus Tavily credits. bright_source (90 live
events) and instagram (42 live events) cost cents per run and actually
work. The code itself (everything described below under "Search: Tavily")
is left in place, reachable via `workflow_dispatch` with
`bright_sources_only=false`, in case this needs re-investigating later —
nothing here was deleted, just unscheduled.

## Event Discovery — Tavily + Haiku, events only, no venues

Event Discovery is implemented and in production
(`apps/curator/src/event-discovery/`). It never produces or touches venues
at all — there is no venue entity in the schema. Events have a `location`
(always freeform text); there is no venue-matching, no venue category
gating, nothing.

### Search: Tavily, not Anthropic's web_search tool

**Why the switch:** real side-by-side comparison showed Anthropic's
`web_search` returning mostly title/URL with no real content, and missing
social media coverage entirely — which matters directly since informal/
street events are often *only* announced on Instagram/Facebook. Tavily's
results include substantial page content (sometimes full article text) and
do surface Instagram/Facebook posts directly, with real dates/addresses in
the result content itself.

**Real API-level finding:** the official `@tavily/core` npm SDK (v0.7.6)
silently drops per-result `images` even when `includeImages`/
`includeImageDescriptions` are requested — confirmed by comparing the SDK's
parsed response against a raw REST call to the same endpoint with identical
parameters, which does return them. Per-result images are the whole point
here (see "Images" below), so the design bypasses the SDK and calls the
REST API directly with plain `fetch`.

**Three fixed queries per unit**, in the region's language, with the
current month/year substituted:
- `inauguracion arte <unidad> <mes año>`
- `exposicion arte <unidad> <mes año>`
- `intervencion artistica <unidad> <mes año>`

Tested empirically whether 2 of the 3 would suffice (reusing already-logged
data, no extra Tavily cost): dropping any one query loses 20-32% of unique
results across real test units, including titles that were genuine,
otherwise-approved candidates. All 3 stay.

**Tavily request parameters** (validated real shape):
`search_depth: "advanced"` (tested `"basic"` manually — noticeably worse
results, not worth the cost difference, which turned out to be
negligible anyway), `country: "chile"` (costs 2 credits instead of 1, but
eliminates wrong-country noise — worth it, see "Location" below),
`max_results: 20` (confirmed via Tavily's own docs: a fixed API ceiling,
not plan-dependent — no paid tier removes it), `start_date` (first day of
the target month), `chunks_per_source: 1`, `exclude_domains` (known bright
sources — see below, avoids paying to re-discover what's fetched directly),
`include_images` + `include_image_descriptions` (both real, load-bearing —
see "Images").

**Cost filter, confirmed with real data:** results with Tavily's own
`score < 0.15` are dropped before ever reaching Haiku. Checked directly
against real logged data (180 raw results, 25 below this threshold) — none
of the 25 ever became a candidate Haiku reported, meaning it was already
ignoring this content on its own. Pure token savings, no observed loss.

**Within-run dedup:** by URL across a unit's 3 queries (the same result
often surfaces under more than one query template — wasteful to send twice
with zero new information), and by normalized title (accents/quotes/
title-subtitle-separator punctuation stripped) across *all* of a run's
curate() calls combined (every unit plus the separate bright-sources pass)
— real duplicates found and fixed this way: "Poética de las aguas"
reported once via a unit's own search and once via a bright source, same
event; and (2026-07-18) "Una metáfora verde - arte, activismo y
solidaridad" vs "Una metáfora verde: arte, activismo y solidaridad", same
event, one source used a hyphen and the other a colon as the
title/subtitle separator.

**Cross-run dedup, before inserting into `events`:** three independent
keys, any one is enough to skip a candidate as a duplicate of something
already in the calendar — normalized title, `sourceUrl`, and (added
2026-07-18) a location+date fingerprint (normalized `location` + either
`openingDatetime`, or `runStartDate`+`runEndDate` when there's no opening).
The third key exists because of a real bug: the same San Felipe exhibition,
posted by 3 different accounts (2 Instagram, 1 Facebook), got 3
differently-punctuated titles ("SALa FEM 2026" / "SAlaFEM2026" / "SalaFEM
2026") and 3 different sourceUrls — evading both existing keys — while
sharing the exact same location and opening time, which the new key
catches instead. See `apps/curator/src/event-discovery/run.ts`'s
`loadExistingKeys`/`insertCandidates` for the full reasoning per key.

### Curation: a single non-agentic Haiku call per unit

No `tools`/`web_search` — the concatenated search-results block *is* the
user message; Haiku only curates what's already given, one plain
`messages.create` call per unit (plus one more for the bright-sources
batch, see below). Applies the shared `ART_SCOPE_POLICY` +
`TEXT_CURATION_POLICY` (`apps/curator/src/lib/curation-policy.ts`, kept in
sync with [curation-policy.md](curation-policy.md)), plus:

- **Excludes convocatorias (open calls) and talleres (workshops)
  explicitly** — neither is an event happening, they're invitations to a
  future submission or a participatory class.
- **Location: whitelist, not blocklist, plus a country-name override.**
  Originally a blocklist of foreign countries — too narrow (misses any
  country not explicitly listed, e.g. an event that only says "Lima", never
  "Perú"). Switched to requiring the location text name a recognizable
  Chilean region/city/comuna (a ~100-entry reference list) or the word
  "Chile" itself — since a real event's whole point is telling people where
  to go, this should hold true ~90%+ of the time and doesn't penalize
  genuinely freeform locations (a plaza, a street corner), only ones that
  never identify anywhere checkable. **Real bug found and fixed:**
  "Recoleta" is both a real Santiago comuna and part of "Centro Cultural
  Recoleta, Buenos Aires, Argentina" — a pure whitelist let 3 real Argentine
  candidates through on a substring match. Fixed by checking an explicit
  foreign-country-name blocklist *first*, as an override, before the
  whitelist — belt and suspenders, not either/or. Also a deterministic
  **code-level backstop**, not just a prompt instruction — the prompt alone
  already failed once (same Recoleta case) before this was added.
- **Date rule: month-level, not day-level.** A candidate is discarded only
  if its run has already fully ended (by `runEndDate`, or `runStartDate` if
  no end is given) in a month *before* the target month — never simply
  because a specific date within the target month has already passed
  relative to today, and never because an opening lands in a later month
  (a real future event found incidentally is still valid). Real bug fixed:
  an August exhibition found via a July search was wrongly rejected for
  "falling outside the searched month" before this rule existed.
- **`status` is binary** (`approved`/`rejected`) — no `pending_review`
  escalation tier in this design (a simplification vs. the venue-era
  design's `ESCALATION_SIGNALS`).
- **Year-less dates from social media, real bug found 2026-07-18:** an
  Instagram reel with no year in its caption ("del 1 al 28 de julio") got
  approved as a July 2026 event — the post itself was from 2025-07-26
  (confirmed by decoding the Instagram shortcode's embedded timestamp),
  Tavily's `start_date` filter didn't catch it (unreliable for Instagram
  specifically, whose crawlable pages don't expose a real publish date),
  and Haiku defaulted the year-less date to the current month/year with no
  way to know better. Fixed with an explicit prompt instruction: for
  social-media sources (Instagram/Facebook/TikTok) giving day/month with no
  year, require some other freshness signal in the text (an explicit year,
  "hoy", "recién inaugurada," etc.) before assuming the current year —
  reject on ambiguity instead of defaulting to "now."
- **Explicit year overridden by the current year anyway, real bug found
  2026-07-18:** a culturaviva.cl page for "Roberto Matta: Del Trazo al
  Objeto" stated "13 de junio **2025**" multiple times, gave a schema.org
  `startDate`/`endDate` of 2025-06-13, and even carried the site's own
  "Este evento ha pasado" badge — yet Haiku still wrote `runStartDate:
  "2026-06-13"` and a fabricated `runEndDate` 3 months out, ignoring every
  signal that the year wasn't the current one. Worse than the year-less
  social-media case above: here the year *was* stated explicitly and got
  overridden anyway. Fixed with a hard rule in the prompt: an explicit year
  in the source always wins over the searched month, and an explicit "ya
  pasó"/"evento finalizado" style badge is a hard rejection regardless of
  how current the day/month looks.

**Output shape** (see [data-model.md](data-model.md)): `title`,
`description`, `artist`,
`runStartDate`/`runEndDate` (the exhibition's actual run), `openingDatetime`
(only when a real opening is confirmed), `mediumType`, `sensitivityTags`,
`curationReasoning`, `imageUrl`, `status`, `location` (freeform, always),
`sourceUrl`.

### Images

Tavily's `includeImages`/`includeImageDescriptions` return per-result image
URLs with alt text when available — real find: Instagram's own
auto-generated alt text is often genuinely descriptive ("Photo by Casa
Cultural Yanulaque... May be an illustration of poster and text that says
'CONFLUENCIAS II...'"), letting Haiku correctly distinguish a real flyer
photo from a profile picture or generic site asset. Filtering, in order:
drop obvious junk by filename (`logo`/`icon`/`favicon`/`footer`/`.svg`),
**require a non-null description** (images without alt text were almost
always unusable noise — profile pictures, generic assets — and this alone
cut token volume roughly 60% with no observed quality loss), cap to 4
images per search result (bright sources are exempt from this cap — their
image URLs are cheap, short, first-party paths, unlike long CDN URLs from
social platforms).

**Vision check (Axis 5) exists as reusable code (`lib/vision-check.ts`) but
is NOT wired into production Event Discovery today.** Its only caller
anywhere in the repo is the standalone PoC
(`apps/curator/scripts/poc-tavily-discover.ts`) — `discover.ts`/`sources.ts`/
`run.ts` never call `runVisionCheck`, so no image (Tavily-sourced or
otherwise) currently gets an Axis-5 explicit-content check before
publishing. Wiring it into production is a deliberate, separate editorial/
cost decision (it could newly reject currently-live events), not done yet.

What's validated so far, in the PoC: measured real cost ~$0.0003-0.0011 per
image — negligible, applying it to every event with an image would barely
move the budget. Two real bugs found and fixed in `defaultImageFetcher`
(shared code, not PoC-specific): (1) some servers append parameters to
`Content-Type` (`image/jpeg;charset=UTF-8`, e.g. `artes.uchile.cl`), which
Anthropic's API rejects outright — fixed by stripping everything after the
first `;`; (2) Instagram's CDN sometimes returns 403 on a direct
server-side fetch (hotlink protection) — not fixed (would need a different
fetch strategy/headers), but the PoC's vision step falls back to the next
available candidate image instead of failing the whole run.

### Prompt caching — implemented, currently inactive

`cache_control` is set on the system prompt in every curate() call. Real
measured result: `cache_write`/`cache_read` both come back 0 on every call
— the system prompt (~600-900 tokens) is below Haiku's minimum cacheable
prefix (2048 tokens), so Anthropic silently skips caching, no premium, no
discount, no-op either way. Not worth padding the prompt artificially to
cross that threshold. Would start working automatically, no code change
needed, if the prompt naturally grows past it later (e.g. if a large
location-reference list gets embedded directly in it).

### Real cost, measured

A full test run (3 units + the bright-sources pass) costs roughly
**$0.10-0.15** in Anthropic spend, plus a handful of Tavily credits (well
under its 1,000/month free tier even at the ~100-unit target scale
discussed below, run once a month). Enabling per-result images roughly
doubled token cost in one measured comparison (~$0.10 → ~$0.20 for the same
3 units) before the description-required image filter brought it back down
close to the original baseline. **Budget ceiling relaxed**: the original
$10/month self-imposed ceiling (see "Cost governance" below) is no longer a
hard cap — the user is comfortable spending up to **$50/month** if quality
justifies it, given real per-run costs are far below that even at
meaningfully larger scale.

### Cadence — weekly batch rollout across all 346 comunas (implemented 2026-07-17)

**Supersedes the earlier "~100 hand-curated units, monthly cadence"
plan below.** All 346 official Chilean comunas are seeded as `regions`
rows (346 total: the original 15 as `status='active'`/`'excluded'`,
the other 331 as `status='not_started'` — cross-checked against a
structured dataset rather than typed from memory, see the
`20260717000000_seed_remaining_chile_comunas_excluded` migration).
`status='not_started'` is distinct from `status='excluded'`:
`'excluded'` is a hard, permanent editorial opt-out (OFAC-style);
`'not_started'` just means "not yet in the batch rotation" — both are
filtered out of `getUnitsDueForRun`'s `.neq('status', 'excluded')`
query only for the former, so `'not_started'` comunas are genuinely
eligible to be picked up.

**Why weekly batches, not one run through everything:** the run is a
**sequential** for-loop, no parallelization (~82s/unit measured) — 346
units sequentially ≈ 7.9 hours, over GitHub Actions' 6-hour default job
timeout. `getUnitsDueForRun` caps each run to `weekly_batch_size`
(`system_config`, no redeploy to change), sorted oldest-`last_run_at`-
first (never-run sorts before any real timestamp) — the same "due"
28-day check as before, just capped and prioritized. This rotates
through every comuna once, then cycles forever with no reset logic: a
comuna that just ran becomes the newest, falls out of the due pool for
28 days, and re-enters it once that elapses.

A comuna's first real run also flips its `status` from `'not_started'`
to `'active'` (`run.ts`'s per-unit loop) — restores real meaning to the
column, which was previously written once at seed time and never
touched again.

**Batch size, chosen to stay inside Tavily's free tier indefinitely:**
`weekly_batch_size × 6 Tavily credits/comuna × ~4.33 weeks/month ≤
1,000` (the free monthly credit allotment) → max ~38/week. **Currently
seeded at 25/week** (ramp-up phase, started 2026-07-17 — validate data
quality on lower-profile comunas before scaling up; see
`system_config`/`supabase/migrations/20260717020000_reclassify_pilot_comunas_not_started.sql`'s
own comment). Target steady-state is **35/week** (a small safety margin
under the ~38 ceiling) once ramp-up looks good — that size completes a
full 346-comuna rotation in **~9.9 weeks (~2.3 months)**, entirely inside
Tavily's free tier, no pay-as-you-go needed. At the current 25/week, a
full rotation takes ~13.8 weeks (~3.2 months) instead — still $0 on
Tavily, just slower. A faster rotation (e.g. 80/week, ~1
month) is possible but requires enabling Tavily pay-as-you-go
(≈$8.61/month overage at that size) — not the default, since bright
sources already refresh every 2 weeks independent of the comuna
rotation (a plain HTTP fetch, zero Tavily cost) and most exhibitions
run well over a month anyway. The real trade-off of a slower rotation:
events *outside* official museums/galleries (pop-ups, one-off
interventions, small independent spaces not yet known as a bright
source) are exactly what a comuna's own direct search is needed for,
and a 2+ month cadence risks missing short-lived ones. Revisit once a
few rotations' worth of real coverage data exists.

**No internal spend-gating code** — `isOverBudget()`/`isOverRegionCap()`
(`apps/curator/src/lib/usage-tracking.ts`) exist but aren't wired into
`run.ts`. The real hard control is Anthropic's own prepaid-credit
model (the API stops working once the loaded balance runs out — no
risk of silent overspend) and, if ever enabled, Tavily's own
dashboard-level pay-as-you-go cap. `isOverRegionCap()`'s query does
count only `'active'`/`'saturated'` (not `'not_started'`) — fixed
2026-07-17 alongside the batch rollout, since counting `'not_started'`
too would have tripped the cap immediately with 331 such rows now
seeded.

### The ~100-unit list — superseded by the above

Earlier plan, kept for history: ~50 Chilean cities as single units,
plus Gran Santiago/Valparaíso/Concepción split by comuna (~34+6+11)
where a single city-level query would blur together genuinely distinct
neighborhood art scenes — roughly 100 units total. Never built; the
all-346-comuna weekly-batch rollout above replaced it before it shipped.

## Fuentes brillantes (bright sources)

A "fuente brillante" is a URL that reliably lists several real events in
one place — fetched **directly** (plain `fetch`, not via Tavily search)
when due (see cadence below), and excluded from regular Tavily searches
for that domain (via `exclude_domains`) so the search budget isn't spent
re-discovering what's already covered directly.

**Per-source 2-week fetch cadence, independent per source** — until
2026-07-17, every known+detected source was fetched on every single run
with no gating at all. Same shape as `regions`' own `last_run_at` +
28-day "due" check (`apps/curator/src/event-discovery/run.ts`'s
`isDueForRun`), but a 14-day interval and keyed by the source's own `url`
in a standalone `bright_source_fetch_state` table (not a column on
`regions` or `detected_sources` — `KNOWN_SOURCES` is hand-curated in
code, not a DB row, so `url` is the only identity both hand-curated and
auto-detected sources share). Records an *attempt*, not just a success —
`fetchBrightSources` already swallows a single source's own fetch failure
(network error, 404, etc.) and logs it rather than throwing, so there's
no separate success/failure signal left by the time the cadence gets
recorded; retrying a broken source every run wastes just as much time as
retrying a working one. `excludeDomains` (what regular per-unit Tavily
search won't surface) stays based on *every* known bright source
regardless of due-state — a domain shouldn't resurface via Tavily search
just because we happen to not be re-fetching it directly this particular
run.

**Two different exclusion lists feed `excludeDomains`, for two different
reasons** — bright-source domains (above), and, as of 2026-07-19,
`KNOWN_LOW_QUALITY_SOURCE_DOMAINS` (`apps/curator/src/lib/
known-exclusions.ts`): domains we never want content from at all, because
their per-event extraction is unreliable (real case: infobae.com's weekly
agenda-cultura roundup bundles many events from multiple countries into
one tangled page — see the "Location" bullet above for the analogous
Recoleta/Buenos Aires bug this same domain also produced). Both lists get
merged into the one `excludeDomains` array passed to Tavily, so it ideally
never returns either kind of domain in the first place (saves the
credits/tokens of a result we'd discard anyway). But Tavily's own
`exclude_domains` isn't perfectly reliable, so `filterKnownExclusions`
still filters the same low-quality domains from whatever Tavily actually
returns — belt and suspenders, same reasoning already applied to the
Recoleta/Argentina location filter.

**Pagination via `additionalPages`** — some listing pages are big enough
that page 1 alone misses real, current events. Real find (2026-07-17):
arteinformado.com's Chile listing isn't sorted chronologically or by
"vigencia" — it's sorted by whatever their editors most recently added,
so page 1 alone missed a real exhibition ("Sín-tesis", Galería NAC) that
only showed up on page 2. `KnownSource.additionalPages?: string[]` lists
extra URLs whose content (same `extractor`) gets fetched and appended
into the SAME single `RawResult` as the primary page — one logical
source, not one per page, so `mergeBrightSources`'s per-domain dedup and
the run's overall "one bright-sources curate() call" shape stay intact.
Kept deliberately small (arteinformado.com: 2 pages of ~423 total) — the
site's own sort order means later pages increasingly return events that
have *already ended* (a real check: page 5 already had events that ended
~2 months before the check date), so fetching many pages would mostly
waste Haiku input tokens on content that gets filtered out downstream
anyway. A failure fetching an *additional* page is logged and skipped,
not fatal to the source — only the primary page's own failure still
fails the whole source, unchanged from before `additionalPages` existed.

**`type` decides how a source is fetched** (`apps/curator/src/lib/known-sources.ts`):
- `"html"` (default) — a plain page fetch.
- `"json-api"` — a REST call, no HTML involved.

**`extractor` (optional, config-driven) decides how per-event structure
gets pulled out of what was fetched** — a registry
(`apps/curator/src/event-discovery/extractors.ts`) instead of one hardcoded
parser function per site. Adding a new bright source with known structure
means writing a config entry, not new parsing code. Two shapes exist so
far, matching the two kinds of structure real bright sources have shown:

- `articleList` — an HTML listing page where each event lives in its own
  repeating block. uchile.cl's config: a `blockRegex` matching each
  `<article class="mod-cal-result__item">`, plus regexes for the
  title+link, date range, and place *within* that block. Extracts `<img
  src/alt>` pairs *before* stripping tags (a real bug — the original crude
  tag-strip threw away real per-exhibition thumbnails that were sitting
  right in the HTML, fixed by pulling images out first), resolves relative
  image URLs against the page's own origin, and — critically — keeps each
  event's own image and individual page URL paired with *that* event, not
  pooled with every other event on the page. A real bug this fixed: the
  original whole-page-flatten approach lost that pairing entirely, so
  Haiku had to blind-match N images to N events from one pooled list and
  got some wrong (confirmed: 3 of 15 in a real run against uchile.cl).
- `wordpressRestApi` — a WordPress REST endpoint, fields named per-site
  (dotted paths in the config, e.g. `meta.link_al_evento`) since a site's
  custom meta-field names aren't a WordPress standard. Example: Parque
  Cultural Valparaíso's events widget is JS-rendered (invisible to a plain
  `fetch` — confirmed the raw HTML response never contains the widget's
  real content anywhere, even though the browser's DevTools shows it after
  JavaScript runs), but the widget itself calls a clean WordPress REST
  endpoint (`/wp-json/wp/v2/events_list`) found via the browser's Network
  tab — hitting that directly gives real, structured title/image/
  description/date fields per event, no guessing required. One real find
  worth noting: its `hora_de_inicio`/`hora_de_termino` fields are the
  *venue's* daily opening hours, not the actual inauguración time — the
  real opening time, when there is one, is only in the free-text
  description field, so Haiku still needs to read that rather than trust
  the structured hour fields blindly.

**A source with no `extractor` configured** — every auto-detected source
today, since the `detected_sources` table only stores the simple `type`
enum, not a full parser config — falls back to a generic whole-page
flatten for `"html"` sources (tags stripped, `<img src/alt>` pulled out
first, same as before this registry existed), or a clear log-and-skip for
a `"json-api"` source nobody's written a config for yet. Upgrading an
auto-detected source to real structured extraction is a manual step: a
human notices it during the periodic `lastReviewedAt` review and adds an
`extractor` entry for it in `known-sources.ts`.

**Curated once per run, separately from any single unit's search** — not
attached to each unit's own prompt. Real bug found and fixed: when
attached to every unit's prompt, Haiku inconsistently decided whether to
report the bright source's content at all (sometimes reported it fully,
sometimes not at all, run to run) — running it through its own dedicated
curate() call makes its yield deterministic instead of depending on which
unit's call happened to surface it.

**Auto-promotion, not manual-only:** a domain (never a social platform —
`instagram.com`/`facebook.com`/`tiktok.com`/`twitter.com`/`x.com`, shared
by thousands of unrelated accounts — and not already known) that
contributes **2+ "complete" events** in one run — image + title + a start
date within the current month — gets auto-added to the `detected_sources`
Supabase table, merged with the hand-curated `KNOWN_SOURCES` list at the
start of every run (a table, not a local JSON file — GitHub Actions
runners are ephemeral, nothing on disk survives between monthly runs). No
source file gets rewritten by the script; `known-sources.ts` stays the
manually-reviewed list, detection just grows a separate table alongside
it. **`description` is deliberately not required** for "complete" — a
real test against arteinformado.com (a
genuinely rich source, 10 real Chilean exhibitions, 2 within the current
month, all with real images) showed Haiku correctly leaves `description`
null when a source only lists structured facts with no prose per event;
requiring it would have disqualified a legitimately good source.

**Known, accepted limitation:** JS-rendered pages whose real content only
exists after client-side execution are invisible both to a plain `fetch`
and, apparently, to Tavily's own indexing (a real test: Tavily searching
"Valparaíso" never surfaced Parque Cultural's JS-only listing page at all).
No algorithm currently discovers these — a human has to notice the real
content in a browser and point to the underlying source (as happened here,
via DevTools → Network tab → the actual JSON endpoint). Tested and
rejected as a general fix: inferring a "parent listing" URL by truncating
an individual event's URL path — doesn't work reliably (confirmed on this
exact site: neither the naive parent path nor Tavily's own top-scored
result for this domain matched where the real content actually lived).
What *does* work automatically, confirmed with a real search: Tavily
sometimes independently finds a different, genuinely scrapable listing
page for the same domain (e.g. a WordPress category-archive page,
`/events/categories/exposicion/`, whose snippet already showed 2+ distinct
exhibitions) — when that happens, the existing domain-based auto-detection
above picks it up on its own, no new engineering needed. The expectation
going forward: most useful bright sources will keep surfacing this way,
supplemented by occasional manual additions when a human notices something
the pipeline structurally can't see (JS-only pages).

**Finding the next one, deliberately manual, not automated:** every regular
per-unit search result gets logged to `raw_search_results` (title, url,
domain, score) — a 7-day rolling window, pruned automatically at the start
of every run, not a permanent archive. `events` can't serve this purpose:
a listing/aggregator page can show up in every search and, if Tavily's
snippet of it is too thin, never produce even one candidate — so it would
never appear there, even though the page itself might be genuinely rich
(found this exact way: `mnba.gob.cl/cartelera`, added as a bright source
after showing up repeatedly in Santiago searches with a weak yield). The
review itself is ad-hoc SQL against this table (group by domain, look for
ones that keep showing up) followed by manually fetching the page and
testing a candidate `extractor` config — same process used for every
bright source added so far, not a new capability. Deliberately not
automated: an LLM inline-generating an extraction regex from raw HTML
during curation would be expensive (full HTML pages are token-heavy) and,
worse, would ship unvetted — every extractor config in `known-sources.ts`
so far was hand-tested against real data before being trusted with no
human in the loop after that.

### Post-curation enrichment: image and opening time (`lib/page-fetch.ts`)

Real bug (found 2026-07-19, manual review): arteinformado.com's listing
page (`daysRegex` above) only ever gives a date **range** per event ("15
jul de 2026 - 22 ago de 2026"), never the specific opening date+time — that
only exists on each event's own detail page, in a structured "Inauguración
: 15 jul de 2026 / 19 a 21 h." line. The pipeline never fetched that page,
so all 10 approved arteinformado.com events in production had
`opening_datetime = null` — confirmed systemic across every event from
that source, not a one-off Haiku miss.

**Fix, deterministic, zero extra Anthropic/Tavily cost:** `enrichCandidates`
(`lib/page-fetch.ts`) runs once per run, on every *approved* `EventCandidate`
regardless of source (bright source or regular per-unit search) whose
`sourceUrl` is still missing an image, or whose `openingDatetime` is still
null AND whose source domain has an opt-in `openingTimeExtractor` regex
configured (`KnownSource.openingTimeExtractor`, `lib/known-sources.ts` —
sibling to `extractor`, not nested inside it, since the opening time lives
on a *different* page than the listing markup `extractor` describes).
Regex-only against the fetched page's collapsed-whitespace text (`lib/
opening-time.ts`'s `extractOpeningDatetime`) — never sent to Haiku, so this
adds no Anthropic tokens; the only new cost is the HTTP fetch itself.

**One fetch per candidate, not two:** a candidate needing both an image and
an opening time gets exactly one `fetchDetailHtml` call, with both
extraction goals run against the same already-fetched HTML — confirmed via
a test asserting the stub fetch is called exactly once for such a
candidate. Fetched in chunks of `ENRICHMENT_CONCURRENCY = 4` (chunked
`Promise.all` batching, no new dependency) rather than fully sequential or
fully unbounded — a deliberately conservative constant given unknown
per-request latency to arbitrary third-party sites, politeness toward
those sites, and headroom under the 346-comuna weekly batch's 6-hour
GitHub Actions ceiling; revisit once real timing data exists.

**Chile-timezone correctness:** the extracted wall-clock time (e.g. "19:00"
in "Inauguración... / 19 a 21 h.") is converted to an absolute UTC instant
via a two-pass `Intl.DateTimeFormat` offset-correction (`lib/
opening-time.ts`'s `santiagoWallTimeToUtcIso`) — no hardcoded UTC offset,
since Chile's DST rule has changed more than once in recent years.

**Caveat, don't skip when adding a new source's `openingTimeExtractor`:**
the regex must be hand-verified against that source's real detail-page
HTML, not just a plain-text example of the expected phrasing — the real
arteinformado.com markup has a `</span>` and `<br/>` sitting between the
"Inauguración" label and the date, invisible in a plain-text mockup of the
phrase, only caught by fetching the real page and checking.

**Year inference (added 2026-07-20, for uchile.cl):** not every source
publishes a year at all — uchile.cl's root domain phrases the opening as
an invitation, "Los esperamos este miércoles 01 de julio a las 18.00h.",
with no year anywhere on the page (checked meta tags too), since it's a
rolling near-term agenda where the year is implicit. `extractOpeningDatetime`
now accepts an optional `referenceDate` (defaults to the real clock at the
call site) and only infers a year when the regex's `year` capture group is
absent: current year, unless that would place the date more than 60 days
in the past relative to `referenceDate`, in which case next year (handles
a December-published page meaning next January). Sources that do publish
a year (arteinformado.com) are unaffected — this only activates when the
regex config genuinely has no `(?<year>...)` group.

**Same root-cause bug as arteinformado.com, different domain
(found 2026-07-20):** `uchile.cl`'s ROOT domain (not `artes.uchile.cl`,
which already had a dedicated entry) had no known-source config, so an
event from Facultad de Arquitectura y Urbanismo's Galería Micromedios
(never surfaced by the Artes-only `artes.uchile.cl` feed) came in via
regular per-comuna Tavily search, which drops per-event links from a
listing page — Haiku fell back to citing the listing page itself as
`sourceUrl` instead of the event's own detail page. Same fix as
arteinformado.com: a dedicated `articleList` extractor (identical config
to `artes.uchile.cl`'s — confirmed the two domains share the exact same
underlying CMS/markup) resolves each event's real per-event href.

**Date-only confirmations, `opening_time_confirmed` (added 2026-07-20):**
found via manual review — arteinformado.com's "Sín-tesis" confirms an
inauguración date ("Inauguración: 14 jul de 2026") with no time at all, a
genuine editorial gap on that source's own page. Before this, a missing
hour made `extractOpeningDatetime` return `null` entirely, silently
dropping the confirmed date — the event only ever showed as an "expo
actual," never as an "inauguración," even though the venue explicitly
confirmed one. Now `extractOpeningDatetime` returns `{ iso, timeConfirmed
}`: when the regex's `hour` group is absent, `iso` holds midnight
America/Santiago (a real instant, via the same `santiagoWallTimeToUtcIso`
used for real hours) and `timeConfirmed` is `false`. The new
`events.opening_time_confirmed` column (see data-model.md) persists this;
`apps/web`'s `EventCardBase` reads it to show "consulta la hora con el
lugar" instead of a fabricated hour.

**Update (found and fixed 2026-07-21): Haiku's own curation had the same
bug, worse.** The note above ("Haiku's own initial curation is
unaffected... its prompt already requires an explicit hour before it ever
sets `opening_datetime` at all") described the bug, not a safe design —
requiring date AND hour together meant a confirmed date with no reported
hour was discarded entirely, not downgraded to `opening_time_confirmed:
false`. Found via a user question ("si hay una inauguración por qué el
discovery no puede conseguir la hora?"); confirmed via
`curation_reasoning ILIKE` search in production, not assumed — 7 events
whose own `curationReasoning` explicitly stated the inauguración date was
confirmed (e.g. "Inauguración de ExpoArte.Co confirmada en reel de
Instagram del 15 de julio 2026") still had `opening_datetime: null`,
purely because Haiku's prompt gave it no way to report "date yes, hour
no." Fixed by extending the same convention the regex path already used:
`buildSystemPrompt` now tells Haiku to report `openingDatetime` +
`openingTimeConfirmed` as two separate fields — date+hour confirmed →
both real values and `openingTimeConfirmed: true`; date confirmed but no
hour → the date with a "00:00" placeholder hour and
`openingTimeConfirmed: false` (never null just for a missing hour, since
the confirmed date alone is real, useful information); no confirmed
inauguración at all → both null/false, unchanged. `parseCandidates`
reads Haiku's `openingTimeConfirmed` directly now, defaulting to `true`
only if Haiku's output omits it or sends a non-boolean (malformed-output
fallback, not the normal path). The past-event/mismatched-month
hallucination warnings already in the prompt (see above) are unchanged —
this only affects the missing-hour case, not the "is this actually an
inauguración" judgment call the user also asked about.

**Follow-on regression from the above, found and fixed same day
(2026-07-21):** the deterministic post-curation re-fetch (`lib/page-fetch.ts`'s
`processCandidate`/`enrichCandidates`, for the 2 known sources with a
registered `openingTimeExtractor` — arteinformado.com, uchile.cl) used to
gate on `c.openingDatetime === null`, since before this fix that was the
only way a date-only confirmation from Haiku could arrive. Once Haiku
started reporting date-only confirmations as a real `openingDatetime` +
`openingTimeConfirmed: false` (immediately above), that gate stopped
firing for exactly this case — the one it exists for. Concretely: a known
source's detail page that actually states the real inauguración hour
would previously get it recovered via regex re-fetch; after the
`openingTimeConfirmed` change and before this fix, it silently kept
Haiku's "00:00, unconfirmed" placeholder instead, even though the real
hour was one fetch away. Fixed by gating on `!c.openingTimeConfirmed`
instead — covers both the original no-confirmation-at-all case (still
paired with `openingDatetime: null`) and the date-only case, without
needing to check `openingDatetime` at all.

**Deterministic freshness backstop, `lib/post-freshness.ts` (added
2026-07-21):** the user asked whether a post-curation re-fetch could
verify a candidate is genuinely a valid, current inauguración and not an
old post re-surfacing — same underlying concern as the timezone/hour bugs
above, but about the YEAR being wrong rather than the hour being missing.
Investigated by sampling 15 real production `sourceUrl`s currently sitting
at `openingTimeConfirmed: false` (fetched for real, not assumed) before
building anything, per this doc's own established practice of validating
regexes against real pages first. Found **7 of 15 (47%) had a real publish
date that didn't match the month Haiku searched for** — worse than an
earlier, narrower measurement that only checked for an explicit wrong year
inside Haiku's own `curationReasoning` text and concluded (incorrectly)
that the two 2026-07-18 hallucination-guard prompt fixes had already
closed this gap. Two real examples the narrower measurement missed
entirely: "Río Cochrane" (a prensaeventos.cl news article whose own
JSON-LD `datePublished` is 2023-07-12, over 3 years before the July 2026
run that surfaced it) and "Lafken Püllü" (an Instagram post about an April
30, 2026 opening, curated into a July 2026 run — same year, 3 months off).

Two independent publish-date signals, found via the same sampling: (1)
standard `datePublished` (JSON-LD) / `article:published_time` meta —
common across CMS-driven sites, and (2) Instagram's `og:description`
caption byline (`"<user> on <Month> <DD>, <YYYY>:"`), which Instagram
emits instead of the standard tags above. Facebook was checked and
exposes neither via a plain fetch — not covered. `extractPublishedDate`
tries both, returning `null` (never treated as stale) when neither is
present, which is the common case.

`isStalePublishYear` deliberately compares **only the year**, not the
month — the sample showed real, legitimate same-year gaps (an exhibition
announced weeks ahead of its own opening, or still running weeks after
it), and month-level comparison would risk rejecting those without more
data to tune a threshold safely. Every confirmed-stale case in the sample
had a different year from the target run; every legitimate case shared
the target year. The "Lafken Püllü" case above (same year, wrong month)
is a known, **documented, unhandled gap** — revisit with more real
same-year-mismatch data before tightening this rule.

**Year-turn exception (2027-01-02):** on January 1 the bare year comparison
rejected two real January shows announced on December 31. A post from
another year is now stale only if it is also more than 120 days away from
the run; the stale cases in the sample were about 11 months old or more.
The rejection also leaves a `[FILTRO DE CÓDIGO: publicación antigua …]`
marker: before, it was stored with Haiku's approving reason.

Wired into `enrichCandidates`: previously a candidate was only re-fetched
if it needed an image or a known-source opening-time extraction; now
**every approved candidate with a `sourceUrl` is fetched**, since a stale
post can arrive with an image and a confirmed hour just as easily as
without — the freshness check has to run independent of what else needs
enriching. A stale match sets `status: "rejected"` directly in code (same
"belt and suspenders" pattern as the Recoleta foreign-country blocklist
override above), so a stale candidate never reaches `insertCandidates`
regardless of how confident Haiku's own `curationReasoning` was.

**Generic hour recovery, `extractGenericInauguracionHour` (added
2026-07-21):** initially deferred (only 3/6 genuinely valid inauguraciones
in the 15-URL sample had an extractable hour, a 50% hit rate) but revisited
same-day after the freshness backstop above shipped — it fetches the real
page for EVERY approved candidate now regardless, so the network cost this
feature would have added no longer exists, and the user considers a
confirmed hour (not just a confirmed date) core to Caldearte's value.
Zero added Anthropic/Tavily cost either way — purely regex over HTML
already in memory, no extra API calls.

Unlike the 2 known-source configs, this pattern isn't tied to any one
domain's markup — matched against any fetched page — so it needs a safety
net a domain-specific pattern doesn't: the page can mention a date/hour
that has nothing to do with THIS event (a venue's regular opening hours,
a different listed event on the same page). The fix: Haiku already told
us the confirmed DAY and MONTH (just not the hour) — `extractGenericInauguracionHour`
returns whatever day/month/hour it found, and `page-fetch.ts` only trusts
the extracted hour if its day AND month match the date Haiku already
confirmed (`utcIsoToSantiagoDateParts`, opening-time.ts's new inverse of
`santiagoWallTimeToUtcIso`). A mismatch leaves the candidate exactly as it
was — placeholder hour, `openingTimeConfirmed: false` — rather than
attaching an unrelated time. Pattern shape, confirmed against the 2 real
examples in the sample: `"Inauguración: [día,] D de MES[,] HH[:MM]
h/hrs/horas"` (Michel Taverne: "Inauguración: 4 de junio, 19 hrs"; Centex:
"Inauguración: sábado 11 de julio, 12:00 horas").

**"de" made optional (found and fixed 2026-07-21, same day):** ran Event
Discovery manually right after shipping this to check all 4 fixes with
real data. 5 approved candidates landed with a confirmed date and
unconfirmed hour, but the generic extractor recovered 0 — traced it to a
real page (Quilpué, Instagram) whose text read "Inauguración 10 julio
12:00 hrs", no "de" between the day and the month, unlike every example in
the original 15-URL sample (which is why it wasn't caught building this).
Fixed by making "de" optional in the pattern. Same run separately
validated the freshness backstop hard: 17 of the 47 candidates Haiku
itself approved got overridden to `rejected` in code for a real publish
date that didn't match July 2026 — including a 2024 Instagram post
("Casa del Arte", Talca) whose caption read as a perfectly current
"jueves 2 de julio... 19:00 hrs" two years early, and a 2019 utalca.cl
listing page.

**Haiku-set `openingDatetime` timezone bug (found and fixed 2026-07-20):**
found via a user report — a card showed "08:30 hr" for an event whose own
source page said "12:30 hrs" (Factoría Franklin), a suspiciously exact
4-hour gap (America/Santiago is UTC-4). Root cause: `buildSystemPrompt`
asked Haiku for "fecha Y hora exacta" with no format/timezone spec, and
`parseCandidates` wrote Haiku's raw string straight to `opening_datetime`
(a `timestamptz`) with zero conversion — unlike the deterministic regex
path (`lib/opening-time.ts`), which has always correctly converted Chile
wall-clock time to UTC via `santiagoWallTimeToUtcIso`. Whatever timezone
convention Haiku happened to use for its raw string (most likely: local
time with a bare "Z"/no-offset suffix, misread as UTC) silently shifted
every Haiku-set opening hour. Fixed by requiring Haiku to report a plain
"YYYY-MM-DDTHH:mm" (explicitly no "Z", no offset) and having
`parseCandidates` convert it via the newly-exported
`parseLocalDatetimeToUtcIso` (same underlying `santiagoWallTimeToUtcIso`),
mirroring the regex path exactly. A malformed/unparseable string now
degrades to `openingDatetime: null` rather than a silently wrong instant.
Production rows written before this fix may still hold the wrong hour — a
backfill was prepared separately (see the user's own record, not tracked
in this repo) since curator has no production write access via its
tooling here.

**Instagram/Facebook no longer hard-skipped (found and fixed 2026-07-20):**
a product-value audit found ~66% of approved events showing the generic
placeholder instead of a real photo, and traced it to Instagram/Facebook
being ~59% of approved events combined with `fetchDetailHtml` hard-skipping
any social-media `sourceUrl` — a design decision made on the assumption
those pages "need JS/login to render for a plain fetch," never actually
verified. Tested against 9 real production URLs (6 Instagram reels/posts, 3
Facebook posts): a plain fetch, no special headers, no crawler-impersonating
user-agent, reliably returned a working `og:image` for every one — that
assumption held for profile/feed pages, not for individual post/reel
permalinks. `fetchDetailHtml` no longer excludes these domains, so
`enrichCandidates` now recovers an image for them the same way it already
does for every other source. `isSocialMediaUrl` stays exported — still used
by `image-rehost.ts` to know when a recovered `imageUrl` is one of these
signed, short-lived CDN links that needs re-hosting before it rots (see
"Post-curation image re-hosting" below). Same ToS-gray-zone caveat as any
scrape of a site with no official API for this use case — could stop
working without notice if Meta changes markup or tightens bot detection;
not a guaranteed-permanent fix, worth re-verifying if image recovery for
these sources silently drops off in a future run.

### Post-curation image re-hosting (`lib/image-rehost.ts`, added 2026-07-20)

An Instagram/Facebook `imageUrl` — whether it came from Tavily directly or
from the `enrichCandidates` recovery above — is always a signed CDN link
(`scontent.cdninstagram.com`/`fbcdn.net`) that rots within hours to days
(confirmed against real samples: one was already dead a few hours after
capture). `apps/web`'s `resolveCardImage` has always distrusted these
entirely for that reason, always showing the branded placeholder instead.
`insertCandidates` (`event-discovery/run.ts`) now downloads the image at
curation time — while the signed link is still valid — and re-uploads it to
a public `event-images` Supabase Storage bucket
(`supabase/migrations/20260720080000_create_event_images_bucket.sql`),
swapping in the new permanent URL before the row is written. Fails closed
to `null` on any error (bad content-type, oversized body, network/upload
failure) rather than storing a link already known to rot. `resolveCardImage`
now trusts a URL on the same host as `NEXT_PUBLIC_SUPABASE_URL` as a real
photo, while still falling back to the placeholder for a raw, untouched
social CDN link.

**Deliberately scoped, not a full fix**: this only covers events that
already have an `imageUrl` captured (whether via Tavily or the
`enrichCandidates` recovery above) — storage cost was checked before
building (real measured sample sizes 25KB-1.9MB, ~9 re-hostable
Instagram/Facebook events/week at the current batch size project to
roughly 4 years before Supabase Storage's 1GB free tier is reached — no
near-term pressure). Not retroactive: events already approved before this
shipped keep showing their placeholder; the effect only applies going
forward.

**Instagram/Facebook image recovery effectively broken since it shipped,
found and fixed 2026-07-22:** manual review of the 2026-07-22 production
run found only 2 of 29 approved candidates had an image at all — looked
like a bot-blocking issue at first (Instagram's CDN is exactly the kind of
host that blocks datacenter fetches) but wasn't. Root cause:
`extractOgImage`/`extractTwitterImage` (`lib/page-fetch.ts`) captured a
`<meta ... content="...">` attribute's raw HTML value with no entity
decoding — Instagram's CDN URLs are always query-string-heavy (signature
params `oh`/`oe` the CDN needs to authorize the request), and HTML encodes
`&` as `&amp;` inside an attribute value, so every recovered URL came
through with the literal text `&amp;` instead of `&`, corrupting the query
string and losing the signature entirely. Confirmed directly: fetching the
corrupted URL 403s regardless of user-agent or referer; fetching the exact
same URL with `&amp;` decoded back to `&` returns a real JPEG. This bug
predates today — it's been silently starving `image-rehost.ts` of anything
to rehost since Instagram/Facebook detail-page fetching shipped
(2026-07-20), not a regression from this session's other fixes. Fixed with
a small `decodeHtmlEntities` step (`&amp;`, `&quot;`, `&#39;`, `&lt;`,
`&gt;` — only what can plausibly appear inside a URL, not a general
decoder) applied to both extractors' captured value.

## Event Discovery quality audit (2026-07-20)

User-requested audit of a real production run (25 comunas + the `uchile.cl`
bright source, 218 candidates, 90 approved). Four real issues found and
fixed same-day; two more identified but deliberately deferred (see below).

**Fixed:**

- **`isChileanLocation` whitelist drift (`lib/locations.ts`)**: `CHILE_MARKERS`
  was a hand-picked ~100-entry subset, curated once for an earlier, smaller
  rollout list, never kept in sync as `regions` grew to 346 comunas. 14 of
  the 25 comunas in the audited run (Colbún among them) weren't in it at
  all — genuinely Chilean, Haiku-approved events in those comunas got
  force-rejected with `[FILTRO DE CÓDIGO: ubicación no reconocida como
  chilena]`. Fixed by regenerating the comuna portion of the list from a
  full snapshot of `regions` (`select name from regions order by name`,
  346 rows as of 2026-07-20) instead of a hand-maintained subset. Also
  added "Coihaique" (official current spelling) alongside the pre-existing
  "coyhaique" (legacy spelling), covering both. This is a snapshot, not a
  live query — see "Structural gaps, not yet fixed" below for why it can
  still drift again.
- **Duplicate-insertion gap (`lib/event-filters.ts`'s new `normalizeLocation`,
  used by `run.ts`'s `locationDateKey`)**: the same festival (ARTEPUERTO
  2026 / Casaplan, Valparaíso) got inserted 3 times in one run — 3
  different social posts reported the location as "Valparaíso, Chile" vs
  "Valparaíso" vs a venue-prefixed variant, each producing a different
  dedup fingerprint even though `normalizeTitle`-style
  accent/case/whitespace normalization was already applied. Fixed by
  extracting only the first comma-segment (the actual comuna/ciudad,
  per `location`'s own documented meaning) before fingerprinting — a
  trailing ", Chile" or region name is noise that varies source-to-source
  for the same real place.
- **`ART_SCOPE_POLICY` referenced a nonexistent status (`lib/curation-policy.ts`)**:
  told Haiku to use `"pending_review"` for ambiguous artistic-intervention-
  vs-conventional-show calls — but Event Discovery's `status` is strictly
  binary (approved/rejected; see overview.md's "Ambiguous cases... not
  built"). That instruction was unsatisfiable, leaving Haiku with no real
  guidance for the ambiguous case. Likely contributed to two real
  scope-creep approvals found in the same audit ("Conversatorio Quebrada
  Honda", "Catastro Arte Público Constitución" — both literally panel
  talks, approved with reasoning stretching them into "intervención
  artística participativa"). Fixed to say "reject" for the ambiguous case
  instead, matching the default-exclude philosophy the four content axes
  already use, and to explicitly name conversatorios/charlas/mesas
  redondas and generic cultural-heritage days as their own out-of-scope
  category (previously only conventional theater/concerts/dance were
  named explicitly).

**Deliberately not fixed (judgment calls, not bugs):**

- **Institutional-scale festivals classified as visual art** (e.g. "Tianfu
  Festival" — a light-sculpture installation festival, correctly in-scope
  by content even though "Festival" in the title looks concert-adjacent at
  a glance). Confirmed correct on inspection, not touched.

**Also fixed (2026-07-20, same day, as follow-ups):**

- A regression guard for the `CHILE_MARKERS` drift —
  `lib/chile-comunas-snapshot.ts` is a versioned, checked-in snapshot of
  every `regions.name` (346 rows, regenerate by re-running `select name
  from regions order by name;` and pasting the result back in whenever a
  migration adds/renames comunas), and `locations.test.ts` asserts
  `isChileanLocation` covers every name in it. This would have caught the
  Colbún-and-13-others bug before a real run did — but note it's a
  **static snapshot test, not a live query**: this repo has **no CI
  workflow that runs `pnpm test` at all** today (only
  `deploy-migrations.yml` and `event-discovery.yml` exist; the green
  checks on a PR are Vercel's `apps/web` deploy, unrelated to
  `apps/curator`'s test suite) — real production bug found while
  investigating this (2026-07-20): so the test only protects whoever
  happens to run the suite locally, and still needs a human to remember to
  regenerate the snapshot after a `regions` migration. Wiring an actual CI
  test workflow (and/or making this check live-query `regions` instead of
  a snapshot, when Supabase credentials are available — same
  optional-skip pattern already used by `usage-tracking integration`) are
  the natural next steps, not done here.
- **Cross-run fuzzy dedup** (`lib/event-filters.ts`'s new
  `isLikelySameTitle`, used by `run.ts`'s `insertCandidates`): the exact
  `locationDateKey` fingerprint only catches duplicates sharing the exact
  same location AND exact same datetime — two sources reporting the same
  real opening with slightly different exact hours ("19:00" vs "19:30")
  still evaded it even after the location-normalization fix. Added a
  fourth, coarser dedup signal: same normalized location + same calendar
  DAY (not exact time) + title word-overlap (Jaccard) >= 0.6 with at least
  2 shared significant words (generic art-event vocabulary like
  "exposición"/"muestra"/"arte" and bare years are excluded from the word
  sets first, so two genuinely different events don't get merged just for
  sharing generic vocabulary and a comuna). Deliberately conservative on
  both axes (day-level, not a wider date-range tolerance; two-part
  threshold, not Jaccard alone) — a false merge silently drops a real,
  distinct event, which is worse than an occasional missed duplicate.
  Verified against the ARTEPUERTO trio itself: title similarity alone does
  NOT flag any pair of those three real titles (they're genuinely too
  different in wording) — confirming that bug was actually the
  location-string-normalization gap fixed separately, not something title
  similarity could or should have caught.
- **Bare-domain-root `sourceUrl` visibility** (`discover.ts`'s new
  `logBareDomainSourceUrls`): the 2 found (`museoregionalaysen.gob.cl`,
  `culturacopiapo.cl`) are now logged (`[event-discovery] sourceUrl is a
  bare domain root...`) in the workflow's own run logs for manual
  spot-checking — same visibility mechanism `page-fetch.ts`'s own recovery
  logs already use. Still deliberately NOT a hard rejection, for the same
  reason noted originally: some small-comuna cultural centers genuinely
  only have a single-page site where the homepage IS the correct and only
  page, and a blanket path-based heuristic risks false-rejecting those the
  same way the `isChileanLocation` whitelist drift did for real comunas.

**Structural gaps, not yet fixed (candidates for future work):**

- No CI workflow runs `apps/curator`'s test suite at all (see above) —
  worth its own fix, out of scope for this audit.
- Fuzzy dedup (above) is still bounded to a single calendar day and a
  single run's `loadExistingKeys()` snapshot — two sources posting the
  same event more than a day apart (rare, but possible for a slow-to-post
  account) would still both get inserted.

## Manual review follow-up (2026-07-20, same day) — fabricated openingDatetime + MAVI UC

A user manual review of 3 live production events found a more serious
issue than the audit above: **Haiku fabricated `openingDatetime` values
that don't appear anywhere in the source**, not just misread ambiguous
ones. Two unrelated events (both sourced from Instagram, unrelated
comunas) got the exact same fabricated timestamp
(`2026-07-22T23:00:00Z` = 19:00 Chile) — real content: one was a
*registro* (recap, past tense) of a different, already-held inauguración;
the other's real dates ("23 de diciembre al 28 de enero") had nothing to
do with July at all. A third event (MAVI UC's "La llegada de lo blanco")
had a *visita mediada* (guided-tour) date stored as if it were an
inauguración — Haiku's own `curationReasoning` admitted "visita mediada
confirmada," but the field still got written to `opening_datetime`.

**Fixed — prompt hardening (`discover.ts`'s `buildSystemPrompt`):**
`openingDatetime`'s field instruction now explicitly forbids inventing or
"reasonably completing" a date, with the two real failure patterns above
named as negative examples (a past-tense recap post; a real-but-unrelated
date). A new general rule was added for all fields: nothing gets
extracted unless it's literally present in the source text — no
inferring from "similar" events in the same batch.

**Fixed — deterministic backstop for MAVI/UC agenda
(`discover.ts`'s `nullifyOpeningDatetimeForKnownSources`):** regardless of
prompt quality, `openingDatetime` is now force-nulled (not the whole
candidate rejected — the exhibition and its run dates are usually real)
for any candidate whose `sourceUrl` is `mavi.uc.cl` or `uc.cl`/`www.uc.cl`
under `/agenda` — confirmed via manual site investigation (below) that
these domains never publish a real inauguración date.

**Built (2026-07-20, follow-up) — MAVI as a real bright source, via a
separate headless-browser job.** `mavi.uc.cl`'s own exhibition listing
(`/exposiciones-actuales/`) is a client-rendered Next.js app whose data
comes from `api.agenda.uc.cl` (a Strapi API) that returns `403 Forbidden`
to a plain `fetch()` — confirmed unfixable with the curator's normal
fetch-only architecture. Rather than scraping the rendered DOM, a real
Chromium session (Playwright) intercepts the actual JSON response the
page itself receives from that API — richer and far more robust than
regex over rendered HTML, and it already includes everything needed:
title, a full prose description with the real exhibition dates, a direct
S3 image URL, and a slug to build the real per-event
`uc.cl/agenda/actividad/<slug>` URL. The API's own `dates`/`datesBuilder`/
`nextDate` fields are the museum's regular visiting hours (open
Tue-Sun, same shape every week) — confirmed via a real probe against the
live API — and are deliberately never surfaced as a candidate field at
all; real exhibition dates come from the prose description, curated by
Haiku exactly like any other source.

Deliberately scoped to MAVI specifically, not a generic "headless bright
source" framework — only one real case exists today (see
`measure_before_building_infra` in the user's own project conventions);
a second real case would justify generalizing `KnownSource`/`BrightSource`
with a `requiresHeadless` flag, not before.

**Architecture, per the user's own proposed mitigation** (isolates the
timing/fragility cost from the main run entirely):
- `apps/curator/src/lib/mavi-headless.ts` — `fetchMaviActivities()`
  launches headless Chromium, navigates to the listing, intercepts the
  `api.agenda.uc.cl/api/activities` response, and returns clean
  `MaviActivity[]` (title/content/detailUrl/imageUrl/placeName). Never
  throws — a broken API shape or a Playwright launch failure degrades to
  an empty list, same defensive posture as `sources.ts`'s
  `fetchBrightSources`.
- `apps/curator/src/headless-discovery/run.ts` — its own orchestrator,
  **reusing** `event-discovery/discover.ts`'s `curate()` (same hardened
  anti-fabrication prompt, same `nullifyOpeningDatetimeForKnownSources`
  safety net — MAVI's `uc.cl/agenda` sourceUrl triggers it automatically
  even though this path shouldn't need it) and `event-discovery/run.ts`'s
  `insertCandidates`/`loadExistingKeys`/`loadAllRegions` (now exported)
  for dedup/insertion — no curation logic is duplicated, only the fetch
  step differs from the main run.
- `apps/curator/src/headless-index.ts` + the `discover-headless-sources`
  npm script — separate entrypoint.
- `.github/workflows/headless-bright-sources.yml` — separate workflow,
  Sunday ~07:12 UTC (1h after the main run) as of the 2026-08-23
  Monday→Sunday shift — minute moved off :00 the same day (GitHub flags
  the top of every hour as its highest-congestion time; real 19-51min
  delays were observed across every cron in this repo on the first real
  Sunday run), no `TAVILY_API_KEY` (this flow never searches).
  Installs Chromium only in this job, never the main one.
- `lib/notify.ts`'s `HeadlessRunSummary`/`buildHeadlessSubject`/
  `buildHeadlessBody`/`sendHeadlessRunSummaryEmail` — a sibling to
  `RunSummary`'s own functions (same format/recipient/never-throws
  posture), not a forced reuse: this run has no comunas or per-unit
  failures in the same sense, so `RunSummary`'s shape doesn't fit
  cleanly.
- Reuses `bright_source_fetch_state`/`recordBrightSourcesFetched` for
  observability (last-fetched display only, no cadence gate since
  2026-08-24) — MAVI's listing URL is just another row, no new
  table/migration needed.

Why Haiku is still necessary despite the API already giving clean,
complete data (a real question raised while building this): the API
solves fetching, not curation. Two things still genuinely need it: (1)
content-sensitivity curation — MAVI can, in principle, host an exhibition
that needs one of the four axes' tags or exclusion, and skipping Haiku
would mean MAVI-sourced events bypass that check entirely, a real
editorial gap, not a formality; (2) the real exhibition dates live in
free-form Spanish prose (the `content` field), not a clean structured
start/end field — the same kind of parsing Haiku already does reliably
for every other source. Dedup does NOT need Haiku at all — that's
`insertCandidates`'s deterministic dedup, unchanged and reused as-is.

## Manual review follow-up (2026-07-22) — verbatim-quote grounding for date/location

A second round of manual review (after the 2026-07-20 one above) found
that the "NUNCA inventes... cita la frase exacta" prompt instruction —
already in place since 2026-07-20 — didn't stop the same underlying
problem. The user hand-checked 6 real approved candidates from a manual
Event Discovery run and found Haiku fabricating **whole events**, not
just misreading ambiguous dates: specific dates/hours, venue names, even
descriptions, with zero basis in the real source text, while writing a
confident-sounding `curationReasoning`. Real cases, each confirmed by
fetching the actual source directly:

1. **"Columna de @rtorrescultura"**: real caption was only "Columna de
   @rtorrescultura para ARTEPUERTO. Gracias Rafael..." — no date, hour, or
   description of any kind. Curated as "Exposición visual de arte
   plástico (grabadores y esculturas) con inauguración confirmada en
   fecha y hora específicas" — entirely invented.
2. **"CineForo Mariposas Verdes"**: real post was a generic 2025
   year-in-review from a real museum (Museo Juan del Corral), published 5
   months before the target month. Zero mention of "Mariposas Verdes" or
   cinema. Whole event invented.
3. **"Inauguración de arte visual" (Curacautín)**: real article was about
   an exhibition **closing** July 3 in Rancagua — Haiku invented
   "Inauguración: 09 de julio del 2026 a las 19:00 horas" and assigned it
   to the wrong comuna entirely.
4. **"Archivo... (exposición virtual)"**: real name "Archivo del relato
   persistente," published in March, closed March 21 — 4 months before
   the target month. Haiku invented a July inauguración with a specific
   venue.
5. **"Intervención artística de Víctor García Cuevas"**: real post was
   about an exhibition in Jaén, **Spain** ("el refugio antiaéreo de la
   Guerra Civil de Jaén") — Haiku assigned it a Chilean comuna anyway.

A free-text instruction alone isn't a verifiable guardrail — Haiku can
(and did) ignore it while sounding confident. Fixed by making it
verifiable: `EventCandidate` gained `dateQuote`/`locationQuote` — Haiku
must copy the literal source phrase backing `openingDatetime`/`location`,
and a new deterministic filter, `enforceGroundedQuotes` (discover.ts,
chained into `curate()` alongside `applyLocationFilter` and friends),
checks that quote actually appears in the real `block` text Haiku was
given (whitespace/case-normalized substring match — no new API call).
`location` has no nullable fallback, so an ungrounded location rejects
the whole candidate (same severity as `enforceSourceUrlInvariant`);
`openingDatetime` is nullable, so an ungrounded date only nulls that
field, keeping the rest of the candidate (mirrors
`nullifyOpeningDatetimeForKnownSources`'s existing "strip the unreliable
part" approach).

**Deliberately fails closed for now**: a quote that's missing and a quote
that's present-but-not-found get the exact same treatment — this version
doesn't try to distinguish a genuine paraphrase from a fabrication, since
that needs semantic judgment a substring check can't give. Two follow-up
options were discussed and explicitly deferred pending real data: (a) a
second, narrow Haiku call limited to the ambiguous "quote present but not
verbatim" bucket, to rescue legitimate paraphrases without spending on
every approved candidate; (b) reinstating a `pending_review` human
escalation tier (previously decided against 2026-07-19 on "0 genuine
escalations" evidence that predates this finding). Neither is built —
measure the real false-rejection rate from production runs first, same
principle as everywhere else in this doc: ship the cheap deterministic
version, build the expensive one only if data justifies it.

**Cross-result contamination, found and fixed same day (2026-07-22),
first production run after `enforceGroundedQuotes` shipped:** the initial
version checked a candidate's quote against the WHOLE block sent to
Haiku, not just the section for its own result — a unit's search
routinely returns several results in one block, and Haiku could cite REAL
text from a DIFFERENT result and misattribute it to an unrelated
candidate. Two confirmed cases in the very first run: "Instalación País:
Chile 2026" (a plain photography post, no date or venue mentioned at all)
got approved with a fabricated Cerrillos, Santiago venue and a specific
July 9 date/time — text that was real, but belonged to a different result
in the same batch, not this one. "Expo Noah Bliazi" got approved citing
`"La inauguración será este jueves a las 19:30 horas..."` as its
`dateQuote` — a real quote, but from an unrelated Puente Alto post about
164 free community workshops, nothing to do with "Noah Bliazi." Fixed by
splitting `block` into per-result sections (mirroring `buildBlock`'s own
`### title\nurl\ncontent` format) and checking each candidate's quotes
only against its own `sourceUrl`'s section — falls back to the whole
block only when a candidate's `sourceUrl` doesn't match any section header
exactly (an aggregator/listing URL, or a URL Haiku composed slightly
differently), so a lookup miss degrades to the previous coarser check
rather than over-rejecting.

**`null` location crashing whole units, found 2026-07-22 (predates the
grounding fix above — confirmed present in the run before it too):** 6 of
25 units in a production run failed with `Cannot read properties of null
(reading 'split')`. Root cause: `insertCandidates` (`run.ts`) computes a
dedup key (`locationDateKey`/`normalizeLocation`, `lib/event-filters.ts`)
and a region match (`matchRegionId`, `lib/locations.ts`) for **every**
candidate in the batch, not just approved ones — a *rejected* candidate
can legitimately have a null `location` (Haiku doesn't always bother
filling it in for an event it's discarding), and neither function guarded
against that, unlike `isChileanLocation` in the same file, which already
had this exact fix from an earlier incident (2026-07-17). One bad
candidate crashed the whole unit's try/catch in `run.ts`, same blast
radius as the sourceUrl/date crashes documented elsewhere in this doc.
Fixed by making both functions null-safe (`| null | undefined` in the
signature, empty string / `null` fallback) — same pattern, not a new one.

**Day-level freshness + date-completeness backstops, added 2026-07-22:**
the user manually audited all 24 candidates approved in the clean-slate
run above and found two more systemic gaps, unrelated to grounding:

1. **`isCurrentOrUpcoming` was month-level, not day-level** (see its own
   doc comment) — an event whose run ended 11+ days ago still passed
   because the search month itself hadn't changed yet. Real examples: an
   exhibition closed January 12, another closed February 6, a "José
   Venturelli" inauguración whose exhibition closed July 11 (11 days
   stale relative to the July 22 run) — all still shown as current.
   Tightened to compare calendar day against `now`, not month. Real
   month-level behavior it does NOT change: an event opening next month,
   found incidentally, still counts as valid — only the "already fully
   over" case got stricter.
2. **New `enforceDateCompleteness` filter**: an approved candidate with
   no confirmed `openingDatetime` AND no complete `runStartDate`+
   `runEndDate` pair has nothing to place it on a calendar. Real case:
   "Salón de Julio 2026," approved with `curationReasoning` itself
   admitting "sin fecha específica confirmada de apertura" and no run
   dates either — a genuinely empty date picture that still got shown.
   An inauguración only needs a confirmed date (the hour can stay
   unconfirmed, per the 2026-07-21 `openingTimeConfirmed` work above);
   an expo with no inauguración needs both ends of its run, not just one.

Both are pure code, no prompt change, chained into `curate()` alongside
the other backstops.

**Known, not fixed here — flagged as a separate, later task:** the same
audit found several approved candidates violating scope rules the prompt
*already* states explicitly (a call-for-submissions/convocatoria, a
non-art "Lego"-style winter activity, a municipal workshops post, a
school "semana de las artes" activity) — a prompt-adherence gap, not a
grounding or date-completeness gap. Revisit with concrete negative
examples from these real cases, same technique as the grounding section
above, once there's a next round scheduled for it.

**Scope-classification prompt tuning, added 2026-07-22 (same-day
follow-up to the note above):** this can't be fixed with a deterministic
code backstop the way grounding/freshness/completeness were — there's no
verifiable fact to check, it's a judgment call about what kind of
activity a post describes. Fixed the only way available: added the 4 real
cases as concrete negative examples directly in `buildSystemPrompt`'s
existing "Excluye también, explícitamente" section (`discover.ts`), next
to where the convocatorias/talleres exclusions they violate already
lived — same technique as every other "found a real case, cite it in the
prompt" fix in this doc.

- Convocatorias: "¡Últimos días para postular a Confluencias!...
  completa el formulario, envía tu portafolio..." got approved as a
  current exhibition despite being a literal call for submissions, even
  though its own title said "exposición colectiva."
- Talleres: a post about "164 talleres gratuitos" from a municipality got
  approved as a specific exhibition's inauguración — the real content
  never described any exhibition at all.
- New category, not previously covered: recreational/commercial
  activities using art-adjacent language that aren't visual art — "Brick
  Fest 2026" (a Lego-brick building activity for winter vacation) got
  approved as a visual-art exhibition.
- School/institutional activities with an art-themed name that aren't
  themselves a specific exhibition/intervention — a school's "semana de
  las artes" got approved as an inauguración; it's a themed week of
  activities, the same class of mistake `ART_SCOPE_POLICY`'s existing
  "generic cultural/heritage days" clause already covers for
  municipal-level events, just not yet illustrated for a school context.

Deliberately did NOT touch `ART_SCOPE_POLICY`/`lib/curation-policy.ts` —
those mirror `docs/overview.md` verbatim (per their own doc comments),
and the convocatorias/talleres exclusions these new examples reinforce
already live directly in `discover.ts`'s own prompt text, not in the
shared policy constants — same split as before this change, not a new
one. Left this PR unmerged for review (same as the grounding PR, #100)
since it changes the curation prompt, even though it doesn't touch
`docs/curation-policy.md` itself.

**Prompt-only fix proved unreliable, escalated to a deterministic filter
the same day (2026-07-22):** re-ran Event Discovery on a clean slate with
the scope-classification examples above already merged. "CONFLUENCIAS
II" — the exact same Instagram post used as the convocatoria negative
example — was approved again, on the very next run, with the real
"¡Últimos días para postular... completa el formulario, envía tu
portafolio" text still sitting right there in its own section of the
block Haiku received. A free-text example is a suggestion Haiku can
still ignore, same lesson as "NUNCA inventes" alone not stopping
fabrication. Escalated with `rejectConvocatorias`/`looksLikeConvocatoria`
(`discover.ts`) — a deterministic keyword check, same "belt and
suspenders" pattern as the Recoleta location override: requires a call-
to-action phrase (`postular`/`postulaciones`/`convocatoria abierta`/
`llamado a artistas`) together with a companion term
(`formulario`/`portafolio`/`bases de la convocatoria`/`plazo... postula`)
in the SAME phrase's vicinity — deliberately not just "postular" alone,
to avoid false-rejecting a real exhibition that merely mentions having
come out of a past convocatoria retrospectively (e.g. "obra seleccionada
en la convocatoria 2025, ahora en exhibición"). Checked against each
candidate's own result section only (reuses `enforceGroundedQuotes`'s
`splitBlockByUrl`), same cross-contamination guard. Self-mergeable — pure
code, no prompt change, same category as the grounding/freshness/
completeness backstops (#101-103), not the prompt-text PRs (#100, #104).

The original design below — a precalculated global population/distance
ranking with automatic expansion on saturation — predates the decision to
use a fixed, hand-curated ~100-unit list (see above) and simplified
monthly-only cadence. It is **not in active use** and won't be built out;
kept here only so the reasoning (particularly the big-city bias problem)
isn't lost if a future automatic-expansion need re-emerges at a much larger
scale than currently planned.

The core problem it solved: a naive `population / distance^k` ranking lets
a big, distant city permanently "jump the queue" ahead of a small town,
which — left uncorrected — would have produced exactly the outcome the
curation policy argues against (implying "art only happens in big cities").
The fix, if ever revived, was a log-compressed score
(`log(population) / distance^k`) plus a diversity quota guaranteeing every
Nth expansion pulls from a low-population queue regardless of raw score.

North Korea remains excluded outright regardless of any ranking (OFAC
sanctions; all of the project's infrastructure — GitHub, Vercel, Supabase,
Anthropic — is US-based). Russia and China have no such sanctions issue but
are expected to perform poorly under Tavily too (weak coverage of Russian/
Chinese-language sources, national firewalls) — not a decision that needs
making until they'd actually come up in a real expansion, which isn't
planned right now anyway.

## Audit-trail simplification: rejected candidates no longer stored (2026-07-23)

**`insertCandidates` now only processes approved candidates —
rejected candidates are no longer written to `events` at all.**
Storing rejected candidates "for audit" was the original intent, but
that auditing never actually happened in the 3+ days of production runs
this session covered (every real audit found this session focused on
approved-but-wrong candidates, never on rejected-but-actually-valid
ones) — and it was the direct cause of the `location: null` crash fixed
earlier today (PR #101): `insertCandidates` ran dedup/region-match code
against every candidate regardless of status, and a rejected candidate
can legitimately have a null `location` Haiku never bothered filling in.
A rejected candidate now just gets a `console.log` line (title +
`curationReasoning`) — visible in the run's own GitHub Actions logs, zero
additional cost (log output isn't separately billed; well within
GitHub's default retention). Consequence: full-run audits of rejected
candidates (like this session's several manual reviews) now need to
happen from the workflow's own logs, not a SQL query — logs are pruned by
GitHub's own retention window, not this project's ~1-year event
retention.

**Known, not fixed here:** `run.test.ts`'s integration fixtures
(`unitCandidates`/`brightCandidates`) were never updated for the
`dateQuote`/`locationQuote` grounding fields added earlier today
(PR #100) — they'd fail grounding if actually run against local Supabase
(this file requires `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`, so it's
been silently skipped all session, not actually exercised). Fixing it
properly needs the stubbed search content reworked so each fixture's
claimed quotes are literally present in what `searchUnitFn` returns, not
just a placeholder `content: "c"` — flagged as a separate follow-up, not
done as a tangent to today's other changes.

## System prompt trimmed for token cost (2026-07-23)

Measured the prompt directly rather than estimating: **~4,194 → ~3,877
tokens**. After a day of adding real production negative examples
(grounding, convocatorias, scope classification — see the sections
above), the prompt grew large enough to actually cross Haiku's
2048-token minimum cacheable-prefix threshold, which had been a
documented no-op until now. Reviewed each addition for whether it still
needed to be prose Haiku has to be convinced by, versus something a
deterministic code filter already verifies regardless of what the prompt
says:
- The 5 narrated grounding case studies collapsed into one short
  paragraph — `enforceGroundedQuotes` verifies every `dateQuote`/
  `locationQuote` in code now, so the prompt doesn't need to work as hard
  to "convince" Haiku case-by-case; it just needs the rule stated once.
- The convocatoria exclusion's inline example (Confluencias) shortened
  the same way, since `rejectConvocatorias` now backstops it in code too.
- Left the talleres/Brick-Fest/"semana de las artes" examples untouched
  — those 3 categories have **no** code backstop yet, so the prompt is
  still the only defense for them.

Left unmerged for review, same as every other prompt-text change this
session (#100, #104) — even a pure trim changes what Haiku actually sees.

## Manual audit follow-up (2026-07-23) — comuna grounding + Tavily chunk size

First production run after emptying `events` and resetting the weekly
batch (25 comunas, $2.53 total: $1.33 Anthropic + $1.20 Tavily; prompt
caching engaged for real this time — 100k cache-read tokens out of
~1.03M input). Manual audit of all 13 approved events found:

- **Confluencias: El Arte de Crear y Ser Visibles** — the exact event
  that motivated the original convocatoria fix (#104/#105) got approved
  again, with two separate real bugs:
  - **Convocatoria language never reached Haiku or the code filter.**
    `rejectConvocatorias` runs on the same `block` text Haiku sees — it
    can't reject a sentence that was never in its input. Root cause:
    Tavily was configured with `chunks_per_source: 1`, returning only
    one text chunk per source; a long Instagram caption's "La
    convocatoria estará abierta hasta el..." sentence likely fell
    outside that chunk. Confirmed against Tavily's own docs that credit
    cost is determined solely by `search_depth`, not `chunks_per_source`
    or `max_results` — raising it is free in Tavily credits, the only
    real cost is more input tokens sent to Haiku. Bumped
    `chunks_per_source: 1 → 2` in `lib/tavily.ts`; measuring the actual
    Haiku token delta on the next real run rather than guessing further.
  - **Wrong comuna (Antofagasta instead of the real Arica).** The same
    event surfaced under two different comuna searches in one run — in
    one, Haiku correctly hedged that the source ("Casa Cultural
    Yanulaque") was from Arica-associated accounts and it was rejected;
    in the other, `location` was just set to whatever comuna was being
    searched (Antofagasta), with no citation supporting it.
    `enforceGroundedQuotes` didn't catch this because
    `buildSystemPrompt`'s own `locationQuote` instructions allow citing
    just a venue/account name when the source doesn't spell out a comuna
    explicitly — that citation was real and grounded, but the comuna
    Haiku then wrote into `location` was never itself part of it. A
    second, less severe repro of the same bug: "Exposición DESOLACIÓN"
    tagged as Valdivia when the source was really Puerto Montt. 3 of 13
    approved events (~23%) had this exact failure mode.

    Fixed with a new deterministic filter, `enforceLocationMatchesQuote`
    (`discover.ts`), chained right after `applyLocationFilter`: the
    comuna text in `location` must itself be a substring of the
    candidate's own `locationQuote` (accent/case/whitespace-insensitive)
    — otherwise the candidate is rejected. Still allows the legitimate
    account-name case the prompt permits (an account like
    "culturaquilpue" already contains the comuna's own text), it only
    catches a comuna asserted with zero textual support at all. Also
    reinforced `buildSystemPrompt` itself with an explicit instruction
    not to default `location` to the searched comuna, plus this real
    case as a named example — same "prompt AND code, not prompt alone"
    treatment as every other grounding fix this session.

- **Two IG-sourced approved events had `image_url: null`** (previously
  captured successfully for similar posts) — consistent with Instagram's
  already-documented fetch flakiness (see the 2026-07-20/07-22 image-fix
  entries above), not an obviously new regression: 3 of 4 IG-sourced
  approved events this run had no image, 1 succeeded, same intermittent
  pattern as before. Not fixed here.

- **Duplicate-looking title, not an actual duplicate.** "Exposición
  Colectiva SalaFEM2026" appeared rejected under several different
  comuna searches (Renca, Villa Alemana, Vitacura, Viña del Mar, Arauco)
  in the run's logs before being correctly approved once, from San
  Felipe's own search — deduplication worked as intended; the repeated
  title in the logs is expected, not a bug.

- Real Anthropic cost for this run reportedly came in ~$1 higher than
  this doc's own `estimateCostUsd`-based estimate ($1.33) — worth
  reconciling against the Anthropic console's real invoice next time it's
  convenient; not re-derived here since only the user has access to the
  actual billing dashboard.

## Test run on the fix branch + runStartDate/runEndDate grounding (2026-07-23)

Ran Event Discovery again directly on the `fix-comuna-grounding` branch
(via `workflow_dispatch --ref`, without merging) to validate the fixes
above before merging. Real cost: **$2.39** ($1.19 Anthropic + $1.20
Tavily, 24 units) — in line with the previous run, not the blowup a
naive doubling of `chunks_per_source` might suggest. Not a clean
before/after comparison though — the weekly batch rotated to a different
25 comunas with less available content overall (954 Tavily results vs.
1,025), so the two variables (chunks_per_source, comuna set) are
confounded. `enforceLocationMatchesQuote` fired 13 times in this run,
confirming it catches the real pattern (e.g. "Limache y Los Andes
unidos por el arte" recurring with `location` set to Cerrillos — the
comuna being searched, not Limache, the real one — same failure shape
as Confluencias).

Manual audit of this run's 4 newly-approved events found the exact same
fabrication problem as the 2026-07-22 grounding fix, just on a pair of
fields that fix never covered:

- **"Pinacoteca Municipal - Exposición"** — the real source said the
  exhibition closed 2026-05-22; stored with `runEndDate: 2026-07-24`,
  making an already-closed exhibition look currently open.
- **"El Despertar de los Sentidos"** — the real source gives no end date
  at all; stored with a specific `runEndDate` anyway.
- **"Río Simpson Tejido"** — real start date 2026-05-07; stored as
  `runStartDate: 2026-07-01`.
- **"Expo Julio 2026"** — dates the user couldn't find in the post text;
  plausibly grounded in an image description instead (see below), not
  confirmed either way since raw search content isn't persisted.

3 of 4 (75%) had a fabricated run-date field. Root cause: `dateQuote`
(2026-07-22) only ever covered `openingDatetime` — `runStartDate`/
`runEndDate` had zero grounding check, so this was the same failure
mode the original fix addressed, just on fields it never touched.

Fixed by extending the same pattern: two new fields,
`runStartDateQuote`/`runEndDateQuote` (`EventCandidate`, `discover.ts`),
with `buildSystemPrompt` instructed to cite them the same way as
`dateQuote`. `enforceGroundedQuotes` now nulls `runStartDate`/
`runEndDate` independently (each only nulled if ITS OWN quote fails
grounding — an ungrounded end date doesn't discard a grounded start
date), same "keep the rest of the candidate, drop only the unverifiable
part" treatment `dateQuote` already used for `openingDatetime`. Composes
for free with the existing `enforceDateCompleteness` filter downstream:
a candidate that loses both run dates and has no confirmed
`openingDatetime` either now gets rejected there, same as if Haiku had
reported no dates at all.

Confirmed along the way (answering a user question): `buildBlock`
appends each candidate image's Tavily-generated description to the
block Haiku sees (`formatImages`, `discover.ts`) — a real, legitimate
route for a flyer's on-image date text to reach Haiku even when it's
absent from the post's own caption, which a human skimming just the
caption wouldn't see. Not something the new quote fields distinguish
from a fabrication — a fabricated date could equally cite fake "image
description" text — but it does mean "the user can't find the date in
the text" isn't proof of fabrication on its own.

System prompt now measures **~4,334 tokens** (up from ~4,117 after the
comuna-grounding reinforcement, ~3,877 after the #107 trim) — still well
above the 2048-token cache threshold.

## Event Crawler (retired)

An earlier pipeline walked a known `venues` table with Claude Haiku, looking
for new opening announcements at each venue's page. It's been fully removed
from the code and schema — Event Discovery (above) is the only
event-sourcing pipeline now, and it never produces or matches venues. See
git history (`apps/curator/src/event-crawler/`, deleted) for the retired
implementation if it's ever needed for reference.

### No email approval flow yet (not worth building on current evidence)

**Decided:** ambiguous events would land with `events.curation_status =
'pending_review'` and no email — resolved manually in Supabase. The original
design called for an email with two approve/reject buttons (Supabase Edge
Function + one-time token). The original blocker (Resend's paid plan needed
to add `caldearte.com` as a sending domain) is gone — `caldearte.com` is
verified in Resend as of the production launch (2026-07-17/18), used by the
`/contacto` form. But that no longer matters in practice: Event Discovery's
curation call is binary (`approved`/`rejected` only, see
curation-policy.md#human-escalation-for-general-ambiguity-not-currently-implemented) — nothing in
production sets `pending_review` today, and real data (271 events as of
2026-07-18, 0 genuine escalations) shows Haiku's binary call isn't leaving
anything genuinely ambiguous. Parked, not an active line item — see
[roadmap.md](roadmap.md)'s Phase 1a.

### Run-summary email (built, 2026-07-19 — separate from the parked flow above)

**Superseded 2026-08-26 by the daily digest** (see its own section below) —
each pipeline's own `send*RunSummaryEmail` call is now a no-op by default
(`event-discovery`/`headless-discovery`/`instagram-discovery`/
`google-alerts-discovery`'s `run.ts` files all pass an `async () => {}`
fallback instead), only still wired up as a dependency-injection seam for
tests that assert on the built `RunSummary`'s own contents. The
`RunSummary`/`buildSubject`/`buildBody`/`buildHtmlBody` machinery described
below is unchanged and still runs every time — `recordRunSummary` still
persists it to `discovery_run_summaries` exactly as before — only the
SENDING of 4 separate emails per day stopped. Real reason: a day when
multiple pipelines fire (e.g. Sunday, all 4) used to arrive as 4 separate
emails; Daniel asked for one consolidated email instead.

Not to be confused with the still-parked approve/reject flow above: after
every run, `apps/curator/src/lib/notify.ts`'s `sendRunSummaryEmail` sends a
report to the project owner — comunas consultadas (including any that
failed and stay due for retry), fuentes brillantes fetched, candidate counts
(approved/rejected by Haiku's curation call, vs. actually inserted — kept as
separate numbers since a candidate can be approved by curation but still
filtered out as stale or a cross-run duplicate before insert), a
`mediumType` breakdown, and an estimated cost for the run. Reuses the
`caldearte.com` domain already verified for `/contacto`, and a separate
`RESEND_API_KEY` GitHub Actions secret (not the same store as `apps/web`'s
Vercel env var of the same name).

**Per-event table (added 2026-07-24):** every `curate()`/
`curateBrightSourceItems()` call's candidates — approved AND rejected — get
mapped to a lean `CandidateSummary` (title, status, location/placeName,
dates, `curationReasoning`, sourceUrl) and grouped into `RunSummary`/
`HeadlessRunSummary`'s `eventGroups: EventGroup[]`, one group per comuna
searched or bright source fetched. `buildHtmlBody`/`buildHeadlessHtmlBody`
render this as one table per group (title links to `sourceUrl`,
`curationReasoning` visible per row) — the point is auditing Haiku's actual
per-event judgment (or a `[FILTRO DE CÓDIGO]`-prefixed code-level rejection,
e.g. the sourceUrl invariant or a stale-year filter) straight from the
email, without pulling GitHub Actions logs. The email is sent as both
`html` and `text` (Resend requires at least one; both are set so a
text-only client still gets the full per-event list, not just a pointer to
the HTML version) — `buildBody`/`buildHeadlessBody`'s plain-text tail now
also lists every candidate, grouped and prefixed `[OK]`/`[RECHAZADO]`.

**Adds no measurable cost:** every figure comes from data the run already
computes — the `usage` object each `curate()` call already returns (cost,
via `estimateCostUsd`, re-run locally with no new API call) and the
`credits` each `searchUnitFn` call already returns (Tavily spend estimate,
at the pay-as-you-go rate of $0.008/credit). The only new cost is one
Resend send per weekly run — negligible against its 100/day free tier.
Ancillary by design (wrapped so a failure building or sending it can never
fail an otherwise-successful run, same posture as `pruneOldRawSearchResults`/
`persistNewBrightSources`) — and it no-ops with a warning, not an error, if
`RESEND_API_KEY` isn't set.

**Ambiguous "✅ Aprobado" badge fixed (2026-08-10, found via the same audit
below):** a candidate approved by curation but then dropped before insert
(stale, or a cross-run duplicate) still showed a plain "✅ Aprobado" badge
in the per-event table — indistinguishable, at a glance, from one that
actually landed on the live site. `CandidateSummary` gained a real
`outcome: "inserted" | "duplicate_skipped" | "replaced" | "escalated" |
"expired" | null` (the same outcome `insertCandidates`/`resolveAndInsertCandidates`
already track internally, now threaded through to the email), and the
badge reads that outcome instead of just `status` — "✅ Aprobado y
agregado" vs. "✅ Aprobado (ya existía)" etc., so the email actually
answers "did this reach the site" without cross-referencing the database.

---

## Daily digest email (built, 2026-08-26)

Consolidates whatever ran today into ONE email, replacing the 4 separate
per-pipeline emails above (now no-ops — see that section's own "Superseded"
note). Real motivation: Sunday alone used to fire all 4 pipelines, arriving
as 4 separate emails.

A dedicated workflow (`.github/workflows/daily-digest.yml`, cron `30 10 * *
*`, well after every possible discovery cron for that day — event_discovery
~06:07 UTC, headless ~07:12 UTC, Instagram ~08:17 UTC Sun+Wed, Google
Alerts ~09:22 UTC Sundays only) runs `apps/curator/src/daily-digest/run.ts`,
which:

1. Computes "today" as a Santiago calendar date (`santiagoDayBoundsUtc`,
   same "treat the local date as if it were UTC" approximation
   `social-publish/run.ts`'s own `weekBoundsInSantiago` already uses).
2. Reads every `discovery_run_summaries` row with `started_at` inside that
   window — each row's `raw_summary` jsonb already has the full
   `candidates`/`eventGroups` detail (persisted since 2026-08-17, see the
   Run-summary email section above), so no extra queries are needed per
   pipeline.
3. **If zero rows, skips sending entirely** — the Sun-Wed-for-web-and-
   headless-and-Instagram/Sun-only-for-Google-Alerts cadence (see "Dual
   cadence" below) means not every pipeline fires every day.
4. Computes a real cost picture: today's Anthropic spend (`api_usage_log`)
   and today's Apify spend (`platform_cost_snapshots`), plus the same two
   figures to date — **Anthropic month-to-date, Apify cycle-to-date; these
   are different windows and are labelled apart on purpose** (see "Apify's
   billing cycle is an anniversary" below) — each split into
   free-tier-covered vs. real (billed) via `lib/apify-cost-split.ts`'s
   `splitApifyFreeTier`, a deliberate small duplicate of
   `apps/web/src/lib/apifyCostSplit.ts`'s own logic (curator and web are
   separate deployable packages, not sharing code), reusing the same `$5`
   `APIFY_FREE_TIER_USD` constant. Shown against
   `system_config.monthly_budget_usd` (Anthropic-only budget, same as every
   other email already using this key — Apify's free tier is reported
   separately, never folded into the same ceiling number).

**Apify's billing cycle is an anniversary, not the calendar month
(2026-09-06).** Apify resets the $5 free tier on the account's billing
anniversary — the **13th** — not the 1st. Both this digest and
`/admin/costos` originally summed from the 1st of the calendar month, an
approximation that became a real production bug: from 2026-09-01 they
reported ~$0.007 of usage and printed *"$4.99 disponibles"* every single
day, while Apify had in fact been refusing every Actor run since
2026-08-30 and Instagram discovery had been dark for a week. Fixed by
`apify-cost-split.ts`'s `APIFY_CYCLE_ANCHOR_DAY` (13) and its
`apifyCycleStart(now)` helper, which both the digest query and the admin
page now window on; `splitApifyFreeTier` likewise resets its running
total per cycle rather than per calendar month. The anchor is hardcoded
rather than stored — it's a fixed property of the account that only moves
if the plan changes — and `apify-usage-snapshot/run.ts` checks it against
Apify's own response on every run (the API returns only the current
cycle's days, so its earliest day IS the cycle start) and logs a loud
warning if they ever disagree. Both status lines now name the actual
reset date instead of a vague "el próximo ciclo".
5. Sends one email (`lib/daily-digest.ts`'s `sendDailyDigestEmail`) with:
   a per-pipeline results table, the cost section above, and a full
   per-event detail section at the end (reuses `notify.ts`'s own
   `buildEventGroupsText`/`buildEventGroupsHtml` — the exact same rendering
   the individual emails used to have, just grouped under each pipeline's
   own heading instead of one email per pipeline).

Same ancillary posture as every other curator email: never throws, no-ops
with a warning if `RESEND_API_KEY` isn't set.

**Real crash, 2026-08-30 (PR #454):** `escapeHtml` (`lib/notify.ts`) didn't
tolerate a `null` `location` on a `CandidateSummary` — typed as `string`
but not actually guaranteed non-null at runtime (a bright-source item with
no `fixedLocation` and a caption Haiku couldn't place produces exactly
this). Took down both `daily-digest.yml` and `weekly-newsletter.yml`
outright the same day (both call `buildEventGroupsHtml`/the digest HTML
builder, which both call `escapeHtml`). Fixed by making `escapeHtml`
accept `string | null | undefined` and return `""` for null/undefined
instead of throwing.

---

## bright_sources_only manual mode (2026-07-23)

A "just run bright sources" request kept triggering a full run anyway —
`discover-events` has no way to opt out of the next `weekly_batch_size`
due comunas, so a manual bright-sources check/refresh always spent real
Tavily/Haiku cost on a comuna batch nobody asked for.

Added `RunDeps.brightSourcesOnly` (`run.ts`): skips `getUnitsDueForRun`
and the comuna loop entirely (`units = []`) — bright sources themselves
always run regardless (no cadence gate since 2026-08-24, see "Dual
cadence" below), this flag only removes the comuna batch as a side
effect of checking. Wired through `index.ts` (`BRIGHT_SOURCES_ONLY` env
var) and `event-discovery.yml`'s `workflow_dispatch` as a boolean input
— tick it on a manual run to skip the comuna batch.

To force-refresh bright sources regardless of their own cadence (e.g.
right after adding a new one to `known-sources.ts`), still reset
`bright_source_fetch_state` directly first, same as before — this mode
only removes the comuna-batch side effect, it doesn't add a "force"
knob for bright sources themselves.

**Found along the way:** running this suite against local Supabase for
real (previously silently skipped all session — no `SUPABASE_URL`/
`SUPABASE_SERVICE_ROLE_KEY` set) surfaced that `event-discovery/
run.test.ts` and `headless-discovery/run.test.ts`'s fixtures were never
updated for the 2026-07-22/07-23 grounding fields (`dateQuote`/
`locationQuote`/`runStartDateQuote`/`runEndDateQuote`), plus two
fixtures asserting behavior a later policy change (`enforceDateCompleteness`,
`prune_expired_events`'s approved-events carve-out) had already
superseded — 5 failing tests total, none related to bright-sources-only
itself, all now fixed. Full suite (213 tests) passes clean against real
local Supabase for the first time this session.

## Bright-sources pass crash isolation (2026-07-23)

Real production crash, found testing the mode above with all 8 known
bright sources forced due at once: the single `curate()` call over every
due bright source combined (much larger than any one comuna's block) got
a response truncated mid-JSON by Haiku's own `max_tokens` ceiling.
`parseCandidates`'s throw was never caught — it killed the entire GitHub
Actions run, *after* the comuna batch (25 units) had already succeeded
and spent its own real cost (~$1.10 Anthropic + ~$1.20 Tavily,
confirmed via `api_usage_log`). The bright-sources call's own real cost
was lost too — `recordUsage` only runs on `curate()`'s successful
return, never reached.

The per-unit comuna loop already isolates a bad unit this same way
(2026-07-17) — this was the identical failure shape one level up, on
the one call that combines every bright source into a single block.

Fixed at the root: `curate()` (`discover.ts`) now catches a
`parseCandidates` failure and returns `{ candidates: [], usage }`
instead of throwing — the real usage from the API response is captured
before the parse attempt, so a truncated/malformed response still gets
its cost recorded, it just contributes zero candidates. Also wrapped
the bright-sources block in `run.ts` in the same try/catch the per-unit
loop already has, as defense-in-depth for anything else in that block
(`enrichCandidates`, `insertCandidates`) — not just the parse failure
`curate()` itself now handles.

**Follow-up, same day:** verified the fix in production (`workflow_dispatch`
with `bright_sources_only: true`, all 7 due sources at once) — the run
completed successfully instead of crashing, confirming the isolation
worked. But it also showed the underlying data-loss problem was still
there: the SAME combined block truncated again (arteinformado.com's own
multi-page content alone is sizeable), and because it was still one
`curate()` call over every due source, the truncation lost every due
source's candidates for that run, not just the oversized one's — 0
events inserted despite spending real cost ($0.10, `output_tokens:
16000` hitting the ceiling exactly). Fixed by splitting into one
`curate()` call per bright source (`run.ts`), mirroring the per-unit
comuna loop exactly: each source gets the full `max_tokens` budget to
itself, and a per-source `try/catch` means one truncated/oversized
source only loses its own candidates, not every other due source's.

## Dual cadence: comuna coverage monthly, bright sources weekly (2026-07-23)

Strategy decision, after seeing bright sources deliver 9 clean, real
events for $0.15 total in one run — a much better quality-to-cost ratio
than the broad comuna sweep (Tavily search across social media, noisier,
not necessarily official art venues). Deliberate rebalancing, not a cost
cut: run comuna coverage at a slower, smaller pace, and lean harder on
bright sources (curated, official-venue listings) for the bulk of new
events.

**Superseded 2026-08-23** — see this file's own top note: the monthly
full-run cron described below was removed entirely (comuna search never
produced a single live event, months of runs), and the weekly cron moved
Monday → Sunday. Left as-is below for the historical record of the
original dual-cadence reasoning, which still applies to the bright-only
cron that remains.

`event-discovery.yml`'s single cron became two, same workflow/job,
distinguished at runtime via `github.event.schedule` (only populated on
a `schedule`-triggered run, not `workflow_dispatch`):
- ~~**1st of the month, 06:00 UTC** — a normal full run.~~ Removed
  2026-08-23 (comuna batch paused). `weekly_batch_size`
  (system_config, name kept as-is — renaming needs a migration, not
  worth it for a label) is still 25; at a monthly cadence instead of
  weekly, the full 346-comuna rotation would have taken ~14 months
  instead of ~14 weeks. That's the intended effect this design was going
  for, not a side effect — moot now that it's paused.
- **Every Sunday, ~06:07 UTC** (moved from Monday 2026-08-23; minute
  moved off :00 the same day, see the headless-bright-sources.yml note
  above) —
  `bright_sources_only: true`, comuna batch skipped entirely (the only
  branch left standing). Each bright source used to have its own 7-day
  fetch cadence (`BRIGHT_SOURCE_INTERVAL_MS`) gating whether it ran
  within this weekly cron — **removed entirely 2026-08-24**, every
  bright source now runs on every fire of this cron, no per-source gate
  (see the "Cadence, updated 2026-08-24" note in this doc's MAVI section
  for the full reasoning: the real cost driver, Haiku only seeing
  genuinely-new items, was already handled by per-item dedup independent
  of fetch frequency). `headless-discovery`'s own weekly cron
  (`headless-bright-sources.yml`) works the same way.
- **Every Wednesday, ~06:07 UTC — added 2026-08-24**, same stagger as
  Sunday, across all 4 discovery workflows (event-discovery, headless,
  instagram, google-alerts — NOT the newsletter, which stays Sunday-only,
  a deliberate weekly digest rather than a discovery-frequency question).
  Daniel: Wednesday's own `publish-social.yml` post ("no te la pierdas")
  was otherwise only ever working off whatever the previous Sunday's run
  found — anything announced Monday or Tuesday was invisible to it until
  the FOLLOWING Sunday. Only possible because of the cadence-gate removal
  above: with the old 7-day per-source/per-account gates, a Wednesday run
  3 days after Sunday's would have found almost everything "not due" and
  fetched nothing — Instagram's own `isInstagramAccountDue` had to drop
  its time-elapsed check too (see `instagram-fetch-state.ts`'s own doc
  comment), not just the 3 web/headless/Google Alerts pipelines that
  already had no gate.

### Debugging one named bright source: `brightSourceUrlFilter`

Added the same day, prompted directly by wanting arteinformado.com and
parquecultural.cl's real logs after they failed in a production run.
Clearing EVERY source's `bright_source_fetch_state` just to force the one
you actually wanted was the only option before this (cadence itself was
removed entirely 2026-08-24 — see "Dual cadence" above — but this filter
is still useful on its own merits, for narrowing a debug run to one
source instead of all of them).

`RunDeps.brightSourceUrlFilter` (`run.ts`): an array of substrings, each
matched against a bright source's own `url`. When set, ONLY the matched
source(s) run — every unmatched source is skipped entirely for that run.
Wired through
`event-discovery.yml`'s `workflow_dispatch` as `bright_source_urls`
(comma-separated, e.g. `arteinformado.com,parquecultural.cl`) ->
`BRIGHT_SOURCE_URLS` env var (`index.ts`) -> `brightSourceUrlFilter`.
Setting it also forces `brightSourcesOnly` — there's rarely a reason to
also want the comuna batch while debugging one named source.

### Bright sources get relaxed grounding — they're trusted differently than comuna search

Using `brightSourceUrlFilter` to debug arteinformado.com and
parquecultural.cl directly surfaced that the SAME day's grounding
backstops (`enforceLocationMatchesQuote`, `runStartDateQuote`/
`runEndDateQuote`), designed against free-text/social-media
hallucination risk, were rejecting nearly all of both sources' real
content:

- **arteinformado.com**: 13 of 20 real, in-scope candidates rejected by
  `enforceLocationMatchesQuote`. That filter exists to catch Haiku
  defaulting `location` to the COMUNA BEING SEARCHED with no textual
  support — a per-comuna Tavily concept that doesn't apply to bright
  sources at all (there's no "comuna being searched"). Haiku correctly
  inferred a well-known venue's real comuna from general knowledge (e.g.
  "MAC - Espacio Quinta Normal" -> Santiago) without the page ever
  spelling "Santiago" out in citable text — a legitimate inference the
  filter couldn't tell apart from the failure mode it was built for.
- **parquecultural.cl**: nearly every candidate rejected by
  `runStartDateQuote`/`runEndDateQuote` grounding. Its dates come from
  structured JSON fields (`meta.fecha_de_inicio`/`meta.fecha_de_termino`)
  — already correct before Haiku ever sees them, not guessed from prose.
  Requiring a literal citation anyway for a value the hand-verified
  extractor already parsed defeats the extractor's own purpose.

`curate()` (`discover.ts`) now takes an `{ isBrightSource: boolean }`
option. When set: `enforceLocationMatchesQuote` is skipped entirely
(falls back to plain `applyLocationFilter`'s Chile-or-not check), and
`enforceGroundedQuotes`'s run-date citation requirement is skipped
(`skipRunDateGrounding`) — `openingDatetime`/`location`'s own
`dateQuote`/`locationQuote` grounding (the original 2026-07-22
anti-fabrication check) stays in place for bright sources too, since
that risk doesn't disappear just because the source is curated. Wired
into every bright-source `curate()` call: the per-source loop in
`run.ts`, and `headless-discovery/run.ts`'s MAVI call.

**Also found in the same debug run:** a single arteinformado.com pass
had 9 genuinely different exhibitions opening the same day in the same
MAC wing — same location, same exact opening datetime, completely
unrelated titles. The location+date dedup fingerprint (`run.ts`,
originally added for the San Felipe repost bug, 2026-07-18) blindly
matched WITHIN the same batch and kept only the first, dropping the
other 8 as "duplicates". Fixed by scoping that blind fingerprint check
to cross-run comparison only (against events already stored from a past
run, loaded once via `loadExistingKeys` and never mutated mid-batch) —
sibling candidates within the same run now only dedupe via the existing
title-similarity-aware fuzzy check (`isFuzzyDuplicateTitle`), which
correctly tells "Vestiario" apart from "Materia sensible" while still
catching a real repost with a merely-differently-punctuated title.

### parquecultural.cl's real per-event links, still dropped after the grounding fix (2026-07-24)

Re-ran all bright sources after merging the relaxed-grounding fix above
(#114) to measure the real effect: arteinformado.com went from 2 to 14
new approved events, mnba.gob.cl went from 0 to 4 — the expected result.
parquecultural.cl still produced 0, but for a different, new reason: all
4 real, in-scope candidates ("Operación Colombo", "Puentes", "Hilando
resistencias...", "Una metáfora verde...") were rejected by
`enforceSourceUrlInvariant` for having `sourceUrl: null`, despite the
source's real per-event link (`meta.link_al_evento`) being present,
correct, and distinct per item — confirmed directly against the live API
response.

Root cause: `extractWordpressItems` (`extractors.ts`) built each event's
content line as `- "title" (start a end): description. Más info: link`
— the URL last, after a description field (`meta.extracto_corto`) that
is often long and itself contains embedded field-like text (its own
"Lugar: ..." segment, several dashes for opening hours). That reliably
pushed the trailing URL out of Haiku's attention: every real candidate
came back with `sourceUrl: null` even though the link was right there in
the block. The equivalent `articleList` sources (arteinformado.com,
mnba.gob.cl) also put the URL at the end of the line, but their lines are
much shorter and don't have another field-like segment competing for
attention right before the URL — they never hit this failure.

Fix: moved the link to sit right after the title —
`- "title" — link (start a end): description` — matching the pattern
Haiku already follows reliably everywhere else (`buildBlock`'s own
`### title\nurl\ncontent` convention, and the per-event block header in
general). Not yet re-verified against a real production run (next due
run of this source will confirm) — same "measure before building more
infra" posture as the rest of this doc: if this doesn't fully fix it, the
next step would be to skip Haiku's sourceUrl extraction entirely for
`wordpressRestApi` sources and match candidates back to their known
`meta.link_al_evento` deterministically by title, since the JSON API
already gives us the correct answer without needing Haiku to transcribe
it at all.

## Deterministic fields for bright sources with a real extractor — Haiku only curates (2026-07-24)

The two sections above (relaxed grounding, then the parquecultural.cl
`sourceUrl` position fix) were both patches on the same underlying
problem: three separate production bugs in one week, all caused by asking
Haiku to **retranscribe from free text a fact the code already had
structured**. `extractArticleList`/`extractWordpressItems`
(`extractors.ts`) always parsed an exact title/link/image/date per event
internally — then immediately flattened all of it into one prose line and
discarded the structure, handing Haiku a blob to re-extract from, with
deterministic "grounding" filters bolted on afterward to catch Haiku
mis-transcribing what the code already knew.

The fix: both extractors now return `BrightSourceItem[]` — structured
data — instead of flattened text. A new, much narrower curatorial-only
Haiku call, `curateBrightSourceItems` (`discover.ts`), replaces `curate()`
for any bright source with a real `extractor` config:

- `title`/`sourceUrl`/`imageUrl` never touch Haiku at all — they come
  straight from the extractor, merged back onto Haiku's response by
  **index** (Haiku's per-item JSON output includes `index`, the same
  number the item was shown under in the prompt) rather than by matching
  titles, which was itself a historical dedup bug source (Haiku reliably
  reworded titles across separate calls on identical input).
- `location`/`placeName` are deterministic too for a confirmed
  single-fixed-venue source — `known-sources.ts`'s new `KnownSource.
  fixedLocation` field (set on parquecultural.cl, mnba.gob.cl,
  molinomachmar.cl, and MAVI in `headless-discovery/run.ts`) — since
  there's nothing to infer, the comuna never varies per event. A real
  aggregator (arteinformado.com, uchile.cl root, artes.uchile.cl) has no
  `fixedLocation` and Haiku still resolves location per item, since that
  genuinely requires real-world venue knowledge (e.g. "MAC - Espacio
  Quinta Normal" -> "Santiago") a regex can't have — but even there,
  there's no citation/grounding requirement, since it was never a
  transcription task to begin with, just inference.
- `runStartDate`/`runEndDate` are deterministic wherever the source
  itself gives them exactly (wordpressRestApi's `meta.fecha_de_inicio`/
  `fecha_de_termino`, already YYYY-MM-DD) — the prompt tells Haiku not to
  bother for those items, and the merge step ignores whatever it says
  regardless. `openingDatetime` stays Haiku-derived everywhere (no source
  gives a structured inauguración hour), but now interprets a short,
  already-isolated per-item date phrase instead of hunting through one
  giant shared blob.
- All four grounding-quote fields (`dateQuote`/`locationQuote`/
  `runStartDateQuote`/`runEndDateQuote`) are gone from this path
  entirely — not just skipped by a flag, genuinely never asked for or
  produced. There was never a real fabrication-from-nothing risk here the
  way there is on the comuna/Tavily free-text path (which keeps all of
  this completely unchanged): every field Haiku still touches has real
  source text right behind it, and every field that could be fabricated
  from thin air is no longer something Haiku is asked to report at all.

Net effect: title/link/image/location bugs (all three found this week)
become structurally impossible on this path, not just less likely — the
smaller prompt and JSON schema also cut per-event token cost. `curate()`,
`buildSystemPrompt`, and the comuna/Tavily search path's own grounding
filters are completely untouched — this only replaces the bright-source
loop's call site in `run.ts` and `headless-discovery/run.ts`, and only
for a source with a real `extractor` config (auto-detected sources with
no config yet still fall back to the old `curate()`/`isBrightSource`
path unchanged, same posture `sources.ts`'s `fetchHtmlPageFallback`
always had).

### Real event descriptions, recovered deterministically too (2026-07-24, same day)

Follow-up gap found once event detail pages needed a real description to
show: `extractArticleList` never captured one at all — 5 of the 7 known
sources' LISTING pages simply don't carry prose per event, only title/
dates/place (confirmed by fetching all 5 live pages). Only
molinomachmar.cl's listing page has real description text already
sitting in the block; the other 4 (artes.uchile.cl, uchile.cl root,
mnba.gob.cl, arteinformado.com) do have one, but only on each event's own
DETAIL page — confirmed by fetching real detail pages for each:

- artes.uchile.cl / uchile.cl (same CMS): `<div class="content__description" itemprop="description">`
- mnba.gob.cl: `<div class="text-long">` inside `<div class="body_event">`
- arteinformado.com: `<span class="event-text">`, labeled "Descripción de la Exposición"

Two mechanisms, matching where the text actually lives:

- `ArticleListConfig` (`extractors.ts`) gained an optional
  `descriptionRegex`, set only for molinomachmar.cl — captured directly
  at listing-parse time, no extra fetch.
- A new `lib/description-extract.ts` (`DescriptionConfig`/
  `extractDescription`, mirrors `opening-time.ts`'s pattern — matched
  against RAW html, not pre-collapsed text, since the regex needs the tag
  boundaries intact to find the right chunk before stripping them) plus a
  new `KnownSource.descriptionExtractor` field, set on the other 4
  sources. `page-fetch.ts`'s `enrichCandidates` recovers it during the
  SAME detail-page fetch already done for image/opening-time recovery —
  no new network request, just one more thing read out of a page already
  being fetched.

`wordpressRestApi` (parquecultural.cl) and MAVI already had a real
description from their own structured data — untouched by this.

### Dates go fully deterministic too, after a real regression (2026-07-24, same day)

Testing the deterministic-fields redesign in production surfaced one more
"Haiku doing a mechanical job" case: `daysRegex` captures each source's
raw date text, but nothing ever PARSED it — handed to Haiku as free text
to interpret into `runStartDate`/`runEndDate`. A real batch against
arteinformado.com (~28 items) came back with **every item's dates null**,
despite the raw text being completely unambiguous ("11 jul de 2026 - 11
oct de 2026") — confirmed directly, extracting it with no Haiku involved
at all.

Fixed the same way as everything else in this section: `extractDateRange`
(`extractors.ts`) + a new `ArticleListConfig.dateRangeExtractor`, one
regex per source (formats genuinely differ):

- **artes.uchile.cl / uchile.cl**: `del DD/MM/YYYY al DD/MM/YYYY` — plain
  numeric months, no Spanish month-name table needed for this one.
- **mnba.gob.cl**: the Drupal date field already embeds a real
  machine-readable instant — `<time datetime="2025-07-10T12:00:00Z">` —
  read directly, zero parsing.
- **molinomachmar.cl**: day + 3-letter month in two separate `<span>`s,
  with a single shared year in a sibling element. A single-day event
  (concert/talk, not an exhibition) puts an hour ("18 HRS") in the second
  span instead of a month — the parser correctly fails to resolve that as
  a month and returns `null`, degrading safely (harmless in practice,
  since these get rejected on scope grounds anyway).
- **arteinformado.com**: `DD mon de YYYY - DD mon de YYYY`, 3-letter
  Spanish abbreviations.

`resolveMonthGroup` handles both a plain number and a Spanish 3-letter
abbreviation transparently, so uchile.cl's numeric case and the other
three's named-month case share one parser. Haiku's `runStartDate`/
`runEndDate` instruction in `buildBrightSourceSystemPrompt` is now a rare
fallback (only fires for the handful of items where the regex genuinely
doesn't match — markup drift, an edge-case format) rather than the common
path — reworded accordingly.

### Adding a new bright source: what to determine, every time

Codified here so this doesn't have to be rediscovered per source (it's
been rediscovered piecemeal, in production, several times this week
alone). Before wiring a new `KnownSource` entry, fetch a handful of real
pages from the actual site and determine each of these — write the
answer into the config, not into a comment to revisit later:

1. **Listing shape**: one JSON REST endpoint (`wordpressRestApi`) or an
   HTML page with repeating per-event blocks (`articleList`)? Write
   `blockRegex`/`titleLinkRegex` (or the WP field paths) against real
   markup, not assumed markup.
2. **sourceUrl per event**: does the listing already link to each event's
   own detail page, or only to itself (an aggregator page)? If only
   itself, is there a separate JSON field or `<a>` per item that resolves
   to the real one? This must never end up null or shared across 2+
   approved events (`enforceSourceUrlInvariant`/
   `nullifyAggregatorSourceUrls` catch it if it does, but the goal is a
   correct extractor, not needing that backstop).
3. **Dates**: does the listing give a structured field (JSON date, an
   embedded `<time datetime>` attribute) — read it directly, zero
   parsing. Otherwise, what's the EXACT text format ("11 jul de 2026",
   "11/07/2026", "20 JUN" + separate year, ...)? Write a
   `dateRangeExtractor` regex for it, verified against several real
   entries, not just one. Only fall back to leaving it for Haiku to
   interpret (rare, and now explicitly the exception, not the rule) if
   the format is genuinely too irregular to regex reliably.
4. **Location**: is this a single fixed venue (one comuna, always) or a
   real aggregator (events span multiple comunas/venues)? Fixed venue ->
   `fixedLocation` on the `KnownSource`, zero Haiku involvement.
   Aggregator -> **still don't ask Haiku first** — check the event's own
   DETAIL page for a real address (a schema.org `PostalAddress`/JSON-LD
   `addressLocality` field, an `itemprop="address"` microdata tag, a
   plain "Dirección:" line — confirmed present on every aggregator found
   so far). `locationExtractor` on the `KnownSource` + `lib/locations.ts`'s
   `extractComunaName` pulls out just the real, canonical comuna from
   whatever address text that is (a full street address is fine — it
   matches the same way `matchRegionId` already does, segment by
   segment). Recovered by `page-fetch.ts`'s `enrichCandidates` in the same
   detail-page fetch as description/opening-time, always overriding
   whatever Haiku said. Only fall back to Haiku's own venue-name inference
   (still in the prompt as a safety net) if a source genuinely has no
   parseable address anywhere on its detail page.
5. **Description**: does the LISTING page carry real prose per event
   (rare — only molinomachmar.cl so far), or only the detail page (the
   common case)? Listing prose -> `descriptionRegex` on the
   `ArticleListConfig`, no extra fetch. Detail-page-only ->
   `descriptionExtractor` on the `KnownSource`, recovered by
   `page-fetch.ts`'s `enrichCandidates` during the same fetch already
   done for image/opening-time.
6. **Opening time/hour**: does a detail page ever state an exact
   inauguración hour distinct from the run dates? If so, an
   `openingTimeExtractor` (same detail-page fetch as description
   recovery above).

The throughline: **the only thing Haiku should ever be asked to do for a
bright source is judge whether the content is real, in-scope art** —
title, link, image, dates, and location are all deterministic whenever
the source's own markup/API gives them in ANY parseable form, however
irregular. If a future source turns out to need Haiku for something in
this list, that's a signal the extractor config is incomplete, not that
the field belongs to Haiku.

### Location goes deterministic for aggregators too (2026-07-24, same day)

The user pushed back on the one remaining "Haiku infers this" case
(location on a real aggregator, e.g. arteinformado.com): if the source's
listing/detail markup can be regex'd reliably enough to build an
extractor at all, resolving location shouldn't need Haiku's general
knowledge either. Checked the 3 aggregators' real DETAIL pages (not the
listing — the listing only gives a venue NAME, e.g. "MAC - Espacio Quinta
Normal", never a comuna) and found a real, standardized address on every
one:

- **arteinformado.com**: a genuine schema.org JSON-LD `Event` block —
  `"address":{"@type":"PostalAddress","addressLocality":"Santiago",...}`
  — `addressLocality` is already the exact comuna, no parsing needed
  beyond reading the JSON field.
- **artes.uchile.cl / uchile.cl**: `<address itemprop="address">(...full
  street address ending in ", Santiago, Chile")</address>` — same CMS,
  same microdata tag on both.

New `KnownSource.locationExtractor` (reuses `DescriptionConfig`'s exact
shape — the extraction mechanics are identical: capture raw text off the
detail page, strip tags, decode entities) + a new `lib/locations.ts`
export, `extractComunaName(text, regions)`: refactored out of
`matchRegionId`'s existing segment-by-segment matching (same function
internally, `findMatchingRegion`) to return the region's canonical
`name` instead of its `id` — so a full messy street address resolves to
just "Santiago", not the whole address string, matching this app's
existing short "Comuna"/"Venue, Comuna" display convention rather than
showing a street address on an event card. `page-fetch.ts`'s
`enrichCandidates` recovers it during the same detail-page fetch already
used for description/opening-time, and — unlike those two, which only
fill in a field that's null — **always overrides** whatever
`curateBrightSourceItems` put in `location`, since Haiku's guess was
always meant as a fallback for a source with no working extractor, never
something to trust over the source's own stated address once one exists.
`enrichCandidates` gained a `regions: RegionLike[]` parameter for this
(both `run.ts` call sites already had `regions` loaded before calling
it; `headless-discovery/run.ts` needed its own `loadAllRegions()` call
moved earlier to make it available too).

With this, the only remaining Haiku-derived field for a bright source
with a real extractor is `openingDatetime` — which no source has ever
given structured, on any page, listing or detail.

### New source: museoregionalaysen.gob.cl (2026-07-27) — and a real year-inference bug it exposed

Added at the user's request: Museo Regional de Aysén (Coyhaique), a
national-network regional museum. Same SNPC/Drupal CMS as mnba.gob.cl —
identical block/title/days/place markup, its `articleList` config is a
near-verbatim copy (block regex, title regex, embedded `<time datetime>`
date range, `fixedLocation: { location: "Coyhaique", placeName: "Museo
Regional de Aysén" }`). `/cartelera` (2 real exposiciones at last check,
spanning two on-site venues — Sala Bodega, Cocina de Peones) +
`additionalPages: ["/cartelera/proximos"]` (a real separate view for
not-yet-open exhibitions, empty at last check but the same pagination
pattern as this doc's other multi-page sources).

**Cadence, updated 2026-08-24**: no cadence gate at all anymore for any
bright source (web, headless, or Google Alerts — see "Dual cadence" below
and `event-discovery/run.ts`'s `dueBrightSources` comment) — this small
regional museum's listing runs on every weekly cron fire, same as every
other source. The original
concern that motivated even considering a per-source cadence override
here (small listing, near-static content) turned out to be moot: the
existing `excludedSourceUrls` pre-curation dedup already filters to
genuinely-new items PER ITEM, before Haiku ever sees them, independent of
fetch frequency — so a near-static page just keeps returning the same
handful of already-seen items for free (a plain HTTP GET has no real
cost), never re-spending a Haiku call on them.

**Two real, general bugs found and fixed while adding this source (not
specific to it — both were latent for every existing source with the
same shape):**

1. **Title HTML entities never decoded.** `extractArticleList`'s title
   came straight from `collapseWhitespace(rawTitle)`, with no
   `decodeHtmlEntities` pass — unlike image URLs, which already got this
   (mnba.gob.cl's own `&amp;` bug, found earlier). This source's listing
   wraps quoted titles in literal `&quot;` (`Exposición temporal
   &quot;Visiones de Aysén&quot;`), which would have shipped un-decoded
   onto the calendar. Fixed in `extractArticleList` itself, so it applies
   to every `articleList` source, not just this one.
2. **Opening-time year-inference anchored to the wrong "now".** This
   source's inauguración text never states a year ("Inauguración: Jueves
   19 de marzo … Hora: 18:30 h."), same as uchile.cl/artes.uchile.cl.
   `extractOpeningDatetime`'s year-inference (`opening-time.ts`) defaults
   `referenceDate` to the real current clock time — correct when there's
   no other date signal, but for THIS source the exhibition's real year is
   already known independently, from the same source's own
   `dateRangeExtractor` (`structuredStartDate: "2026-03-19"`). Running in
   July (well after March), the inferred year rolled forward to 2027,
   showing a currently-running exhibition's already-past inauguración as
   happening 12 months in the future. Fixed by anchoring
   `extractOpeningDatetime`'s `referenceDate` to the candidate's own
   `runStartDate` when one is already known (`page-fetch.ts`'s
   `processCandidate`) — falls back to the real current time exactly as
   before when `runStartDate` isn't set, so uchile.cl/artes.uchile.cl (no
   structured start date at all) are unaffected. `EnrichCandidateLike`
   gained a `runStartDate` field for this.

### New source: museodeancud.gob.cl (2026-07-27)

Museo Regional de Ancud (Chiloé) — same SNPC/Drupal template as mnba.gob.cl
and museoregionalaysen.gob.cl, confirmed against real fetched HTML: the
`articleList` config (block/title/days/place regexes, embedded `<time
datetime>` date range, `descriptionExtractor` reading the same `text-long`
container) is byte-identical to the other two SNPC sources, just pointed at
this domain. `fixedLocation: { location: "Ancud", placeName: "Museo
Regional de Ancud" }`. `/cartelera` (1 real exposición at last check) +
`additionalPages: ["/cartelera/proximos"]` (empty at last check, same
pattern as the others). No `openingTimeExtractor` — the one detail page
checked never states an inauguración hour, and per this doc's own
escalation checklist, a pattern only gets written once verified against
real markup, not guessed by analogy to the other SNPC sources.

### Candidate sources reviewed and rejected (2026-07-27)

Logged so these don't get re-proposed and re-investigated from scratch —
each was checked against the real live site, not judged from the URL
alone:

- **eldivisadero.cl** (`/_categoria/Cultura/...`) and **aysenahora.cl**
  (`/category/cultura/`) — both real local news outlets (Coyhaique/Aysén),
  not event listings. Sampled ~10 items each: at most 1 genuine visual-art
  exhibition per page, the rest conventional theater, music, dance,
  general regional news mixed into the same "Cultura" category. No
  per-item date/place fields in the listing at all — the event (if any) is
  buried in free-text article prose, which would mean asking Haiku to
  re-derive data the deterministic-fields architecture was built
  specifically to avoid. Institution type (news outlet vs. museum vs.
  municipality) was explicitly NOT the deciding factor here — content
  density and listing structure were.
- **maho.cl/web/blog/** — turned out to be the Municipalidad de Alto
  Hospicio's press blog (not a museum, despite the name reading like one).
  Sampled 10 titles: zero art content (housing handovers, judo medals,
  security operations, a Día del Niño activity). Rejected purely on
  content grounds, not because it's a municipality — a genuinely
  art-active municipal/community/school source would be exactly as valid
  as a gallery (see `overview.md`'s own scope: street interventions,
  community centers, neighborhood associations all count).
- **edicioncero.cl** (`/category/arte-y-cultura/`) — a real Iquique news
  outlet with a dedicated arte-y-cultura category, but effectively
  abandoned: last post in that category is dated 2025-07-03, over a year
  stale as of this review. An inactive feed adds nothing going forward
  regardless of past content quality.
- **diariolongino.cl** — general Tarapacá regional news outlet, no
  dedicated cultura/arte category at all (only nacional, deporte, salud,
  opinión, ciencia-y-tecnología). The handful of culture-adjacent items
  found on the homepage (an orchestra concert, a religious exhibition
  about La Tirana, a children's painting contest) skew out-of-scope or
  borderline; no structured per-item event data anywhere on the site.
- **redmuseosaysen.cl/noticias-red-museos-aysen** — a regional museum
  network's own news page, but built on Wix and rendered entirely
  client-side: a plain fetch returns only the empty page shell, no post
  content or dates anywhere in the raw HTML (confirmed no embedded JSON
  either). Reading it would require the same headless-browser machinery
  built for MAVI (`headless-discovery/`) — a real engineering/cost step
  up, not justified without first confirming the content (a museum
  *network's* news, likely more encuentros/convocatorias than a per-museum
  exhibition calendar) is worth it. If any single member museum has its
  own plain-HTML cartelera page, that's the better target, not the
  network's aggregate news feed.
- **facebook.com/centroculturaldealtohospicioccaho** — confirmed via a
  real headless browser render (not just a plain fetch) that Facebook
  shows at most the single most-recent post before covering the rest of
  the page with a "sign in to see more" modal — a real, deliberate
  anti-scraping wall that a plain fetch OR a JS-rendering headless browser
  both hit equally; this isn't a parsing problem to solve with a better
  extractor. The only real path to a Facebook Page's post history is
  Meta's Graph API (app review, access token) — already flagged in
  `CLAUDE.md` as needing explicit user approval before any work toward it
  (Phase 4).
- **fme.cl** (Fundación Minera Escondida) — `/exposiciones/` is a
  retrospective archive: year filters only go up to 2025 (no 2026), body
  text in past tense, no run dates on any detail page at all. Its two
  `/extension-cultural/sala-de-arte-{antofagasta,san-pedro-atacama}/`
  pages have exactly the right SHAPE (a real fixed gallery, month-range
  exhibition listings, per-item detail pages) but are both explicitly
  headed "...2025" and every listed exhibition's month range is already
  well past by 2026-07-27 — the site hasn't been updated for the 2026
  season yet, and the year lives only in the page-level heading, not per
  item, so there's no deterministic way to tell a stale listing from a
  refreshed one without a human re-check. Worth revisiting once FME
  updates those two pages for 2026 — not rejected on structure, rejected
  on staleness.
- **balmacedartejoven.cl/galerias-baj/** (2026-07-28) — a real, active
  national gallery network (5 sedes: Antofagasta, Valparaíso,
  Metropolitana, Bío Bío, Los Lagos), genuinely different situation from
  every source added this session: the LISTING page carries no date or
  comuna signal at all (title + image + a region-level category tag like
  "Los Lagos"/"Bío Bío", not a comuna), and detail-page dates are
  free-text prose with no consistent phrasing — sampled 5 real detail
  pages: one gave a full date with year ("hasta el 29 de julio de 2026"),
  one gave a date with NO year at all ("hasta el 20 de mayo" — genuinely
  ambiguous without external context), and one had no date anywhere in
  the body text, only the unrelated WordPress publish date. No
  `dateRangeExtractor` regex can reliably parse that inconsistency, unlike
  every other bright source added so far. Building around it would mean a
  new pre-curation mechanism (routing detail-page prose into `rawDateText`
  for Haiku to interpret, not just `description`) plus accepting a real
  residual risk of occasional wrong-year guesses on ambiguous phrasing —
  explicitly decided not worth it (2026-07-28): BAJ's own exhibitions
  already surface through chilecultura.gob.cl (the national aggregator,
  added the same week) with clean structured dates/location, a more
  consistent path to the same real content than scraping BAJ directly.

### New source: mallecoescultura.cl (2026-07-27) — added despite being currently empty

Malleco es Cultura, a regional cultural-tourism portal spanning 8 comunas
(Angol, Collipulli, Lonquimay, Los Sauces, Purén, Renaico, Traiguén,
Victoria). The URLs the user originally pointed at
(`/categoria/exhibicion/`, `/etiqueta/exposicion/`) turned out to be a
retrospective blog archive — past-tense recap posts ("FUE INAUGURADA")
with no per-item date field at all, same shape as the news-outlet sources
rejected the same day. The real target was one layer deeper: the site
runs "The Events Calendar" (Modern Tribe/StellarWP), a real WordPress
events plugin, at `/eventos/`, pre-filterable server-side to just the
"Exposición" category via `/eventos/categoria/exposicion/`. That filter
isn't perfectly clean (the site cross-tags some concerts/talks with
"exposicion" too, confirmed checking its own past-events archive) but
meaningfully narrows what Haiku has to review either way.

**Verified against the plugin's own `/eventos/lista/?eventDisplay=past`
archive** (12 real historical events, confirmed via `extractArticleList`
against the actual production config) since the live upcoming list is
genuinely empty right now ("No hay eventos programados."). Added anyway,
per explicit instruction: a fetch that finds nothing costs one HTTP GET +
zero Haiku tokens, and the source is already wired up the moment a real
exhibition gets scheduled — same reasoning as
museoregionalaysen.gob.cl's low-traffic cadence decision, above.

Config: `blockRegex`/`titleLinkRegex`/`daysRegex`/`placeRegex` against the
plugin's `tribe-events-calendar-list__event` markup; `descriptionRegex`
reads real inline prose already on the listing (no separate detail-page
fetch needed for that field, same as molinomachmar.cl); `locationExtractor`
reads a detail-page `<span class="tribe-locality">` — an aggregator (8
comunas), not `fixedLocation`, but this field is even cleaner than the
other aggregators' full street addresses (already just the bare comuna
name).

**Two general fixes made while verifying, both reusable beyond this one
source:**

1. **`extractImgTags` now prefers `data-src` over `src`.** This site
   lazy-loads images (`src` holds a tiny base64 placeholder, the real URL
   only lives in `data-src`) — the first source this session to actually
   hit that pattern. Preferring `src` unconditionally would have stored
   the placeholder itself as `imageUrl`. Falls back to `src` when there's
   no `data-src`, so every other existing source is unaffected.
2. **`extractDateRange` gained a `dayIso` shorthand.** The Events Calendar
   plugin gives exactly ONE date per event (an inauguración/presentation,
   never a multi-week exhibition run) — no separate end date exists
   anywhere to capture. `dayIso` treats that single day as both
   `runStartDate` and `runEndDate`, satisfying `enforceDateCompleteness`
   honestly instead of leaving the candidate dateless. Reusable for any
   future single-date-event source, not specific to this plugin.

### Pre-curation dedup for bright sources (2026-07-28)

Every bright-source fetch cycle re-pulls its listing in full and, until
now, re-sent EVERY item to Haiku regardless of whether it had already
been curated in a previous run — no "already seen, don't ask again"
step existed anywhere before Haiku. Harmless at the scale of a single
museum's 2-3 exhibitions, but a real, measured cost problem once
chilecultura.gob.cl entered the picture (the Ministerio de las
Culturas' national agenda, ~50 "Artes visuales" events/week — most of
which repeat week to week, since a listing this size barely changes day
to day).

**Scope, deliberately limited to bright sources** (not the comuna/
Tavily path): a comuna search returns genuinely different Tavily
results run to run, so the repeat problem is much smaller there — and
it's exactly the code path that already caused a real production crash
(2026-07-22) from processing a rejected candidate's null `location`
through code that assumed it was always a string, which is why rejected
candidates stopped being stored in `events` at all (see
`run.ts:insertCandidates`'s own comment). Reopening that path for a
comparatively marginal win wasn't worth it.

**New table, `rejected_candidates`** (migration
`20260728010000_add_rejected_candidates.sql`) — separate from `events`,
on purpose: never touches `location`, so it can't reopen the crash class
above, and stays clear of `events`' public views/RLS, which assume every
row there is real approved (or pending_review) content. Just
`source_url` (unique), `title`, `reason`, `created_at`. Rolling ~90-day
window (`REJECTED_CANDIDATE_WINDOW_MS`), pruned on every run alongside
`raw_search_results`/expired events — long enough to skip re-curating a
typically-static listing for a full exhibition cycle, short enough that
an item whose content genuinely changes eventually gets a fresh look
instead of being excluded forever.

**Mechanism**: before a bright source's items ever reach
`curateBrightSourceItems`, they're filtered against
`excludedSourceUrls` — the union of `seenKeys.sourceUrls` (every
`source_url` ever approved into `events`, no time limit at all: if it's
already there, there's never a reason to ask Haiku about it again,
however old) and `loadRecentlyRejectedSourceUrls(now)` (rejections
within the rolling window). Computed once per run, reused across every
due bright source. A source where every item gets filtered out skips
calling Haiku entirely for that pass. Same mechanism in
`headless-discovery/run.ts`'s MAVI call. When a candidate comes back
rejected with a real `sourceUrl`, `insertCandidates` upserts it into
`rejected_candidates` — same defensive posture as the rest of that
function (a failure here logs and moves on, never breaks the run).

### Description recovery moved before curation, not just after (2026-07-28)

Real production case, found testing the dedup mechanism above against
museodeancud.gob.cl: Haiku correctly rejected a genuine, currently-running
exhibition ("Pinceladas de esperanza: los colores del alma") — reasoning:
"sin descripción... no es posible confirmar que sea una exposición real".
This source's LISTING page has no prose at all (only title/dates/place);
the real description only lives on the event's own detail page
(`descriptionExtractor`, known-sources.ts). Description recovery already
existed (`enrichCandidates`'s own description-recovery step, added
2026-07-24) — but that only ever runs AFTER curation, for already-approved
candidates, which only helps a candidate Haiku already said yes to. A
candidate Haiku is on the fence about (or rejects for lack of substance)
never got a second look with real prose.

**Fix**: new `enrichBrightSourceItemDescriptions` (`lib/page-fetch.ts`) —
same `findDescriptionConfig`/`extractDescription` machinery as
`enrichCandidates`'s own description step, but runs on `BrightSourceItem[]`
BEFORE `curateBrightSourceItems`, for every item still in the curation
batch (post-dedup, not just eventually-approved ones). Wired into both
`event-discovery/run.ts`'s bright-source loop and
`headless-discovery/run.ts`'s MAVI call (a no-op there in practice, since
MAVI's description always comes from `activity.content` already — kept
for consistency).

**Real cost/time tradeoff, accepted deliberately**: an eventually-approved
candidate's detail page now gets fetched twice — once here for
description, once more by `enrichCandidates` for image/opening-time/
location. Not worth the added complexity of threading the already-fetched
HTML through to avoid a second GET; Haiku judging real prose instead of a
bare title is worth more than saving one fetch. Image/opening-time/
location recovery deliberately stay post-curation, approved-only — none
of those affect whether Haiku can tell "is this genuinely a visual-art
exhibition," only description does.

### New source: chilecultura.gob.cl (2026-07-28) — national aggregator, first source with clean per-item location

Chile's official national art/culture agenda (Ministerio de las Culturas,
las Artes y el Patrimonio). Unlike every other aggregator so far
(arteinformado.com, uchile.cl root), this one is a real JSON REST API, not
an HTML listing — found by intercepting the live site's own outgoing
request in the browser (`disciplines=4` filters to "Artes visuales";
`discipline_id`/`main_discipline` looked plausible but silently returned
everything unfiltered — `region` uses the site's own internal numbering,
not official Chilean region codes, so left unset for national scope
rather than risk a wrong id). `page_size=100` returns all ~50 filtered
results in one page (`page_count: 1`), no pagination needed.

**Real per-item shape** already gives clean structured fields no other
source has offered together: `start_date`/`end_date` as `YYYY-MM-DD`
(WordPress's own REST fields use `YYYYMMDD` instead — `formatWpDate`,
extractors.ts, now handles both), and `commune`/`venue_name` already
resolved per item — no detail-page fetch or venue-name-to-comuna
inference needed at all, unlike every other aggregator.

**Extended the extractor architecture to carry this** (`BrightSourceItem`,
`WordpressRestConfig`, extractors.ts): two new optional fields,
`location`/`placeName` on the item and `locationField`/`placeNameField`
(dotted paths) on the config. `discover.ts`'s `mergeBrightSourceCandidate`
now prefers `item.location`/`item.placeName` over whatever Haiku's row
says (same precedence tier as `fixedLocation`, which still wins over
everything when set) — and `curateBrightSourceItems` skips asking Haiku
for location at all (`needsLocation: false`) once every item in a batch
already carries its own `item.location`, saving the tokens a location
question would otherwise cost.

**Description field needed real entity decoding**: the API's
`description` is rich HTML (`<p>`, named Spanish entities like `&aacute;`,
`&ntilde;`, `&deg;`, `&ndash;`/`&mdash;`) — a new `htmlToPlainText`
(extractors.ts, `SPANISH_HTML_ENTITIES` table) strips tags and decodes
entities before the text ever reaches Haiku. Verified against all 50 real
fetched items: 0 leftover `&xxx;` artifacts, 0 null locations, 0
unparseable dates.

**Real cost, computed before shipping** (per the project's own
`estimateCostUsd`, run against the actual `buildBrightSourceBlock` text
for all 50 real items): ~21,214 input + ~5,000 output tokens ≈ $0.046/
week ≈ $0.20/month — negligible against the ~$5-9/mo baseline (same
real-fetched-data measurement methodology as the 2026-07-20 cost
analysis, not an estimate).

**Real production bug, found on the very first live run**: crashed
immediately with `items.map is not a function`. `fetchJsonApiSource`
(sources.ts) had always assumed the JSON response body itself is the
items array — true for parquecultural.cl (the only prior
`wordpressRestApi` source), but chilecultura.gob.cl's real response
wraps it instead: `{ total_count, page_count, next, previous, results:
[...] }`. A manually-fetched sample during development had already been
unwrapped (saved as just the `results` array), so this never showed up
until the real API call ran in production. **Fix**: new optional
`resultsField` (dotted path, same idiom as `locationField` etc.) on
`WordpressRestConfig` — `chilecultura.gob.cl`'s config now sets
`resultsField: "results"`; `fetchJsonApiSource` reads the array via a new
`getPath` helper (extractors.ts) instead of assuming the body itself is
one, and throws a clear error (caught by the existing per-source
try/catch, same degrade-one-source-not-the-run posture as any other
bright-source failure) if the resolved value still isn't an array.
Lesson: when a manually-fetched sample gets pre-processed before saving
("just the array, for convenience"), verify the *actual* wire shape
against the real endpoint one more time right before shipping — a
downstream/upstream shape mismatch like this had every unit test passing
while still crashing on the very first real call.

### Cross-source dedup: place_name joins the fingerprint, title similarity gets an overlap-coefficient branch (2026-07-28)

Evaluating `balmacedartejoven.cl` as a candidate bright source surfaced a
real dedup gap: the exact same exhibition is titled completely
differently across sources — "Estado de Posibilidad: Exposición del
Laboratorio I de Artes Visuales" on chilecultura.gob.cl vs. "LAB#1:
«Estado de Posibilidad»" on the venue's own site (an internal lab code
name vs. a full descriptive title). The two share only 2 of 7 total
distinct words (Jaccard ≈ 0.29), well under `isLikelySameTitle`'s
existing 0.6 threshold, so the location+date fuzzy-match bucket
(`titlesByLocationDateOnly`, run.ts) never fired. Testing the actual
overlap ratio between the two sources found only 1 of 4 known BAJ events
had a matching title at all — low, but not zero, and the one match that
existed proved the underlying gap.

**Two changes, both requested explicitly** (comuna+lugar+fecha as the
"harder"/stricter dimensions, título as the deliberately more permissive
one — "un rango aceptable de coincidencia... lo demás es más duro"):

1. **`place_name` joined the fingerprint** (`locationDateKey`/
   `locationDateOnlyKey`, run.ts) — comuna alone is too coarse (many
   venues share a comuna); place_name (normalized the same
   accent/case/quote-insensitive way as title, since venue names get
   punctuated differently across sources too) narrows it to the actual
   venue. Strictly a precision increase on the EXACT fingerprint (more
   fields = fewer accidental collisions, never more) — the tradeoff is
   real but accepted: if two sources genuinely phrase the same venue's
   name differently enough that `normalizeTitle` doesn't unify them, that
   pair won't dedupe. Preferred over losing real, distinct events to a
   false merge.

2. **`isLikelySameTitle` gained an overlap-coefficient branch**
   (`shared.length / min(|wordsA|, |wordsB|)`, alongside the pre-existing
   Jaccard check) — catches exactly the "one title is a terse
   internal-code subset of a longer descriptive one" case (overlap ≈ 0.67
   for the real BAJ pair) that Jaccard structurally can't, since Jaccard
   penalizes the LONGER title's extra words even when the shorter title
   is almost entirely contained in it. Still gated on `shared.length >= 2`
   (unchanged) — verified against the existing ARTEPUERTO regression test
   (a single shared proper noun across genuinely different sub-events)
   that this gate alone, independent of which similarity formula is used,
   is what prevents that false-positive class; a dedicated new test
   confirms a single-word title fully contained in another (overlap =
   1.0) still doesn't qualify without a second shared word.

Also fixed, same commit: the date-only fingerprint used for an exposición
(no `openingDatetime`) only ever included `runStartDate`, silently
dropping `runEndDate` — two different-length runs starting the same day
would have been treated as one. Now uses the full `runStartDate|
runEndDate` pair, matching the run's actual explicit request (inicio+fin
for expos, solo inicio — date-only, hour ignored — for inauguraciones).

Net effect: none of the existing dedup regression tests changed behavior
(same Jaccard threshold, same shared-word floor, place_name only ever
narrows a match, never widens one) — the two changes are additive,
scoped to the exact gap this real case exposed.

`balmacedartejoven.cl` itself was not added as a source in this pass —
this was purely the dedup groundwork it exposed the need for.

### New sources: mamchiloe.cl and centronacionaldearte.cultura.gob.cl (2026-07-28)

Two more real, single-fixed-venue museums added, both `articleList`
sources with `fixedLocation`.

**mamchiloe.cl** (Museo de Arte Moderno de Chiloé, Castro) — genuinely
low-cadence: MAM mounts ONE flagship "Muestra Anual" exhibition per
summer season (real archive since 1989, `/category/muestras_mam/`), so
`/category/hoy/` typically has 0-1 new items per YEAR. Added anyway, same
zero-marginal-cost reasoning as mallecoescultura.cl/
museoregionalaysen.gob.cl. Old-school WordPress "Kubrick"-family theme
(`box-N post-NNNN` blocks) — confirmed the listing page already carries
the FULL post body (real image, complete curatorial text), same posture
as molinomachmar.cl: no separate detail-page fetch needed at all.
`daysRegex` captures the entry's own opening summary line when present
(e.g. "38ª Muestra Anual del MAM Chiloé, desde el 17 de enero al 17 de
junio.") — no year in that phrase, but the post title always states it
(e.g. "2026 MUESTRA ANUAL 38"), which Haiku always sees too; left for
Haiku to interpret given the volume is too low to justify a dedicated
year-stitching regex.

**centronacionaldearte.cultura.gob.cl** (Centro Nacional de Arte
Contemporáneo, Cerrillos) — official Ministerio de las Culturas
institution, real active "Exposiciones" category (2023 through May 2026
at review time). Listing gives a real per-item date, but it's the
PUBLISH date, not the exhibition's own — a `descriptionExtractor`
recovers the actual detail-page body pre-curation (same posture as
uchile.cl/mnba.gob.cl before those got deterministic dates), since the
listing itself carries no prose at all. That body prose states real
exhibition dates but too inconsistently phrased for a dedicated
`dateRangeExtractor` (full "Del 4 de noviembre de 2023 al 5 de mayo
2024" ranges alongside relative ones like "El próximo 30 de mayo a las
12hrs" with no year in that specific phrase) — left for Haiku, which
sees the recovered text alongside the nearby publish-date line and can
resolve the implied year the same way a human reader would.
`titleLinkRegex` needed a lookahead: the visible title lives in its own
`<span>`, separate from the `<a class="mas" href="...">+ Más</a>` link
that carries the URL — the first known-sources.ts config where the link
text isn't the title itself.

**Real bug found building CNAC** (fixed the same commit, general, not
CNAC-specific): `lib/description-extract.ts`'s `decodeHtmlEntities` only
had a named-entity lookup table (`&aacute;` etc.) — CNAC's WordPress
install encodes every accented character and curly quote as a HEX
NUMERIC entity instead (`&#xE1;` for á, `&#x2014;` for an em dash), which
the old decoder silently left undecoded. Fixed generically: numeric
hex/decimal references now resolve by codepoint before the named-entity
table gets a turn — benefits any future source using numeric entities,
not just this one.

### Duplicate handling: the "better" version can now REPLACE the stored one, not just get dropped (2026-07-28)

Real case that prompted this: evaluating mssa.cl (Museo de la Solidaridad
Salvador Allende) as a candidate bright source, all 3 of its currently
running exhibitions turned out to already be in the calendar via
chilecultura.gob.cl — but one of them (`América despierta`) had a WRONG
`run_end_date` (chilecultura said 2026-08-02; MSSA's own detail page,
with a real structured `Fecha de término: 16/08/2026` field, said
2026-08-16). Until now, `insertCandidates`'s dedup only ever SKIPPED a
duplicate — the stale aggregator-sourced row would never get corrected
even once a better version showed up.

**Explicit rule, two tiers, in order** (from the project owner):
1. Whichever side has a **confirmed opening date+time** wins outright — a
   candidate with only a bare date (or nothing) never beats one with the
   real hour, regardless of source.
2. If both tie on that (both confirmed, or neither), the **venue's own
   site wins over an aggregator** merely re-listing it. A true tie (same
   tier on both signals) keeps whatever's already stored.

**Implementation**: `lib/known-sources.ts` gained `isAggregatorSource(url)`
— reuses `fixedLocation`'s absence as the aggregator signal (every
KNOWN_SOURCES entry without one today — artes.uchile.cl, uchile.cl root,
arteinformado.com, mallecoescultura.cl, chilecultura.gob.cl — is already
documented as a genuine multi-venue aggregator; every one WITH
`fixedLocation` is a single venue's own site) rather than a new dedicated
field. `event-discovery/run.ts`'s `SeenKeys` now carries `Map<string,
ExistingEventInfo>` (id, title, sourceUrl, opening fields) instead of
plain `Set<string>`/`string[]`, so a matched duplicate can be looked up
and, when it should win, `UPDATE`d in place by `id` (same row, not a
delete+reinsert) instead of just skipped. `insertCandidates`'s own INSERT
path now also captures the fresh row's real `id` (added `.select("id")`)
so a LATER candidate in the same batch that turns out to be a better
version of THIS one can replace it too, not just rows from past runs.

**Real edge case found writing the tests**: the plain exact-title dedup
signal (the oldest one, predates this session) doesn't know about
place_name/comuna at all — it was never a problem before because two
genuinely different tests' titles never collided, but a REPLACE now
changes the stored title, which can retroactively make two same-batch
candidates share an exact-title match despite having different
place_names. Not fixed here (out of scope for this task, and the
existing location+date fingerprints already cover the realistic
case) — just something to keep in mind if a future duplicate check seems
to fire on title alone when it shouldn't.

### New source: mssa.cl (2026-07-28) — the source whose stale-date problem motivated the REPLACE feature above

Added as a bright source in its own right, not just as the comparison
case that exposed chilecultura.gob.cl's stale `run_end_date`: it's the
ORIGINAL (`fixedLocation`, not an aggregator) for its own exhibitions, so
`isAggregatorSource` now lets it win ties against the national
aggregator going forward, not just this one time.

Two real structural gaps this source needed, neither seen on any prior
source:

1. **The listing page's date text is incomplete, not just informal.**
   `/exposiciones/`'s "actuales" slider (`temporalidad-actuales` class —
   blockRegex matches only this, never the separate "Anteriores"/
   `temporalidad-anteriores` section of dozens of past shows) gives each
   current exhibition only an END date ("Abierta hasta el 2 de agosto
   2026") — no start date anywhere on the listing. Every prior
   `dateRangeExtractor` source gave a full range on the listing itself;
   this is the first one that structurally can't. Left as-is, Haiku would
   see a rawDateText with no start info either, and
   `enforceDateCompleteness` would reject an otherwise-real, currently-
   open exhibition for lacking `runStartDate`.

2. **The detail page has the real answer, cleanly structured** — a
   `Fecha de Inauguración` / `Fecha de inicio` / `Fecha de término` fact
   block, all `DD/MM/YYYY`, confirmed against both sampled exhibitions
   that no hour is ever stated for any of the three. `known-sources.ts`
   gained a new sibling field, `detailDateRangeExtractor` (same
   `DateRangeConfig` shape `dateRangeExtractor` already uses — the
   underlying `extractDateRange` parser is generic over any HTML string,
   listing block or detail page), and `lib/page-fetch.ts`'s pre-curation
   description recovery (`enrichBrightSourceItemDescriptions`) was
   broadened and renamed to `enrichBrightSourceItemDetails`: same single
   detail-page fetch per item, now also runs `extractDateRange` against
   it when `structuredStartDate` is still null, so `runStartDate`/
   `runEndDate` are fully resolved BEFORE curation ever needs to judge
   date completeness. `openingTimeExtractor`'s pattern matches the same
   `DD/MM/YYYY` text (numeric month) — required generalizing
   `lib/opening-time.ts`'s month resolution to accept a plain number, not
   just the Spanish 3-letter abbreviation every prior source used (same
   numeric-or-abbreviation flexibility `extractDateRange`'s
   `resolveMonthGroup` already had).

**Addendum (2026-07-28, same day): mssa.cl is blocked by Cloudflare
specifically for GitHub Actions' IP/ASN.** First production run failed —
`html source https://www.mssa.cl/exposiciones/ responded 403` — but a
plain `curl`/Node `fetch()` from a home IP both return 200 with no special
headers, so it's not a UA/TLS-fingerprint issue. Confirmed via `curl -I`:
mssa.cl sits behind Cloudflare (`server: cloudflare`). Also tested whether
a real headless Chromium (Playwright), launched FROM a GitHub Actions
runner, could get past it (throwaway probe branch, never merged, deleted
after) — still 403, page title "Just a moment..." (Cloudflare's own
JS-challenge interstitial), confirming this is a hard IP/ASN block, not
something a browser can solve. Decided: leave mssa.cl as-is, accept it'll
keep silently failing every ~7-day cadence cycle — same posture as
mamchiloe.cl's unrelated "fetch failed" issue. No paid proxy/relay service
pursued (would need to leave the free tier, which needs explicit sign-off
per the project's own spend-approval rule, `CLAUDE.md`).

### New source: cclm.cl (2026-08-08) — Centro Cultural La Moneda, and a real background-image extraction gap

Evaluated at the user's request. A major, prominent national institution
— stronger than most candidates evaluated so far. Single fixed venue
(multiple internal salas — Sala Pacífico, Sala Andes, Galería de
Patrimonio, etc — `fixedLocation.placeName` stays the museum's own name,
same posture as museoregionalaysen.gob.cl's multi-sala precedent, not
per-sala). WordPress, and a real `exposicion` custom post type exists via
`/wp-json/wp/v2/exposicion` — but its REST fields never include the
exhibition's own run dates (only WordPress's own post date/modified), so
this uses the plain HTML `articleList` path against `/exposiciones/`
instead, not `wordpressRestApi`, despite the REST endpoint existing.

Each exhibition sits in its own `module--asymmetric` wrapper, alternating
left/right layout — two real markup variants for the title `<h3>`/`<a>`
(one with them adjacent, one split across lines), both handled by one
`titleLinkRegex` tolerant of the whitespace either way. The listing's
"calendar" span gives a real per-item date range, but with **three
different separators** across real sampled items ("Agosto 05 / Octubre
11, 2026", "Junio 19 - Nov 01, 2026", "Mayo 07 a Septiembre 27, 2026")
and full Spanish month names rather than the 3-letter abbreviations most
other sources use — the month capture groups only take the first 3
letters, so `resolveMonthGroup`'s existing abbreviation table still
resolves them without needing a new one. One sampled item ("Junio 11,
2026 / mayo, 2027") has no end day stated at all — genuinely too
irregular to regex reliably, correctly left to fall through to null/
Haiku's own interpretation rather than forcing a wrong match.

**Real gap found and fixed generically, not just for this source**: the
thumbnail renders as a CSS `background-image` on a sibling `<figure>`,
not an `<img>` tag — `extractImgTags` (`extractors.ts`) only ever looked
for real `<img>` tags, so this source would have shipped with zero images
otherwise. Gained a background-image `url()` detection pass (unquoted,
single-, and double-quoted forms), appended after real `<img>` results so
no existing source's behavior changes — any future source with the same
CSS-background pattern now benefits too.

**Real bug found building this against the live page**: `blockRegex`'s
lookahead terminator was first guessed as `<section class="section--
partners">`, which never actually appears anywhere on the real page —
with no real terminator, the LAST exhibition's block silently swallowed
the rest of the page (cclm.cl's own trailing undated "Cine en Chile"/
"Viajes en papel" thematic grid, `<article class="box ...">` cards) into
its own non-greedy match. Harmless on this specific page's content
(`titleLinkRegex` only takes the first match per block, so the last real
exhibition still extracted correctly) but a real risk on principle for
any future page shape. Fixed with the actual terminator confirmed
against the live HTML (`<article class="box `, the real point where the
asymmetric list ends) — verified all 6 real listed exhibitions extract
as 6 separate items, not 5.

Description: no prose on the listing itself — recovered from each
detail page's `content__excerpt` div (confirmed against 2 real detail
pages), same "capture the whole prose container" posture as
mnba.gob.cl/museoregionalaysen.gob.cl's `text-long` div. The listing's
"10:15 a 18:45 horas" is the museum's own daily opening hours, not a
per-exhibition inauguración time (same distinction as parquecultural.cl's
`meta.hora_de_inicio`) — no `openingTimeExtractor`, since no confirmed
"Inauguración: `<fecha>` `<hora>`" phrasing was found on either sampled
detail page.

### New source: dieecke.art (2026-08-08) — Die Ecke, a real two-country gallery, and a deterministic scope filter

Evaluated at the user's request. Die Ecke, a real contemporary-art
gallery in Providencia, Santiago. WordPress, real `exhibiciones` custom
post type via `/wp-json/wp/v2/exhibiciones` — same shape as cclm.cl, the
REST API never gives real run dates (only a coarse "year" taxonomy and
WordPress's own post date/modified), so this uses the plain HTML
`articleList` path against `/exhibiciones/` instead.

**Real, important finding: Die Ecke has TWO physical locations, Santiago
AND Barcelona** — not a simple single-comuna source without extra care.
Each listing item states "Sede Santiago" or "Sede Barcelona" right after
its date. A Barcelona exhibition would be genuinely out of scope
(Caldearte is Chile-only, same country-scope precedent as
casablancacentrocultural.com's Perú rejection) — rather than trust
Haiku's own scope judgment to catch a country mismatch, `blockRegex`
itself requires "Sede Santiago" via a lookahead right after the opening
tag, so a Barcelona-sede block never gets captured as an item at all.
Confirmed against the real live page: 1 real Santiago item extracted, 1
real Barcelona item correctly excluded.

Listing markup: `<div class="col-sm-6"><a href="..."><div class=
"exhibicion" style="background-image:url(...)"></div><h2>Title</h2></a>
<p>Artist<br>DD de MES al DD de MES de YYYY<br>Sede X</p></div>` — same
CSS-background-image thumbnail pattern as cclm.cl (its `extractImgTags`
fix applies here unchanged). Dates: "23 de junio al 31 de agosto de
2026" — day + full Spanish month (first 3 letters captured) + "al" + day
+ full month + "de" + a single shared year — clean and consistent across
every sampled item, no irregular cases found this time.

Description: recovered from each detail page's `dieecke-overflow` div,
matching the REST API's own `content.rendered` almost exactly. No
`openingTimeExtractor` — no confirmed "Inauguración: `<fecha>` `<hora>`"
phrasing found on the one sampled detail page.

**Real bug found building this, fixed generically, not dieecke.art-
specific**: `extractors.ts`'s own `decodeHtmlEntities` (used for titles
and image URLs) only ever covered a handful of named entities (`&amp;`/
`&quot;`/`&#39;`/`&lt;`/`&gt;`) — this source's titles use `&#8211;` (a
numeric en-dash reference), which passed through undecoded.
`lib/description-extract.ts` already had the fix for this exact class of
bug (2026-07-28, centronacionaldearte.cultura.gob.cl's numeric entities)
but it had never been backported to this sibling copy — same lesson as
that fix's own comment: a decoding gap found in one copy doesn't
automatically apply to a duplicate. Now both resolve numeric hex/decimal
references generically, benefiting every source's titles/image URLs, not
just this one.

### New source: espacioo.com (2026-08-08) — Espacio O, the first Artlogic source, and a real entity-decoding gap affecting every listing-description source

Evaluated at the user's request. Espacio O, a real gallery in Santiago,
Chile, running on **Artlogic** — a specialized art-gallery site
platform, the first source on this platform (every other source so far
is WordPress-based).

**Real, unresolved caveat**: at evaluation time `/exhibitions/` had ZERO
current exhibitions — the page goes straight to "Pasadas" (past), and
the most recent one had already closed months earlier. Added anyway per
the user's own explicit call. The extractor is built and fully verified
against the real "Pasadas" markup (4 real past items) on the assumption
that a "Current" section — once one exists again — renders with the same
per-item template (reasonable for a templated CMS, but genuinely
unverified; no live current example existed to check). Revisit once this
gallery has a real current show, same posture as fme.cl's own "revisit
once updated" note above.

**Real bug found building this**: the LAST listed item's `<li>` also
carried `class="last"` inserted before `data-width` — a rigid
`<li\s+data-width="\d+">` blockRegex silently dropped it (3 items
instead of 4). Fixed with a more tolerant `<li[^>]*data-width="\d+"
[^>]*>` that allows other attributes/classes anywhere in the tag.

Dates: `<span class="date">DD Mes[ YYYY] - DD Mes YYYY</span>` — the
START year is only stated when it genuinely differs from the end year
(a real cross-year exhibition states both; a same-year one states it
once, at the end). Naming the trailing year `year` (not `endYear`) in
`dateRangeExtractor` is what makes `extractDateRange` correctly fall
back to it for BOTH the start and end date in the same-year case, while
a real explicit `startYear` still wins when present — same shared-year
mechanism molinomachmar.cl already established, just applied to an
optional rather than always-present start year.

**Real bug found and fixed generically, not espacioo.com-specific**:
this source's real listing-level description (`span.description.prose`)
surfaced that `collapseWhitespace` (`extractors.ts`) — used for every
`articleList` field EXCEPT title (daysRegex/placeRegex/descriptionRegex)
— never decoded HTML entities at all, unlike `title`'s own explicit
`decodeHtmlEntities` wrap. Every source using `descriptionRegex` (e.g.
molinomachmar.cl) or `placeRegex` was silently affected, not just this
one. Fixed by having `collapseWhitespace` decode entities itself (strip
tags first, decode after — same order `lib/description-extract.ts`'s own
`stripTagsAndCollapse` already uses). While in there, also consolidated
this file's own separate, now-redundant `SPANISH_HTML_ENTITIES`/
`htmlToPlainText` (added 2026-07-28 for chilecultura.gob.cl's
`wordpressRestApi` descriptions only) into the same `decodeHtmlEntities`
table — one copy instead of two silently drifting ones, closing out the
same "which copy did the fix land in" risk cclm.cl's own numeric-entity
fix flagged the same day.

### New source: galeriapready.cl (2026-08-10) — Galería Patricia Ready, and a real date-source conflict that ruled out openingTimeExtractor

Evaluated at the user's request. Galería Patricia Ready, a real gallery
in Vitacura with two rooms (Sala Ginkgo / Sala Araucaria), running on
Webflow. The listing renders as a "Tabs" widget — one tab per YEAR
(2018–2026) — but Webflow renders every tab's content into the raw HTML
at once (not JS-loaded on click), so a single fetch of `/exhibiciones`
yields all ~67 items across every year, not just the current one.

Deliberately **not** bounded to just the active/current tab: the only
real option found was an unbounded-length lookbehind spanning the whole
page to reject any item appearing after the first tab-pane boundary —
exactly the kind of fragile cleverness this codebase avoids elsewhere.
Accepted as a one-time cost instead: old items get correctly rejected by
Haiku for being years in the past (same as any other real-but-outdated
candidate), and the pre-curation `excludedSourceUrls` cache means every
subsequent weekly run only ever sees genuinely new items.

The listing's own date field is in **English** ("August 26, 2026", "July
22, 2026") — `extractDateRange`'s Spanish-only `ES_MONTH_ABBR` table can't
parse it, so no `dateRangeExtractor` is set; the raw text (with its real,
reliable year) is left as `rawDateText` for Haiku to interpret, backed by
the mandatory quote-grounding check.

**Real inconsistency found, tried and reverted — the reason there's no
`openingTimeExtractor`/`detailDateRangeExtractor` here**: the detail
page's own rich-text write-up states a real "Inauguración: [weekday] DD
de MES HH:MM hrs" / "Exposición abierta hasta: DD de MES" pair — day and
month only, no year, in Spanish — that looked like a clean fit for the
existing `openingTimeExtractor` + its `inferYear` fallback (the same
mechanism uchile.cl's own "esperamos este miércoles..." phrasing already
uses). Built it, verified against 2 real detail pages, and found:

1. The detail page's own inauguración date can flatly **disagree** with
   the listing's own date field for the same exhibition — "Martín Daiber
   - Primavera": the listing said `July 13, 2026`, the detail page said
   `Inauguración: miércoles 10 de junio 18:00 hrs` (June 10 — a full
   month earlier).
2. `inferYear`'s 60-day-past tolerance (tuned for uchile.cl's rolling
   30-day agenda, where an event is never more than a few weeks out)
   rolled that real, currently-running ("En curso") exhibition's June
   opening forward to **2027** when tested against an August reference
   date — a multi-week-long exhibition can easily still be running 60+
   days after its own opening, a materially different temporal profile
   than the rolling-agenda sources this inference was built for.

Given the source's own two fields can disagree, and the shared
year-inference heuristic doesn't fit this gallery's longer exhibition-run
length, deterministically merging them risked writing a confidently-wrong
date into the database. Left the full date interpretation (including
reconciling the listing-vs-detail-page discrepancy) to Haiku instead,
backed by the same grounding check that already catches fabrication —
safer than a deterministic path that can silently corrupt a real date.

Description: recovered from the detail page's `<div class="w-richtext">`
block, cut off right before "Contacto prensa" (present on every real
write-up, absent on an announced-but-not-yet-written-up one). Real bug
found building this: anchoring the terminator to `<p>` immediately before
the text broke silently on "Martín Daiber - Primavera" specifically,
because that page wraps "Contacto prensa:" in `<strong>` while others
don't — some paragraphs also lead with a zero-width joiner (‍). Fixed by
matching "Contacto prensa" directly, without anchoring to the preceding
tag. **Known, unfixed limitation**: this same richtext block also
contains the artist's full biography/CV and contact info with no HTML
boundary separating it from the exhibition's own description — the
recovered text is real, not fabricated, but includes more than a strict
"exhibition description" would.

### New source: aninatgaleria.org (2026-08-10) — Aninat Galería, and a listing timestamp that turned out to be the wrong date entirely

Evaluated at the user's request, same session as galeriapready.cl above.
Aninat Galería, a real gallery in Vitacura, running on Squarespace (a
"summary block" gallery grid). Markup is unusually convenient: the
item's image-link anchor carries both the real title (`data-title="..."`,
HTML-entity-encoded) and the detail-page href in one tag, so the whole
block/title/link extraction collapses into a single anchor tag — no
separate title-link hunting needed.

**Real trap found and avoided**: the listing's own `<time datetime="...">`
looked exactly like mnba.gob.cl/mallecoescultura.cl's reliable `dayIso`
shorthand (`<time class="summary-metadata-item summary-metadata-item--date"
datetime="2026-08-05">5 de agosto de 2026</time>`) — clean, machine-
readable, textbook shape. Cross-checking against the exhibition's own
detail page proved it's wrong: "Magdalena Correa | KOS" listed
`datetime="2026-08-05"` on the gallery grid, but its own detail page
states in real prose "La inauguración se realizará el jueves 13 de agosto
a las 18:30 horas" — 8 days later. The listing timestamp is the
Squarespace BLOG POST's publish date, not the exhibition's own date. Had
this been trusted, every exhibition on this source would have shipped a
systematically wrong date. No daysRegex/dateRangeExtractor at all —
Haiku sees no listing-level date signal, deliberately: exposing the
misleading timestamp risked Haiku confidently confirming the WRONG date
itself, which would then skip `enrichCandidates`' own
`openingTimeExtractor` recovery entirely (that only runs when
`!c.openingTimeConfirmed`).

**Also tried and reverted, a second real finding**: built an
`openingTimeExtractor` for the detail page's real "inaugurará ... el
[weekday] DD de MES a las HH:MM horas" sentence — verified the pattern
itself works against 2 real pages, correctly resolving the CURRENT
exhibition's year via `inferYear`. But this source's shows run on a
roughly monthly cadence, and testing an OLDER, already-closed item (a
March opening, tested against an August reference date — the realistic
shape of the FIRST run, which curates every item on the page at once
regardless of age) showed `inferYear`'s 60-day-past tolerance rolling it
forward a full YEAR, to 2027 — turning a genuinely past, closed
exhibition into what looks like a real upcoming one. Worse than
galeriapready.cl's own `inferYear` finding above (a real quote silently
landing on the wrong year for a still-open show): here it risked
fabricating an entirely fake future event on the live site. Reverted —
no `openingTimeExtractor` at all. The real "inaugurará..." sentence still
reaches Haiku, just via `descriptionExtractor` below rather than a
dedicated recovery mechanism proven unsafe for this source's cadence.

**Worth remembering generically**: `inferYear`'s 60-day tolerance is
tuned for rolling-agenda sources (uchile.cl) where nothing is ever more
than a few weeks out — don't reuse it uncritically for a source whose
first run curates a full historical backlog at once, since an old item
can land arbitrarily far in the past relative to the run date.

Description: the detail page's real prose is split across MULTIPLE
Squarespace text blocks interleaved with image blocks (a short
title-header block first, THEN the block with the real "inauguración..."
sentence, THEN more prose) — no single div wraps just "the description".
Captured from the first `data-sqsp-text-block-content` marker through to
`BlogItem-share` (a stable end-of-article marker, confirmed present on
every sampled page), sweeping in every interleaved block — image tags
contribute no stray text once stripped, so this is safe. Same known,
unfixed limitation as galeriapready.cl: also includes the artist's full
bio, not just the exhibition write-up.

### New source: estacionmapocho.cl (2026-08-10) — Centro Cultural Estación Mapocho, a coarse-but-genuine listing date, and a third confirmation of the same inconsistent-phrasing pattern

Evaluated at the user's request, same session as the two sources above.
A dedicated "Artes Visuales" listing (`?page_id=16`, not a mixed cultura
category) — good density: 5 of 6 sampled items were real exhibitions,
only 1 a workshop ("Escuela de Arte Textil Ad Llallín"), which Haiku's
own scope judgment should catch on its own merits like any other
real-but-out-of-scope candidate. Custom WordPress theme.

Only page 1 of the listing's pagination (7 pages total) is fetched —
deliberately not walking all 7 the way artes.uchile.cl's
`additionalPages` does for its own rolling agenda: items are roughly
chronological, and page 1 alone already covered 6 months of real shows
(Jan-Jun 2026 at evaluation time) — matches this project's posture
against pulling in a full historical archive when a source's own
default ordering already surfaces what's current (contrast
galeriapready.cl above, whose Webflow tabs render every year at once
with no such natural bound).

The listing gives a real title, image, and a coarse `MM/YYYY` month
field — cross-checked against 2 real detail pages and confirmed
genuine (NOT a repeat of aninatgaleria.org's blog-publish-date trap):
"Sueños" listed `03/2026`, its detail page opens "En marzo, el Centro
Cultural Estación Mapocho recibe... — Del 12 de marzo al 24 de mayo";
"Kadogo..." listed `01/2026`, detail page confirms a January-into-March
run ("hasta el 8 de marzo"). Left as `rawDateText` only — a month alone
can't build a real day-precision ISO date without fabricating a day.

**No openingTimeExtractor/detailDateRangeExtractor — the third real
instance this session of the same inconsistent-phrasing pattern.**
Sampled 4 real detail pages: no "Inauguración: fecha hora" phrasing on
any of them (consistent with an unrelated real finding from the SAME
day's audit — a Tavily-discovered candidate from this exact domain,
"Tiempo entre puntadas," whose own Haiku curation reasoning already
noted "inauguración el 8 de agosto sin hora exacta"). The real
day-level date text does exist next to a calendar icon
(`<div class="w90">`), but its phrasing is genuinely inconsistent
across items — a full "Del D de MES al D de MES" range for one
exhibition, just "hasta el D de MES" (no start at all) for another —
the same class of cross-item inconsistency that already ruled out a
dateRangeExtractor for galeriapready.cl and an openingTimeExtractor for
aninatgaleria.org, both earlier the same session. Rather than risk a
pattern that silently mishandles whichever shape it wasn't built
against, that real day-level text is folded into `descriptionExtractor`
instead, so Haiku still sees and can ground a quote from it —
interpretation, not extraction, absorbs the shape variance.

Description: captured from the calendar-icon row through the end of the
real prose block (`<div class="w40">`, confirmed to hold ONLY the
curatorial write-up — no nested divs, no artist-bio bleed the way
galeriapready.cl/aninatgaleria.org both have, a genuinely cleaner source
on this front). Harmless real noise: the page duplicates this same
location/date/hours block for a mobile layout variant, so the captured
text repeats the date fragment twice — doesn't affect grounding, Haiku
isn't confused by the same true fact stated twice.

### New source: factoriasantarosa.cl (2026-08-10) — Factoría Santa Rosa, and a genuinely fully-deterministic date recovery

Evaluated at the user's request, same session as the three sources
above. WordPress + Elementor + JetEngine — a genuinely clean, fully
structured source, unlike galeriapready.cl/aninatgaleria.org/
estacionmapocho.cl above, all three of which had to leave date
interpretation to Haiku after finding real per-item inconsistencies.
This one has neither problem: the listing has zero date info at all
(nothing to mistake for a real one), and the detail page's date fields
are fully structured, machine-readable, and consistent across every
sampled item (4 real detail pages checked, including one —
"diga-queer-con-la-lengua-afuera" — with a genuinely empty end-date
field, which the extractor correctly returns null for rather than
guessing at a range).

Listing markup: two adjacent JetEngine widgets share the same href —
an image-link anchor immediately followed by a title-link anchor,
captured as one block spanning both (same "single anchor pair, shared
href" shape as aninatgaleria.org's own listing). All 26 items live on
one page (no pagination) — NOT chronologically ordered (a 2024
exhibition appeared near the top, ahead of a 2025 one), so every item
gets curated on the first run; acceptable at this size (unlike
galeriapready.cl's ~67-item, 9-tab archive).

**Real, fully deterministic date recovery** (`detailDateRangeExtractor`,
matching mssa.cl's own precedent): the detail page has explicit
"Inicio"/"Termino" labels next to `DD-MM-YYYY` values in a
`jet-listing-dynamic-field__content` div. Deliberately does NOT anchor
on the "Inicio" label text itself — real bug found building this: the
site's own nav menu also has a link literally labeled "Inicio" ("Home"
in Spanish), which a label-anchored regex matched first, on the wrong
occurrence. Fixed by anchoring on two CONSECUTIVE
`jet-listing-dynamic-field__content` values matching the `DD-MM-YYYY`
shape instead — safe because the description field (recovered
separately) uses the exact same CSS class but never starts with a bare
date-shaped string (it opens with a `<p>` tag), so there's no risk of
either field bleeding into the other.

Description: recovered from that same `jet-listing-dynamic-field__content`
class, disambiguated from the date fields by anchoring on the preceding
"Descripción" heading — real prose, cleanly bounded, no bio-bleed the
way galeriapready.cl/aninatgaleria.org both have.

### New source: centex.cultura.gob.cl (2026-08-10) — Centex, a real density tradeoff the user accepted, and a description bound that needed real nesting-depth thinking

Evaluated at the user's request, same session as the four sources above.
Centex, Valparaíso, part of the Ministerio de las Culturas — same
WordPress theme family as centronacionaldearte.cultura.gob.cl (CNAC,
added 2026-07-28).

**Real density tradeoff, flagged and accepted**: of 12 sampled posts in
the "muestras-y-exposiciones" category, only ~7-8 were genuine exhibition
announcements/recaps — the rest were coverage of a graphic-arts fair
(Feria Sobreimpresiones), a crafts fair (Feria de Artes y Oficios), an
interview about that fair, and a recap of a school group visiting an
already-covered exhibition. Presented this to the user before building
the extractor (mirroring the aecid.es/CCE Santiago rejection earlier the
same session, which failed a similar but worse density check — 2-3/12);
user confirmed "agrega" — Haiku's own scope judgment is relied on to
filter the fair/interview/recap noise, same posture as any other source
with imperfect density.

No date field at all captured from the listing: `b2fecha` is confirmed
to be the post's PUBLISH date, not the exhibition's — cross-checked
directly, same trap as aninatgaleria.org's `<time>`: "Centex inaugura
exposición póstuma de Juan Castillo" listed a July 5 publish date while
its own detail page states the real opening as "sábado 11 de julio" —
days later, same post.

**No openingTimeExtractor either — a fourth same-session confirmation of
the inconsistent-phrasing pattern**: one detail page has a clean
`*Inauguración: sábado 11 de julio, 12:00 horas` line; a second sampled
page has an entirely different shape with no "Inauguración" label at all
("Desde este martes 4 y hasta el domingo 9 de agosto permanecerá
abierta..."). Left to Haiku+grounding via descriptionExtractor, same as
galeriapready.cl/aninatgaleria.org/estacionmapocho.cl above.

Description: the real article body is NOT safely boundable by a simple
"first closing `</div>`" rule — real testing found genuinely NESTED
`<div>` blocks inside the prose itself (embedded `wp-block-media-text`
image-with-caption blocks mid-article), so that naive bound would cut
real content off far too early. Regex can't track arbitrary nesting
depth, so this was bounded instead on the reliable `</main>` tag that
closes the whole content area on every sampled page — confirmed (via a
manual nesting-depth count) to land at exactly the real end-of-article
point without ever sweeping into the site-wide footer/address block
just outside `</main>`.

### New source: museoschile.gob.cl/cartelera/red-nacional (2026-08-10) — a national multi-discipline aggregator with a real deterministic scope filter, and a genuine lookahead-scope bug

Evaluated at the user's request, same session as the sources above (and
several rejected candidates that day). Red Nacional de Museos
(Ministerio de las Culturas) — a national aggregator spanning many
individual SNPC/Drupal-platform museum sites, the same underlying
CMS/template already known from mnba.gob.cl, museoregionalaysen.gob.cl,
and museodeancud.gob.cl. This specific "Red Nacional" view mixes
disciplines, though — natural history, zoology, anthropology, and
general archives alongside actual visual-art exhibitions, since it
aggregates every museum in the national network, not just art ones.

**Real, deterministic scope filter — not left to Haiku**: each item
carries its own genuine, structured `field--name-field-tematica` tag
("Ciencia", "Zoología", "Antropología", "Ciencias Naturales", "Archivos",
"Artes visuales", "Exposición" — 7 distinct values sampled, 4 of 10
sampled items "Artes visuales"/"Exposición"). `blockRegex` requires the
tematica to be "Artes visuales" or the generic "Exposición" via a
positive lookahead (same technique as dieecke.art's country-scope
filter) — a real "Micromundos, ciencia y arte en tus manos" (tagged
"Ciencia") and "Mariposas y Polillas, Colores en Movimiento" (tagged
"Zoología") are both correctly excluded before ever reaching Haiku,
rather than trusting its own scope judgment to catch obviously
out-of-discipline content downstream.

**Real bug found and fixed building this filter**: the first version's
lookahead scanned forward UNBOUNDED — it matched if "Artes
visuales"/"Exposición" appeared ANYWHERE later in the entire remaining
document, including inside a completely different, LATER item's own
block, not just the current one. Against the real page this barely
filtered anything (an early Ciencia/Zoología item still passed as long
as some later item in the feed happened to be real art — 6 items passed
instead of the correct 4). Fixed by bounding the lookahead to stop at
the next `<div class="views-row">`, so it only matches tematica text
belonging to the CURRENT item. A test with two items (Zoología first,
Artes visuales second) catches a regression to the unbounded version
immediately.

**Real, fully deterministic date range** — the cleanest of any source
added this session: `<time>DD/MesCompleto/YYYY</time> hasta el
<time>DD/MesCompleto/YYYY</time>`, full Spanish month names, always both
start and end present, consistent across every sampled item — no
inconsistent-phrasing problem here at all, unlike
galeriapready.cl/aninatgaleria.org/estacionmapocho.cl/
centex.cultura.gob.cl earlier the same session.

No `fixedLocation` — a genuine multi-institution, multi-comuna aggregator
(Valparaíso, Santiago, ...), same posture as
arteinformado.com/chilecultura.gob.cl. Each item does carry a real
per-item address (`field--name-field-direccion`), captured via
`placeRegex` as real, grounded text for Haiku's own comuna judgment.

**Known overlap, not a bug**: Museo Nacional de Bellas Artes items (e.g.
"Roberto Matta. Abrir la mirada") appear both here AND via the existing
dedicated mnba.gob.cl source — same real sourceUrl on both, so the
existing cross-run dedup collapses them into one row. The real
incremental value of this source is the OTHER institutions it surfaces
that don't have their own dedicated entry yet (confirmed: Biblioteca
Nacional). No `descriptionExtractor` — the listing itself already gives
title + full real date range + real address, and a shared detail-page
description container wasn't found consistently across the different
institutions' own sites in the time spent looking. Only the first page
(`?page=0`) is fetched, no `additionalPages`.

### New source: fundaciongasco.cl (2026-08-10) — Sala GASCO Arte Contemporáneo, and the cleanest source of the whole session

Evaluated at the user's request. Sala GASCO Arte Contemporáneo, Santiago
Centro (metro Plaza de Armas). WordPress with a real dedicated
"exposicion" custom post type and a genuine "Temporada Actual" (current
season) archive view — small (3 items at eval time) but fully in-scope,
no density or discipline filtering needed at all.

Listing gives real title/artist/image plus only a coarse "Mon YYYY" date
(e.g. "Mar 2026") — left as `rawDateText`, not structurally parsed (a
bare month+year can't build a real day without fabricating one, same
reasoning as estacionmapocho.cl's own MM/YYYY field earlier the same
session).

**Real, fully deterministic date recovery** (`detailDateRangeExtractor`,
matching mssa.cl/factoriasantarosa.cl's own precedent): the detail page
has an explicit `<li><span class="key">Fecha:</span> <span
class="value">DD/MM/YYYY - DD/MM/YYYY</span></li>` spec line — clean,
confirmed consistent across all 3 sampled items with no per-item
phrasing variance found. Description: `<div class="col-right">` on the
detail page holds only the real curatorial write-up, confirmed no nested
divs (same "first closing `</div>`" safety as mnba.gob.cl's own
descriptionExtractor).

### New source: aldeaencuentro.cl (2026-08-10) — GAE, a genuinely dateless source, and two generic bugs found building it

Evaluated at the user's request. GAE — Galería Aldea del Encuentro, La
Reina, Santiago (Corporación Aldea del Encuentro). Real, dedicated
"Catálogos GAE" category — good density, 10/10 sampled posts were
genuine, distinct visual-art exhibitions with substantial curatorial
write-ups.

**No date extractor at all — searched extensively, found none to
trust.** The listing's own post date is a WordPress publish date with no
cross-validation either way (unlike aninatgaleria.org, where a real
contradiction PROVED the field wrong — here there's simply no explicit
exhibition date anywhere to compare it against). Also checked the site's
"Próximas actividades" category hoping for real day-precision dates: it
does have clean, deterministic emoji-labeled fields ("📅 15 de agosto 🕚
11:00 a 13:00 hrs 📍 Galería GAE"), but that's a general activities feed
(festivals, tournaments, convocatorias, one-off workshops) — the one
art-adjacent item found there was a 2-hour companion workshop to an
exhibition, not the exhibition's own run dates. No page states an
exhibition's actual open/close dates. Left entirely to Haiku, grounded
by the real, substantial description recovered from the detail page.

Description: `<div class="post-body-inner">`. Real trap found building
this: the bare string "post-body-inner" ALSO appears as a CSS selector
in the page's own `<style>` block in `<head>` — an unanchored search
finds that wrong, earlier occurrence. Anchored on the actual `class="post-
body-inner"` attribute usage instead, which closes cleanly with no
nested divs once anchored correctly (the false match earlier made it
look like there were nested divs sweeping to the site footer, when the
real content div was clean all along).

**Real bug found and fixed generically, not aldeaencuentro.cl-specific
(1 of 2)**: `extractImgTags` only ever checked `data-src` for a
lazy-loaded image URL. This site's theme (Sneeit) uses `data-s` instead
(`src=""`, no `data-src`, real URL only in `data-s`). Added as a second
precedence tier.

**Real bug found and fixed generically (2 of 2)**: `isJunkImage`
(discover.ts) rejected a real, correctly-recovered exhibition image —
`Baner-catalogo.jpg` — because its old plain substring check for "logo"
matched inside "catalogo" (a common Spanish word, "catálogo"). Fixed
with a word-boundary check instead of `.includes("logo")`. First attempt
used `\blogo\b`, which still false-positived on the accented form —
JS regex `\b`/`\w` only understand ASCII letters, so "á" isn't treated
as a letter and a boundary gets read right before "logo" in "Catálogo"
anyway. Fixed properly with Unicode-aware lookaround,
`(?<!\p{L})logo(?!\p{L})` with the `u` flag — still catches real logo
files (`site-logo.png`, `logo.svg`), no longer false-positives on
`catalogo`/`catálogo` in either accented or unaccented form.

### New source: isabelcroxattogaleria.com (2026-08-10) — a real scope problem solved by finding a deterministic filter, and a lookahead-vs-lookbehind lesson

Evaluated at the user's request. Isabel Croxatto Galería, Santiago —
Artlogic (same platform as espacioo.com), but a much more active gallery
(87 total items vs. espacioo.com's 4).

**Real scope problem, presented to the user before building**: this
listing represents the gallery's ARTISTS wherever their work shows, not
just the gallery's own space — international venues genuinely appear
("PROXYCO Gallery | New York", "La Embajada | Madrid", "ZAZ Corner |
Times Square, New York"), alongside pure online/virtual shows ("Virtual
Exhibition", "Online Exclusive") and items whose "subtitle" field isn't
even a venue at all (curator/writer credits: "Curator | Leonardo Casas",
"Text | César Gabler"). No single reliable per-item field distinguishes
Chile-physical from international/virtual/credit-only — unlike Die
Ecke's clean "Sede Santiago" marker, there's no consistent
country/format label to positive-match on.

**Real, deterministic scope filter found when the user asked "can this
be filtered before Haiku sees it?"**: the page is organized into three
named sections via real container IDs —
`id="exhibitions-grid-current"`, `id="exhibitions-grid-past"`,
`id="exhibitions-grid-online"` — same sectioning convention as mssa.cl's
own "actuales"/"anteriores" split. Scoping to CURRENT only solves both
problems at once: it excludes 85 of 87 items as historical noise AND, in
practice, excludes the international/virtual residue too (both sampled
CURRENT items were real, current, plausibly-Chile shows) — since CURRENT
is specifically what the gallery is now actively promoting. The small
residual risk (a CURRENT item happening to be international) is left to
Haiku's own country-scope check, same backstop every other
non-fixedLocation aggregator source already relies on.

**Real regex lesson**: a per-item bounded lookahead (checking only the
gap between an item's own anchor and its own `<h2>` — the
museoschile.gob.cl technique) can't see a GLOBAL section boundary that
sits BEFORE later items' own anchors, not inside their own block. First
attempt matched 60 items instead of 2 — completely failed to exclude
PAST, since the boundary marker sits before each PAST item's anchor
tag, never between an item's own anchor and its own title. Fixed with an
unbounded negative LOOKBEHIND instead —
`(?<!exhibitions-grid-past[\s\S]*)` before the block — asserting no
PAST-section marker has appeared ANYWHERE earlier in the whole document,
which is exactly what "still inside CURRENT" means. Confirmed fast in
practice (~10ms against the full ~440KB page) despite being
unbounded-length — worth revisiting for galeriapready.cl's own
unsolved tab-boundary problem sometime, since that was ruled out earlier
the same session as "too fragile" without actually testing this exact
technique.

No `dateRangeExtractor` (English month names, same reason as
galeriapready.cl — left as `rawDateText`). No `fixedLocation` — a
genuine mixed-venue source even within CURRENT (own space + partner
venues); real per-item subtitle text captured via `placeRegex` when
present. No detail-page description fetch — the listing's own truncated
excerpt is accepted as sufficient, same posture as espacioo.com.

### New source: noticias.udec.cl/categoria/cultura (2026-08-13) — a general strategy for noisy news-category sources: measure a keyword prefilter against real history before adding

Evaluated at the user's request. Universidad de Concepción's institutional
news portal, "Cultura" category — a genuinely different shape from every
other bright source added so far: not a curated events/exhibitions feed
(unlike parquecultural.cl/chilecultura.gob.cl, both already event-only
APIs), but a general-interest news category mixing theater, orchestra/
choir, cinema, literature, sports, and institutional news in with the
real visual-art exhibitions. Raw density measured against 30 recent
posts: only ~17% were real, in-scope exhibitions — sending everything to
Haiku would mean rejecting ~5 of every 6 items, every run, forever.

**The general strategy, proposed by the user and now the playbook for any
future source with this same problem**: before adding a noisy
news-category source, pull a FULL YEAR of its real history (here: 200
real posts via the WordPress REST API, `per_page=100&page=1/2` — a
one-time evaluation query, never repeated once the source is live; the
actual `KNOWN_SOURCES` entry uses `per_page=20`, sized to the real
posting cadence measured in that same pull, not the evaluation sample
size) and test a deterministic keyword prefilter against ALL of it,
measuring real precision and recall before committing to anything:

1. Try tags/categories first (a built-in discipline filter, if the CMS
   has one) — checked here first (`Exposición`, `Galería Tránsitos
   Visuales` tags existed) but both were abandoned since 2023/April 2025,
   missing every real recent exhibition. Dead end for this source, but
   worth checking first every time — museoschile.gob.cl's `tematica`
   field and chilecultura.gob.cl's `disciplines=4` param are the cases
   where this DID work and no keyword heuristic was even needed.
2. With no reliable structured filter, build a keyword `includeFilter`
   (new `WordpressRestConfig` field, `extractors.ts`) and test it against
   the full real history: `exposici[oó]n(es)?` alone caught 27/200 posts
   at ~93% precision (nearly every hit was a genuine exhibition); adding
   whole-word `arte` (word-boundary regex — NOT a bare substring match,
   which would false-positive on `cuarteto`/`aparte`/`departamento`)
   raised recall by catching real exhibitions that never say the word
   "exposición" (e.g. "Un lugar habitual", textile art) at the cost of
   more noise (concerts, theater, podcasts also mention "arte" via venue
   names like "Casa del Arte").
3. Scan the NON-matching remainder for anything that looks like a missed
   exhibition (`muestra|galería|pinacoteca|obras de|fotografía|escultura
   |pintura|dibujo|cerámica|inaugura`-style heuristic scan, by hand, over
   the rejects) — found one real, confirmed miss this way ("Lorena
   Villablanca expone en Cecal UdeC…", which used neither "exposición"
   nor "arte"). Added `expon(e|en|ga)`/`exhib` to close it. Final
   4-pattern filter: 48/200 posts (24% of raw volume), a measured
   false-negative rate of ~1 in 30 — good enough to ship, not chased to
   zero.

This is NOT a scope decision and doesn't touch curation logic at all —
Haiku still judges every item that passes the filter with the exact same
criteria as any other source; `includeFilter` only decides what volume
reaches Haiku in the first place, same spirit as the density-vs-cost
trade-off already accepted explicitly for centex.cultura.gob.cl (~58-67%
density, no filter available there) but solved differently here because
a real filter turned out to exist.

**Real downstream finding, same run, fixed same day**: two of the real
exhibitions this filter correctly surfaced (`enforceDateCompleteness`,
discover.ts) still got rejected — both had a confirmed **closing** date
stated in prose ("permanecerá abierta hasta el 23 de septiembre") but no
confirmed **opening** date anywhere in the article (institutional news
here tends to report an inauguración as already-happened history,
without ever stating exactly when). Current policy requires either a
confirmed `openingDatetime` or a complete `runStartDate`+`runEndDate`
pair — an end date with no start satisfies neither. Mirror case of the
2026-08-13 `isCurrentOrUpcoming` grace-window fix (opening confirmed, no
end), but solved differently per Daniel's explicit call: rather than a
grace window, backfill the missing `runStartDate` from the SOURCE POST'S
OWN publish date — real, already-known data (a new
`WordpressRestConfig.publishedDateField` → `BrightSourceItem.publishedDate`
→ `discover.ts`'s `fillRunStartFromPublishedDate`, which only fires when
`runStartDate` is genuinely missing, a real `runEndDate` exists, and the
publish date doesn't land after it). Not a fabricated date — the article
is reporting the show as already open around when it was published, a
defensible approximation, not an invented one. Verified against real
data: both exhibitions ("Un lugar habitual", "Exposición aborda la
historia y protección de la niñez…") now insert correctly, with the
`[FILTRO DE CÓDIGO]` tag left in `curation_reasoning` for transparency.

### Cross-source dedup: two more real gaps found by a manual curation audit (2026-07-29)

A user-requested audit against real production data (`docs/roadmap.md`'s
Phase 1a punch list) found 8 exhibitions at the same physical MAC -
Quinta Normal venue duplicated — 16 rows instead of 8, one copy from
arteinformado.com and one from uchile.cl. Two independent, stacked bugs,
both in `event-discovery/run.ts`'s cross-run fuzzy dedup
(`titlesByLocationDateOnly`, `locationDateOnlyKey`):

1. **The fuzzy bucket required an EXACT placeName string match to even
   compare titles.** arteinformado.com calls the venue "MAC - Museo de
   Arte Contemporáneo", uchile.cl calls it "MAC - Quinta Normal" — same
   real venue, worded differently, so the two rows never landed in the
   same bucket and `isLikelySameTitle` never got a chance to compare
   "Vestiario" against "Exposición 'Vestiario' en el Museo de Arte
   Contemporáneo". Fixed by dropping placeName from the bucket KEY
   (comuna + date only, same posture as before place_name was ever added)
   but not from the dedup DECISION — a new `placeNamesLikelySame`
   (`lib/event-filters.ts`) checks it leniently instead (≥1 shared
   significant word after stripping the same generic venue-type
   vocabulary `isLikelySameTitle` already strips — "mac" alone is enough
   to connect the two spellings above). Deliberately a lower bar than
   title matching's ≥2-shared-word floor: short venue names would
   otherwise never clear it. Still required alongside a real title match,
   not instead of one — dropping placeName from the bucket key with NO
   placeName check anywhere would have reopened the exact false-merge
   case `place_name` was added to prevent in the first place (two
   *different* venues sharing a comuna, a near-identical title, same day
   — this file's own existing test seeds exactly that scenario).
2. **The date-only bucket key prioritized `openingDatetime` over the
   run-date range** — found immediately after fixing (1), writing the
   regression test: the two real duplicate rows had IDENTICAL
   `run_start_date`/`run_end_date`, but only the arteinformado.com copy
   also had a confirmed `openingDatetime`. With opening-date prioritized,
   the two rows' date-only fingerprints came out as `"2026-04-24"`
   (opening day) vs. `"2026-04-25|2026-08-23"` (run range) — different
   buckets, so (1)'s fix alone still couldn't have caught them. Flipped
   the priority: prefer the run-date range when both `runStartDate` AND
   `runEndDate` are present, fall back to `openingDatetime` only for a
   candidate with no separately-stated run range at all (a bare
   inauguración). `locationDateKey` (the STRICT exact-match tier) keeps
   its original opening-date-first priority unchanged — only the fuzzy
   bucket's coarser key changed.

`ExistingEventInfo` gained a `placeName` field to make (1) possible —
every construction site (`loadExistingKeys`'s `toInfo`, the REPLACE and
fresh-insert paths) now carries it through.

**Production cleanup**: the 16 duplicate rows found were resolved by hand
via the existing tier-1 rule (confirmed opening wins) — all 8
arteinformado.com copies had one, none of the 8 uchile.cl copies did, so
the 8 uchile.cl rows were deleted directly (not a code path, a one-time
manual SQL cleanup after the audit).

### `nullifyAggregatorSourceUrls` silently dropped ~13 real Universidad de Chile exhibitions every run (2026-08-10)

Found via a user-requested audit of a real production run. The heuristic
(`discover.ts`) nulls a candidate's `sourceUrl` whenever 2+ approved
candidates in the same batch share it — meant to catch a bright-source
page whose markup lacks a per-event parser (Haiku only had one shared
listing URL to cite, no way to point at each event's own page). But
`artes.uchile.cl`/`uchile.cl` are a rolling 30-day agenda that lists the
SAME real exhibition once per day it's still open — each repeated block's
`titleLinkRegex` correctly resolves the identical, correct per-event
detail page, not a collision. The old version nulled that legitimately-
shared URL anyway (2+ occurrences alone was treated as proof of a
collision), which then made `enforceSourceUrlInvariant` reject every one
of those candidates — silently, since `rejected_candidates` only records
a row when `sourceUrl` is non-null, so this didn't even show up as a
visible rejection anywhere.

**Fix**: only null the shared URL when the candidates sharing it report
DIFFERENT titles (`normalizeTitle`-compared) — the actual signal that a
page hosts multiple distinct events, not just a shared URL by itself. The
same real title repeated under the same URL is the same event reported
multiple times, not an aggregator collision; the existing cross-run dedup
(`run.ts`) already collapses the repeats into one insert once the URL
survives.

## New source: Instagram via Apify, an isolated pipeline for many independently-paced accounts (2026-08-12)

Instagram itself blocks anonymous/headless fetch (bio + ~1 post, then a
hard login wall — same shape already confirmed for Facebook). After
evaluating Meta's Graph API (requires Business/Creator accounts — doesn't
fit informal, self-convened art spaces), third-party scraping services,
and a standalone scraper, the decision (with Daniel) was **Apify**
(`apify-client`, actor `apify/instagram-post-scraper`), with an explicit
policy: only public accounts, never private (both an editorial decision
and a real technical limit — the actor never logs in, so it can't reach a
private account at all).

**Architecture: its own pipeline, not a `KnownSource`** — same precedent
as MAVI (`mavi-headless.ts`) and Google Alerts, for two reasons. Technical:
`KnownSource`/`knownSourceDomain` (`lib/known-sources.ts`) dedupes by bare
hostname, so two Instagram accounts under `instagram.com` would collide
there — rather than patch that bug to force Instagram in, it lives in its
own list, indexed by `username`. Risk-shaped: keeping this isolated makes
the whole source trivially pausable/disableable without touching anything
else, given its different risk profile (third-party scraping of a
platform that actively blocks it) versus a plain site fetch.

**Files**: `lib/instagram-accounts.ts` (the hardcoded, documented account
list — `{username, note, addedAt, fixedLocation?}`, same "note" convention
as `KnownSource`), `lib/apify-instagram.ts` (the Apify wrapper — one
`apify-client` call per run covering ALL due accounts at once, not one
call per account), `lib/instagram-item.ts` (maps `ApifyInstagramPost` →
the shared `BrightSourceItem` shape, so `curateBrightSourceItems`
(`discover.ts`) judges every post with the exact same scope/date criteria
as any other bright source — no new prompt), `instagram-discovery/run.ts`
(orchestrator), `instagram-index.ts` (entrypoint),
`.github/workflows/instagram-bright-sources.yml` (its own cron, Sun+Wed
~08:17 UTC — offset from the main run and the other bright-source crons;
minute moved off :00 the same day as the 2026-08-23 Monday→Sunday shift,
see the headless-bright-sources.yml note above).

**`fixedLocation`** (`{location, placeName}` on an account's config) — set
only when the account is confirmed to operate from a single fixed
physical venue (verified via WebSearch when the address/comuna is
ambiguous); left unset for accounts that promote activities across
several different venues (a university department, a multi-venue
institution), so Haiku infers the location per-post instead, same posture
as a real aggregator. When set, it's NOT a hint — `instagram-item.ts`
assigns it directly to every post from that account, overriding whatever
Haiku might otherwise infer; setting it for a multi-venue account would
silently mislabel posts about a different real venue.

**Flat cadence, every account, tied to the cron's own schedule**
(`instagram-fetch-state.ts`) — changed 2026-08-24 from an earlier
escalating ladder (7 → 14 → 21 → 28 → semestral → inactive) that turned
out to be solving a cost problem that doesn't really exist: a quiet
account returns 0 results whether checked often or rarely, so per-account
gating buys nothing once the cron itself has a fixed cadence. Checking
every account on every cron fire instead of on a stretched-out per-account
schedule also closes a real gap: `RESULTS_LIMIT_PER_ACCOUNT` (5) could
silently miss posts on an account that posted more than 5 times since its
last (infrequent) check. The dormancy backstop from the old ladder is
kept: an account with nothing new for enough consecutive checks (tied to
real elapsed time, ~6 months of silence — recalculated each time the cron
cadence itself changes) is marked inactive so a genuinely dead/abandoned
account doesn't get polled forever — same `bright_source_fetch_state.is_inactive`
mechanism as before, just a simpler path to get there.

**Cadence history and the real Apify cost limit (2026-08-30):** the cron
itself moved from twice-weekly (Sun/Wed) → every-2-days on 2026-08-26 (2
genuine same-day inauguraciones were lost in the Sun→Wed gap, already
expired by the time the next run saw them) → back to twice-weekly
(Sun/Wed) on 2026-08-30, after Apify's real $5/cycle free-tier usage
limit was hit mid-cycle (confirmed against `platform_cost_snapshots`:
~$0.75/run against the full ~145-account registry with no per-account
gating, projecting to ~$11/month at every-2-days — next Apify reset
2026-09-13). Daniel's explicit call: no real usage signal yet (Instagram
followers, web visitors, newsletter subscribers) to justify paying past
the free tier, so cadence trades back some same-day-inauguración coverage
for staying free — revisit once there's a real usage signal.
`ZERO_YIELD_CHECKS_BEFORE_INACTIVE` moved with it: 52 (weekly) → 90
(every-2-days, keeping the same real ~6-month dormancy window) → back to
52 (twice-weekly).

Same day, a second real fix: `instagram-discovery/run.ts` shares ONE
Apify call across every due account, using the OLDEST per-account cutoff
as the single shared `onlyPostsNewerThan` (see `apify-instagram.ts`'s own
comment). A newly-added account (no `last_fetched_at` yet) fell back to
`DEFAULT_INTERVAL_DAYS` — 7 days, regardless of the real cadence —
dragging that shared window wide open for every OTHER account too,
re-fetching (and re-billing) posts they'd already had seen days earlier;
confirmed directly in a real run's own log line ("N post(s) already seen,
skipped before curation"). `DEFAULT_INTERVAL_DAYS` dropped 7→4, matching
the real worst-case Sun/Wed gap (Wed→Sun) exactly — no coverage lost for
a newly-added account, just no more unnecessarily-wide fallback dragging
everyone else's shared call.

**Cadence, third change — daily Mon-Sat, measured this time (2026-09-13):**
after the 2-week Apify blackout (Aug 30 → Sep 13, the $5 credit exhausted
on day 17 of the cycle) Daniel noticed the coming week looked empty of
inauguraciones. Post creation times decoded from each approved event's
Instagram shortcode (the media id embeds a timestamp; validated against
known post dates) gave the first real picture of how venues announce:
median lead 6 days, but 27% of posts land 1-4 days before or on the day;
posting peaks Friday (28%) and is near zero on weekends; openings cluster
Thu-Sat (78%). Simulating cron cadences against those timestamps: Sun/Wed
saw only **74%** of inauguraciones before they happened (mostly Friday
posts about Saturday openings, first seen on Sunday); daily Mon-Sat sees
**~93%**; Sunday posts are 2%, not worth a 7th run. On cost: Apify's
`instagram-post-scraper` is pay-per-event, $0.0017 per post written to
the dataset, no per-run or per-profile charge (confirmed from Apify's
public store API), and each account's cutoff is its own last fetch — so
extra runs re-fetch nothing; the free-tier pressure is the registry size
(~175 accounts ≈ $5/cycle either way), not the cadence. Daniel's call:
accept a short blackout at the end of a cycle rather than pay; municipal
accounts (the bulk of the volume) are NOT pruned yet — 13 valid events
came from 10 of them, and the 26 with zero yield were added right before
the blackout and hit hardest by the collab-post bug (#518), so they get a
fair re-measurement around 2026-09-27/30 first. Watchdog `max_gap_hours`
120 → 54; `ZERO_YIELD_CHECKS_BEFORE_INACTIVE` 52 → 156 (same ~6 months at
6 checks/week).

**The shared-call re-billing leak, actually fixed (2026-09-13):** the
7→4 change above only shrank the leak. `instagram-discovery/run.ts` now
groups due accounts by cutoff *date* (`groupAccountsByCutoff`) and makes
one Apify call per group, each with only its own accounts — a normal run
is still one call, but a newly-added or lagging account no longer drags
everyone else's window back (2026-08-26: 93 of 145 fetched posts were
already seen and had been billed for nothing). A group whose call fails
leaves only its own accounts' fetch state untouched. Same day, Daniel's
rule for gaps: an account's lookback is capped at `MAX_LOOKBACK_DAYS = 7`
whatever its `last_fetched_at` says — measured on the catch-up run, posts
older than 7 days yielded 8 expos and one future inauguración while the 9
inauguraciones they announced had already expired regardless; since the
calendar is about inauguraciones, that tail isn't worth fetching. 7 also
matches `OPENING_ONLY_GRACE_DAYS`.

**Pre-Haiku deterministic filter** (`instagram-item.ts`'s
`isCaptionWorthCurating`, added 2026-08-24) — catches two patterns found
by reviewing real `rejected_candidates` reasons for this pipeline before
they ever reach Haiku: a caption too thin to describe a real event
(under ~30 chars — mirrors `selection.ts`'s `MIN_DESCRIPTION_LENGTH` bar)
and an unambiguous "lanzamiento de libro"/"presentación de publicación"
phrase (seen twice in real rejections, never once a false positive).
Deliberately does NOT keyword-filter on "taller" or "concierto" despite
both appearing often in real rejections — too risky: real venue names
include "taller" (`@wall.galeriataller`), and "concierto"/"conversatorio"
sometimes appear as a side detail inside an otherwise-valid exhibition
post, not the whole point of it. The actual dollar savings from this
filter are marginal (Haiku cost for this pipeline is already ~$0.02-0.05
per run) — the value is precision, not cost.

**Evaluation playbook for adding a new account** (used ~40 times
2026-08-14, see the entry below): fetch 5-6 real recent posts (no date
filter) via a throwaway script, check (a) how many are genuinely the
account's own — since 2026-09-15 a post is attributed to `ownerUsername`
first and, failing that, to the first registered account among its
`coauthorProducers`, so a collab post co-authored with a registered
account counts as that account's own (it chose to publish it on its
feed; the old owner-only match was silently dropping 30% of a real run,
see the shadow-pilot entry for 2026-09-13 and the correction under
2026-09-15). The one thing this can no longer catch on its own is a
mistyped/dead handle whose Apify fallback content lists the requested
profile as a co-author — so
this evaluation step is where a wrong handle must be caught, (b) content-type mix (clean exhibition-opening announcements
vs. workshops/talks/convocatorias/institutional-news/recaps — all
correctly rejected by Haiku's existing scope judgment already, proven
repeatedly), (c) date completeness, (d) single-fixed-venue vs. touring/
multi-venue for the `fixedLocation` call. Reject outright for: dead (no
real post in the past year or so), a commercial sales gallery or auction
house (no exhibitions, just product/lot listings), a workshop mislabeled
as a "galería", wrong country, or a pure content/criticism account that
doesn't itself host events.

### Cross-source dedup: same venue + same season dates isn't always the same event (2026-08-12)

A user-requested audit found two more real, distinct MAC - Parque
Forestal exhibitions ("Obras extraordinarias", "El ángel de la historia"
de Eugenio Téllez, both artes.uchile.cl) silently dropped as "duplicates"
of an earlier-inserted third one ("Nazca/Sudamericana") — all three
genuinely different shows, sharing only the fact that MAC runs a whole
"temporada" where several exhibitions open and close on the same
institutional dates (11 jul → 11 oct 2026). Two independent dedup tiers
in `run.ts` both had the same underlying vulnerability:

1. **`seen.locationDates`** (the STRICT location+date fingerprint,
   scoped to events already stored from a PAST run — see the 2026-07-23
   comment above it) treated an exact venue+date match as sufficient
   proof of "same event," no title check at all. Fine when only one real
   event can plausibly hold a given venue+date combo; false when a venue
   runs several concurrent shows on the same season dates. Fixed:
   `seen.locationDates` is now list-valued (`Map<string,
   ExistingEventInfo[]>`, since one venue+date combo can legitimately
   hold several real events) and requires `isLikelySameTitle` too, same
   posture the fuzzy tier already had.
2. **The fuzzy tier itself** (`titlesByLocationDateOnly`) has the exact
   same vulnerability for a subtler reason: `isLikelySameTitle` alone
   isn't safe here, because uchile.cl/artes.uchile.cl bakes the venue's
   own name straight into every title ("Exposición 'X' en el MAC Parque
   Forestal") — that shared venue-name text alone is enough to pass the
   ≥2-shared-word/Jaccard-or-overlap threshold even for two completely
   unrelated exhibitions, confirmed directly: `isLikelySameTitle` returns
   `true` for "Nazca/Sudamericana" vs. "Obras extraordinarias" once both
   titles carry "... en el MAC Parque Forestal".

**Fix**: new `isLikelySameTitleIgnoringPlaceName(a, b, placeName)`
(`lib/event-filters.ts`) strips `placeName`'s own significant words from
both titles before running the same Jaccard-or-overlap comparison
`isLikelySameTitle` already uses — both dedup tiers now call this instead
of plain `isLikelySameTitle`. The San Felipe case that originally
motivated the strict fingerprint tier (2026-07-18, three differently-
punctuated titles for the same real event, no venue name embedded in any
of them) still passes fine, confirmed by a regression test — this closes
a real gap without reopening that one.

## New source: Google Alerts ("inauguracion de arte"), a real free discovery channel (2026-08-14)

Daniel had a personal Google Alert ("inauguracion de arte", Chile-scoped)
running for a while — evaluated at his request against ~20 real days of
its own history (both the daily email digest and its own "ver más" full
history page). Real density: far higher than any single bright source
added this month, with genuine national geographic spread (Arica,
Iquique, Temuco, Los Andes, Valparaíso, Concepción, Punta Arenas...) in
ONE feed, complementing both the comuna-by-comuna Tavily search (25/week
batch) and every single-site bright source.

**Delivery method, deliberately not email**: two alternatives considered
first — Gmail API (OAuth2, reusing the same Google Cloud project already
used for admin login) and IMAP (an app password) — both require reading
Daniel's actual mailbox. Switching the alert's own delivery to **RSS
feed** instead avoids that entirely: it's a plain, unauthenticated URL,
same "just fetch it" shape as every other bright source, no mailbox
access, no OAuth consent flow. The feed URL itself embeds a
Google-account-linked numeric ID, so — unlike a public gallery listing
page — it's treated with the same caution as a real secret:
`GOOGLE_ALERTS_FEED_URL` (env var / GitHub Actions secret), never
hardcoded into `known-sources.ts` (this repo is public).

**Real, structural difference from every other bright source**: each
entry links to a DIFFERENT, unrelated domain — a different news outlet
per story, not one consistent site. No per-site extractor is possible.
Own isolated pipeline (`google-alerts-discovery/`), same precedent as
MAVI/Instagram, reusing the curation/insertion pipeline unchanged.

**Feed shape** (`lib/google-alerts.ts`, real Atom XML, not the RSS 2.0 the
"Feed RSS" label implies): each `<entry>` gives a title, a Google
tracking-redirect link (the real article URL lives in its own `url` query
param — needs unwrapping), a short keyword-highlighted snippet (too thin
to curate reliably alone), and `<published>` (when Google's crawler found
it, not the exhibition's own date). Double HTML-entity-escaping found and
handled: the raw `<content>` text is XML-escaped around text that's
ITSELF HTML (`&lt;b&gt;` for a keyword-bold tag), so it needs one decode
pass before the usual tag-strip-and-decode (`collapseWhitespace`) can
run — `decodeHtmlEntities` exported for this specific reuse.

**No per-site description extractor is possible** (every entry, a
different domain) — reuses `sources.ts`'s existing generic
whole-page-flatten fallback (`fetchHtmlPageFallback`, already what every
extractor-less bright source falls back to) for every entry, not just
approved ones, since the feed's own snippet alone isn't enough to curate
on. Exported and given an injectable `fetchImpl` parameter (defaulting to
the real `fetch`, every other existing caller unaffected) specifically so
this new orchestrator's own tests don't need real network calls.

**No images from the feed at all** — same generic page fetch recovers one
via `filterKnownSourceImages(extractImgTags(...))`, same mechanism.

**Cadence**: none (since 2026-08-24, same as every other bright source —
see "Dual cadence" above) — runs every time its own weekly cron fires.
The feed's own identity is tracked as a fixed key string
(`google-alerts://inauguracion-de-arte`),
never the feed URL itself (keeps the personal-data-adjacent URL out of
any logged/stored value beyond the runtime env var).

**Real end-to-end verification** (local Supabase, real feed, real
Anthropic curation, 2026-08-14): 7 entries fetched, 1 article blocked the
plain fetch (403, degraded gracefully to the feed's own snippet rather
than losing the candidate), 2 genuine exhibitions inserted (ArtePuerto
2026, Valparaíso; a CONAF photography exhibition, Iquique). Also
confirmed, incidentally, that this new source correctly triggers
curation-policy.md's institutional-religious-venue exclusion (a Vatican
Dicastery-organized triennial, rejected) with zero source-specific code —
same shared curation pipeline as everything else.

## Instagram accounts: 17 added, 5 real bugs found in one evaluation session (2026-08-14)

Following the playbook above, ~40 Daniel-proposed usernames evaluated in
one session; 17 added (`instagram-accounts.ts`): mugupla, mamchiloe,
arte_uah, institutodearte.pucv, casavaras, liquenlab_magallanes,
casa_arpa, valpocultura, espaciovilches, galerialasala, omagaleriarte,
artequin, factoriasantarosa (Instagram, ALONGSIDE the existing
factoriasantarosa.cl bright source — same real venue via two mechanisms,
cross-source dedup handles the overlap), galeriamacchina,
galeria_gabriela_mistral, espacio_o (Instagram, alongside espacioo.com,
same reasoning), mssachile. Rejected candidates and why (dead, commercial/
auction/workshop-not-gallery, wrong country, low density) are NOT
repeated here — full list lives in memory
(`project_instagram_accounts_evaluated_2026_08_14`), not this doc, since
"why we didn't add X" doesn't inform future engineering decisions the way
a real bug does.

**Bug 1 — `publishedDate` never backfilled for Instagram.**
`fillRunStartFromPublishedDate` (`discover.ts`) — backfills a missing
`runStartDate` from a real, non-fabricated `BrightSourceItem.publishedDate`
when only a closing date is confirmed — existed for `noticias.udec.cl`
(WordPress `date` field) but `instagram-item.ts` never populated
`publishedDate` at all. Found via factor__f's real "Formas de habitar la
materia" post (closing date confirmed, no opening date anywhere). Fixed
by mapping it from `ApifyInstagramPost.timestamp`.

**Bugs 2-3 — informal-caption dedup gaps, two iterations, one real
regression caught.** `isLikelySameTitle`'s jaccard/overlap ratio, tuned
for consistent aggregator titles, is too strict for two differently-
worded social captions about the same real opening (found via factor__f's
"BOTÁNICA": 2 posts → 2 DB rows). A first fix (new `titlesByLocationDateOnly`
+ "≥1 shared word, no ratio" tier) missed a second, related case
(hifas.galeria's "Cartografía del Fuego": the backfilled `runStartDate`
from bug 1 differed per-post, so even the coarser date bucket didn't
match) — fixed by adding `titlesByPlaceName` (keyed on placeName alone)
matching on `runEndDate` equality instead. Dropping the ≥1-word floor
(not just the ratio) then broke a PRE-EXISTING regression test (MAC -
Parque Forestal, see 2026-08-12 above) — traced to the fixture prefix
`__test__` surviving tokenization as a "shared word," proving the ≥1-word
threshold was unsafely weak in general, not just for that test artifact.
Final: `isLikelySameTitleWithoutRatio` (`lib/event-filters.ts`), restored
≥2-shared-word floor, new `sameVenueMatch` dedup tier in `run.ts`.

**Bug 4 — a real production-severity crash: UTF-16 surrogate-pair
truncation.** Found via mugupla's emoji-dense captions. Plain
`.slice(0, TITLE_MAX_LENGTH)` truncates by UTF-16 code UNIT, not
character — landing mid-surrogate-pair produces a lone unpaired
surrogate, which the Anthropic API's JSON parser rejects outright (400,
"no low surrogate in string"). Uncaught, this killed the ENTIRE batch
curation call, not just the one bad candidate — every other due
account's results in the same run, lost. Fixed with `truncateSafely`
(`extractors.ts`, spread-operator code-point iteration, can't split a
surrogate pair), applied in `instagram-item.ts`'s title truncation and
(same latent risk, found proactively) `sources.ts`'s 4000-char
whole-page-flatten fallback (used by Google Alerts and any
extractor-less source).

**Bug 5 — "Chiloé" not recognized as a Chilean location.**
`isChileanLocation`'s whitelist (`lib/locations.ts`) had every comuna and
region name but not "Chiloé" itself — a real provincia, not a comuna, so
never in the `regions`-table snapshot the list was generated from.
mamchiloe's own museum caption self-identifies as "Chiloé" (matching its
username), so a real, complete, dated exhibition got code-rejected as
"not Chilean." Fixed by adding "chiloe" to `CHILE_MARKERS` — safe since
that list only decides Chilean-or-not, not which comuna (`matchRegionId`
stays comuna-only, `region_id` correctly stays null rather than
fabricating a comuna).

**Bug 6 — a decorative first line collapsed every title to the same
string.** institutodearte.pucv's captions all open with a lone "•" before
the real title; `toBrightSourceItem`'s "first line" title extraction took
that literal "•" as the title for every single post — useless in the UI,
and worse, it caused a false title-exact-match dedup collision between
two genuinely different real exhibitions (Hiperia, Cómo ordenar un
miedo), silently dropping one. Fixed: `instagram-item.ts` now takes the
first line containing at least one letter/digit (Unicode-aware), not the
literal first line.

**A known, deliberately UNFIXED gap — MSSA's "highlight post" pattern.**
Museums that post several content-marketing highlights about individual
rooms/artworks within ONE running exhibition, each with genuinely
disjoint captions (0-1 shared significant words pairwise, since
"exposición" itself is a stopword), produce multiple DB rows for the same
real exhibition despite an identical placeName + exact `runEndDate`.
Structurally indistinguishable, by word-overlap alone, from the MAC -
Parque Forestal regression case above (two genuinely DIFFERENT
exhibitions sharing a venue's season dates) — any fix relaxing the title
check for an exact venue+date match would directly reopen that
regression. Documented in `run.ts` next to `sameVenueMatch` as an
accepted, bounded cost (a duplicate real listing is noise, not
fabrication; a moderator can merge via the admin "Quitar" action) rather
than risking the known-good regression guard. Confirmed live in
production the same day: MSSA's real "América despierta" exhibition
produced 3 separate rows in one run.

**Bug 7 — a recurring weekly-column label won the quoted-title race,
found 2026-08-28 via @antennaorg.** `extractQuotedTitle` picked the
EARLIEST quoted span in the caption, but Antenna's own captions
quote their fixed column name first ("Viernes de Antenna Recomienda"),
ahead of the actual exhibition title quoted further down ("La deriva de
una línea y otros vértigos") — every post from this account was titled
with the column name, not the exhibition. Fixed: `extractQuotedTitle`
now collects every quoted span in the caption (not just the earliest per
quote style), sorts by position, and skips any candidate matching a
day-of-week + "de" pattern (`DAY_ROUNDUP_LABEL_PATTERN`) — never a real
exhibition title — falling through to the next quote. Not retroactive:
only the one already-published event (id `0b9ba5ee-...`) was corrected
by hand in production; older posts from this or other roundup-style
accounts weren't re-swept. PR #441.

## Instagram accounts: 10 added in one session, no new pipeline bugs (2026-08-18)

A different session shape than 2026-08-14 above: ~28 Daniel-proposed
usernames evaluated one at a time in chat, following the same playbook
(fetch 5-6 real recent posts, no date filter, via a throwaway script),
but purely a curation/evaluation pass — no code changes to the discovery
pipeline itself this time.

**10 added** (`instagram-accounts.ts`): studio_globo_urbano (multi-venue,
Galería Condell + Tienda Makers), wall.galeriataller (Talca),
casona_lagoslira (Santiago), colinagaleria (Colina, municipal),
galeriauct (Temuco, Universidad Católica), centroamigosdelarte (Talca —
second real space confirmed in that comuna alongside wall.galeriataller),
casadelartediegorivera (Puerto Montt), loica_arte (Valparaíso),
valparaisocasaarte (Valparaíso), fundacioncultural561 (Ovalle). Also
completed a pending quality audit on atacama_artgallery (added 2026-08-13,
had not yet had its first real production run) — confirmed real: not a
fixed gallery but a touring themed exhibition organized by Activo
Festival.

**A recurring evidence pattern, distinct from the 2026-08-14 batch**:
several of today's additions had ZERO qualifying posts in their own feed
within the sampled window — the evidence came entirely from OTHER
accounts (artists, curators, partner organizations) tagging or mentioning
the venue with real dates. `casona_lagoslira` and `casadelartediegorivera`
are the clearest cases — added anyway given independently-confirmed real
exhibitions, but flagged in their own notes as an operational risk worth
watching: if the venue's own feed genuinely posts rarely, per-account
Apify fetches keyed on that `username` may under-deliver relative to what
the venue actually hosts. Revisit after a few real production runs.

**Two handles failed to resolve** (`extension_utalca`, `vinvulacion_ufro`,
and later `fencuentrosur`) — Apify's actor silently fell back to
unrelated content (once, traceable to hashtag-adjacent fallback content)
rather than erroring cleanly, for what's most likely a wrong/mistyped
handle or a private/deleted account. Worth a real fix if this recurs:
today it was caught only by manually noticing the returned `ownerUsername`
never matched the requested account. **Since 2026-09-15** attribution
goes through `coauthorProducers` (confirmed populated at the `basicData`
detail level — 76 of 141 real posts carried it on 2026-09-15), so
fallback content that doesn't list the registered account as a co-author
is still skipped as "unexpected owner"; the earlier plan to trust
`inputUrl` turned out moot because the actor never sets it on a real
post (see the 2026-09-15 entry).

**Verified same-day in production** (`workflow_dispatch` run of
`instagram-bright-sources.yml`, real cost $0.022): 3 of the 10 new
accounts (studio_globo_urbano, wall.galeriataller) already had due,
curatable content — both real exhibitions evaluated in chat ("REFUGIO",
"MURMULLOS") were approved and inserted on the very first fetch, exactly
matching the manual evaluation.

**On "artesanía" as a scope question, left open**: one candidate
(artesaniasdechile) sits genuinely on the boundary between crafts/
artisanry and fine-art exhibitions — checked both `curation-policy.md`
and `overview.md`, neither takes a position either way. Not added,
pending an explicit editorial call from Daniel.

## Cross-source axis safety net (2026-09-07)

Replaces the **cross-source curation conflict escalation** that lived
here from 2026-07-30 to 2026-09-07. The editorial rationale for the
change — including the full breakdown of all 15 conflicts the old flow
produced — is in
[curation-policy.md](curation-policy.md#cross-source-axis-safety-net--replaced-the-escalation-flow-2026-09-07);
this section covers the mechanics.

**The gap this has always addressed** (unchanged): the same real
exhibition ("Existen otros mundos, pero están en este", MAC Quinta
Normal) was simultaneously **approved** via arteinformado.com's vague
description and correctly **rejected** under the Religion axis via
uchile.cl's more detailed one. Haiku applies the axis correctly whenever
it actually sees the disqualifying text — the gap was that nothing
compared a new candidate against an EXISTING decision on likely the same
real event from a different source URL.

**Detection** (unchanged from the 2026-07-30 design):
`findConflictingApprovedEvent` / `findConflictingRejectedCandidate` in
`apps/curator/src/event-discovery/run.ts`, run from `insertCandidates`
before either insert branch, only ever against the OPPOSITE existing
status. A match needs all of: similar title (`isLikelySameTitle`), same
`region_id`, anchor dates within ±30 days (`isWithinAnchorWindow`), and a
DIFFERENT `source_url`. The approved-side check additionally compares
`place_name`; the rejected side can't, since `rejected_candidates` never
stored one.

**Action** (this is what changed). Instead of recording a row and
emailing the site owner an Accept/Reject pair of one-time-token links:

- New candidate **approved**, existing rejection **named an axis** → not
  published, outcome `axis_blocked`.
- New candidate **approved**, existing rejection named **no** axis →
  proceeds normally through the ordinary dedup path. This is the common
  case (14 of the 15 historical conflicts) — a metadata-completeness
  difference, not an editorial one.
- New candidate **rejected on an axis**, conflicting event **already
  approved and published** → that event is soft-removed
  (`removed_at`/`removed_reason`, the same columns the admin "Quitar"
  button writes, so it stays visible and reversible in admin).

**Schema** (migration
`20260907030000_replace_escalation_with_axis_safety_net.sql`) —
**additive only**: it adds `rejected_candidates.rejection_axis`
(nullable, CHECK-constrained to the five axis values) and drops nothing.
The `curation_escalations` table stays in the schema, orphaned on
purpose: no code reads or writes it any more, but its 15 rows are the
historical record of what the escalation flow produced. The code half IS
deleted — the `supabase/functions/curation-escalation-decide` Edge
Function and `lib/notify.ts`'s
`sendEscalationEmail`/`buildEscalation*` builders.

**Where the axis comes from**: Haiku reports it in a `rejectionAxis`
field on its own curation output, added to both prompt schemas via
`packages/curation-policy`'s `REJECTION_AXIS_POLICY`. It is a *report* on
the decision, never an input to it, and the exclusion rules themselves
are unchanged. It has to be structured rather than regex'd out of the
reasoning prose because that prose mentions the axes in both directions
— as of 2026-09-06 roughly a fifth of axis-mentioning rejection reasons
used the word only to rule the axis OUT.

**Fails open**: `isRejectionAxis` coerces anything that isn't exactly one
of the five values to null, and a null axis means no action — i.e.
exactly the plain "keep the existing decision" default. That covers every
`rejected_candidates` row written before this migration (no backfill;
they age out via the existing 90-day prune).


## Shadow-mode model comparison pilot (2026-09-04)

Daniel wanted to explore whether a free OpenRouter model could replace or
supplement Haiku for curation, mainly for cost (once a country beyond
Chile is added, real volume could scale meaningfully). Before touching
any real decision path, validated the idea offline first
(`apps/curator/scripts/compare-haiku-qwen.ts`, throwaway, not wired into
any pipeline): re-scraped ~20 already-approved events' `source_url` to
reconstruct an input block, ran the exact same system prompt through both
Haiku and a candidate model via OpenRouter, and diffed the verdicts.

Real findings from that offline comparison, across `qwen/qwen3.8-flash`,
`inclusionai/ling-3.0-flash-fin:free` (a finance-tuned model, poor fit,
quickly dropped), and `minimax/minimax-m3:free`:

- **Qwen3.8-flash** emits a genuine hidden "thinking" content block
  (confirmed via the raw OpenRouter response — a separate `type:
  "thinking"` block, billed via `usage.output_tokens_details.thinking_tokens`),
  10-20x more output tokens than Haiku for the same task. Neither
  OpenRouter's `reasoning: {enabled: false}` param nor an explicit
  system-prompt instruction ("no razones paso a paso") suppressed it —
  the model's own thinking block once literally acknowledged the
  instruction while ignoring it. Still net cheaper than Haiku in real
  dollars (lower per-token price outweighs the extra volume), but
  unpredictable output length and a real reliability problem: Qwen's
  OpenRouter routing (without a BYOK Alibaba key) uses a free shared
  upstream pool that returned sustained `429 rate_limit_exceeded` for
  many minutes during testing — a real availability risk a production
  cron can't tolerate.
- **`minimax/minimax-m3:free`** had no hidden-reasoning problem (output
  tokens comparable to Haiku's) and ran 20/20 with zero errors across two
  full batches. ~65-70% exact agreement with Haiku on real re-curated
  events; manually fact-checked all 6 disagreements in one batch against
  the actual source pages — Haiku was right in 2 (both a self-inflicted
  `locationQuote` citation miss on minimax's side, source location was
  genuinely clear), minimax was right in 4 (one Haiku `sourceUrl`
  extraction miss, three were real Haiku date-vigency errors — approving
  an already-expired exhibition, in one case with an internally
  contradictory date claim). Encouraging, but n≈20-40 total is still far
  too small to trust on the axis that matters most: sensitivity judgment
  (dictadura/autoritarismo) — in one direct comparison, minimax agreed
  with Haiku's framing of a critical-not-celebratory curatorial piece
  about the Pinochet era; Qwen, on the same case, disagreed and rejected
  it for insufficiently explicit critical framing. That axis is an
  editorial call (`docs/curation-policy.md`), never something to resolve
  by benchmark score.

**Decision**: don't swap curation models yet. Instead, a phased,
low-risk pilot — Haiku stays the only model whose result is ever
inserted into `events`; a free model runs in **shadow mode**, same
input, purely logged for comparison, no effect on production output.

**What shipped** (PRs #488, #489): `apps/curator/src/lib/model-comparison.ts` —
`createShadowClient()` reads `OPENROUTER_API_KEY`/`SHADOW_MODEL_ID` (default
`minimax/minimax-m3:free`) and no-ops entirely if the key isn't set (ships
dark until the secret is added). `runShadowCuration()` re-runs the same
`curate()`/`curateBrightSourceItems()` call with the shadow client
alongside the real one, comparing `status` and `sensitivityTags`, and
persists every comparison to a new table (`shadow_curation_comparisons`
— pipeline, label, model, real/shadow status, agree, tags, error; RLS
with no policies + `service_role` grant, same posture as
`discovery_run_summaries`) plus a `[event-discovery][shadow-mode]`
console line for immediate GitHub Actions log visibility.

Wired into the two paths that actually run automatically today (see
"Dual cadence" above — the per-comuna Tavily loop is dormant on the real
cron, only fires via manual `workflow_dispatch`, so it was deliberately
left out of the pilot): the bright-source fallback loop in
`event-discovery/run.ts` (both the `curateBrightSourceItems` extractor
path and the raw `curate()` fallback) and `instagram-discovery/run.ts`'s
`curateBrightSourceItems` call. `/admin/modelo-sombra` (new Edge Function
query in `admin-analytics`, new page) shows agreement rate, error rate,
a per-pipeline breakdown, and the disagreement list for manual review —
last 90 days, row-level, no pre-aggregation (real volume is a handful of
comparisons per cron run).

Next gate, explicitly Daniel's call: once enough real shadow-mode data
accumulates (weeks of real Sun/Wed cron runs, not a one-off batch), he
reviews the disagreement log — especially any sensitivity-axis case —
and decides whether to promote the shadow model to primary curator with
Haiku as a real fallback (and keep measuring how often it actually falls
through to Haiku), keep it shadow-only indefinitely, or drop it. A second
country (e.g. Argentina) was explicitly scoped OUT of this pilot — its
own dictatorship history and political sensitivities are a separate
editorial-policy question, not something this cost/model experiment
should bundle in.

### First real shadow-mode run (2026-09-06)

`OPENROUTER_API_KEY` was loaded as a GitHub Actions secret before the
Sunday 2026-09-06 bright-source cron, so this was the first run with
shadow mode actually live in production (not the offline script above).
Result: 11 bright sources compared, 9 agreed with Haiku (82%), 2
disagreed, 0 shadow-call errors — encouraging on reliability, but n=11 is
one run, nowhere near the "weeks of real cron runs" bar in the gate
below.

The two disagreements (`shadow_curation_comparisons`, pipeline
`bright_source`):

- `chilecultura.gob.cl`'s API feed: Haiku returned zero candidates
  (`empty`) for the run's 8 new items; minimax approved one and tagged it
  `memoria_dictadura`. This one goes through the raw-block `curate()`
  fallback path (no per-item extractor), so there's no persisted
  candidate detail beyond status/tags/reasoning — genuinely can't tell
  from this row alone whether minimax caught something real Haiku
  dropped, or fabricated it.
- `mgmistral.gob.cl`: Haiku re-approved "Yin Yin: La Llama Dulce de mi
  Vida" (Sala Laura Rodig, already live since 2026-09-02, no sensitivity
  tags either side); minimax rejected it. Looks like a plain minimax
  false negative on an otherwise unremarkable exhibition, not a
  sensitivity-axis miss.

Neither case was reviewable in real depth — the table stored `agree`/
`status`/`tags` but never *why* either model decided what it did, so
there was no way to confirm the `chilecultura.gob.cl` guess above.
Follow-up shipped same day: `real_reasoning`/`shadow_reasoning` columns
added to `shadow_curation_comparisons` (migration
`20260907040000_add_shadow_curation_reasoning.sql`), populated from each
candidate's existing `curationReasoning` field (already computed by both
models, just never captured before), and surfaced in the
`/admin/modelo-sombra` disagreement table. Applies going forward only —
not retroactive to the 2026-09-06 run's 2 disagreements above.

Next data points: the bright-source cron runs Sunday and Wednesday only
(see "Dual cadence" above) — **2026-09-09** (Wed), **2026-09-13** (Sun),
**2026-09-16** (Wed), and so on. Each run adds roughly another 10-15
comparisons; the reasoning columns start applying from 2026-09-09
onward.

### First Instagram-batch comparison, and the shadow model's real failure mode (2026-09-13)

The Sunday 2026-09-13 Instagram cron was the first run after Apify's
monthly block lifted (a 2-week catch-up: 645 posts across 173 accounts,
439 curatable, 22 chunks), and the first time the shadow model saw the
Instagram pipeline at all — the 86% agreement quoted above was 100%
bright_source, which this batch replaces as the real test.

**Reliability, not judgment, is what disqualifies MiniMax as primary
today.** 8 of 22 shadow chunks came back unparseable — 5 with no text at
all, 3 with the JSON cut off mid-string — so only 280 of 439 posts got a
shadow verdict. OpenRouter's real bill for the batch was **$0.45** (Daniel
checked; Haiku's logged cost for the same batch was $0.83), which at
$1.20/MTok output works out to ~14k output tokens per chunk, thinking
included — i.e. the reasoning model was exhausting the real call's
`max_tokens: 16000` on its own thinking. Haiku's JSON for a 20-post
chunk is ~5k tokens; MiniMax's, with its ~1.7x longer reasoning field,
~8k. Per useful item MiniMax was therefore only ~1.2x cheaper as-is,
not the 2x the per-call price suggests. It also took 37 minutes for its
pass, run serially after Haiku's 17.

**Judgment, on the 247 items both models saw: ~93% agreement, and every
real disagreement had MiniMax as the stricter side** — never more
permissive on a sensitivity axis, which was the open question from the
09-10 decision. Four of those it got right by the policy and Haiku
didn't: "El arte de Zhen Shan Ren" (a Falun Gong exhibition, religion
axis — Haiku had approved it twice, and it was live on the site since
2026-08-29), "Día del Circo Chileno" (a conventional circus show,
approved by Haiku as "el circo como arte visual/performance genuino" —
the 5th instance of the theater-scope-creep reframing pattern), a past
intervention reported as a recap ("No olvidar"), and a past guided visit.
Daniel removed the three that were live (admin-style `removed_at`).
Arguable: SAFA's festival countdown (Haiku approved the festival as a
whole; MiniMax wanted a specific exhibition) — left in place. MiniMax's
date extraction was weaker in 2 cases (took "sábado 12 y domingo 13,
16-20h" as not-a-range and lost the event to `enforceDateCompleteness`).
It also produced zero `additionalEvents` where Haiku produced 13.

**What shipped for the shadow** (`model-comparison.ts`): the shadow
request now carries an explicit thinking budget
(`SHADOW_REASONING_BUDGET_TOKENS`, default 4000; 0 disables reasoning),
sent as Anthropic-shaped `thinking` on OpenRouter's `/messages` endpoint
which maps it onto its unified `reasoning` parameter, and `max_tokens`
raised by that same budget so the JSON keeps the full ceiling the real
call was designed around. The shadow call also now starts *before* the
real call is awaited and runs alongside it (`startShadowCuration`) — the
pilot no longer adds its own wall-clock time on top of Haiku's.

**What shipped for both models** (`discover.ts`): `CURATE_CHUNK_SIZE`
20 → 10 and chunks run in waves of `CURATE_CONCURRENCY = 4`. Output
tokens scale with the chunk (the input side is a cached system prompt,
~$0.01 per run to repeat it twice as often), so halving the chunk halves
both the truncation risk and the blast radius of one failed chunk; same
size for both models keeps the comparison honest. Whether a smaller
chunk changes *judgment* is deliberately not assumed — the failures
above were policy decisions on individual posts, not attention dilution
— and is something `shadow_curation_comparisons` can now measure across
the next few runs.

**Same run, real pipeline bugs found alongside** (fixed in their own
PRs #518 and #519): 196/645 fetched posts (30%) dropped as
"unexpected owner" — all collab posts where the registered account
co-posted with its municipality and Apify reported the co-author as
`ownerUsername` (PR #518 tried `inputUrl`, which the actor never sets on
a real post — the working fix is `coauthorProducers`, 2026-09-15); a collab
between two registered accounts fetched once per account → same URL
twice → `nullifyAggregatorSourceUrls` nulled it → rejected every run and
never persisted (now deduped by URL before curation); and one Haiku
chunk lost to "expected 20 row(s), got 21" (parser now drops an
out-of-range extra row; every parse failure logs `stop_reason`, block
types and `output_tokens`).

## Source review, 2026-09-14: chilecultura's 51%, uchile's three rows, and online-only "exhibitions"

Daniel read `/admin/fuentes` and asked two things: why the official
ministry feed (`chilecultura.gob.cl`, `disciplines=4`) only reached 51%
approval (39/76), and why four near-identical uchile.cl rows showed two
very different numbers.

**chilecultura.gob.cl — the feed is broad, the rejections were right.**
`disciplines=4` is a *discipline* tag ("Artes visuales"), not an event
type, and the API has no type field at all. Reviewed all 37 retained
rejections: every one correct — talleres, conferencias (all of Chilemonos,
venue "Canal de Youtube"), conciertos tagged multidisciplinary, cine,
convocatorias, kids' activities, one religion-axis case, and
"exhibitions" hosted by **Galería / Radio Suyai TV**, an online platform
that publishes PDF artist books and digital graphics as year-long
exhibitions with commune "Santiago". Against Instagram's ~20%, 51% is a
clean source. Shipped (PR #527): a generic `excludeFilters` option on
`WordpressRestConfig` (list of {pattern, fields} rules, item dropped if
any matches, applied after `includeFilter`, one log line per excluded
item), configured only for chilecultura — a venue rule
(`youtube|virtual|online|radio|tv|streaming|zoom`) and a title rule
anchored at the start of the title (`Taller|Laboratorio|Club de|Programa
de Formación|Curso|Seminario|Conferencia|Charla|Ciclo de cine|…`;
anchored on purpose, "taller" mid-string is a real venue name often
enough). Measured first against the source's full approved history (43):
the venue rule hits zero physically-held events (only the 5 virtual
ones), the title rule hits one (Taller de Arpillera, already removed by
hand as scope creep) and would have spared 10/37 recent rejections. Live
feed that day: 37 → 21 items to Haiku. A gotcha worth keeping: the regex
was first written through a Python heredoc that turned `\b` into literal
backspace characters — the unit test (written with `\\b`) passed while
the real config silently matched nothing; caught only by running the
real config over the captured live feed. Do that, not just tests.

**Online-only "exhibitions" are out — a precedent set by hand.** Daniel
had already removed one Suyai TV item; on this review he removed the
other four the filter would have blocked (NUTRIR, El Desgarre del
Espíritu, a Radio Suyai TV sound-art launch, Liquenlab "Virtual" in
Punta Arenas). The calendar is placed by comuna and exists to send people
to openings; a PDF or a YouTube stream has no comuna. Documented in
overview.md's scope section and, the same day (PR #530, Daniel's
merge), named in the curation prompt itself (`ART_SCOPE_POLICY`) — the
venue prefilter only covers chilecultura, and the Instagram pipeline has
no venue field: "ENTREACTO 03", De Sarmiento Galería's digital-only
exhibition format, had come in that way on 2026-09-13 and was removed
along with the other five. A physical show that also has a virtual
version is still approved.

**uchile.cl — three sources, not one.** Two rows (`…/30dias/6` for both
hosts, last fetched 2026-07-24) were leftovers of a July config that
used an arbitrary page number; the admin attributes yield by hostname,
so they mirrored the `/1` rows' numbers. Deleted from
`bright_source_fetch_state`. Then, split correctly by host:
`mac.uchile.cl` 12/13 (clean); `artes.uchile.cl` 10/24 but 9 of its 14
rejections were duplicate re-listings of the rolling 30-day agenda (the
same exhibition appears once per day it's open) — real content approval
~67%; `uchile.cl` root 10/85 (12%) — a whole-university agenda full of
seminarios, charlas, ceremonias — but 6 of its 10 approvals are venues no
other source covers (MAPA, Plataforma Cultural ×3, Galería Micromedios,
FAU, Museo Gabriela Mistral) at ~$0.16 per two months, so it stays. The
`articleList` extractor has no filter hook; a title-prefix rule would
cut ~35% of its rejections if the source ever grew — not worth it today.
Two approvals that looked odd checked out: "1197" is a multichannel
sound installation (Sonómetro) with guided entry, "Inauguración Plaza de
la Memoria" a memorial sculpture unveiling.

**Admin "Calidad" now excludes duplicate rejections** (PR #528): a
regex over `rejected_candidates.reason` in the Edge Function counts
duplicate re-listings per source (sampled 14/14 true before adding; 50
of ~1,300 rejections overall, concentrated in rolling agendas), and the
column subtracts them from the denominator, showing them apart ("67%
aprobación (10/15) · 9 dup.") with a tooltip naming it a heuristic.

## Prompt optimization, measured (2026-09-14): shorter reasoning, defined tags, anti-reframing rule

Daniel's ask: after the shadow pilot showed MiniMax barely emitting
sensitivity tags, test whether that's prompt-fixable, and while at it
make the prompt "más preciso, menos tokens de razonamiento y mejor
calidad" for both models. Method: 16 real Instagram posts with known
ground truth (the day's removals — La Ruta del Circo, Campamento Sewell
—, Haiku-tagged posts, ENTREACTO 03, five untagged controls), captions
recovered from each post page's `<meta name="description">`, run through
the real `curateBrightSourceItems` with the production prompt and with
transformed variants, 3 repetitions each, scored against the truth.
Script lived only in the session scratchpad; ~$1 total.

| Variant | Verdicts | Tag recall | False tags | Output tokens / run | Seconds / run |
|---|---|---|---|---|---|
| Haiku, prompt as-is | 40/45 | 12/12 | 1 | 4,569 | 29 |
| **Haiku, optimized** | **42/45** | **12/12** | **0** | **3,448 (−24%)** | **14** |
| MiniMax, as-is | 36/45 | 7/12 | 0 | 15,157 | 331 |
| MiniMax, short tag boost only | 32/39 (1 chunk lost) | 9/10 | 0 | 28,431 | 398 |
| MiniMax, optimized | 35/45 | 10/12 | 0 | 21,975 | 392 |

**What "optimized" is** (shipped in the same PR as this entry):
1. `sensitivityTags` defined one by one, with what they are FOR ("activan
   el modo familiar… ante la duda, etiqueta") instead of "vacío si no
   aplica".
2. `curationReasoning` capped at 25 words, Spanish, "la categoría que
   aplica y el dato decisivo" — median reasoning went 34 → 15 words on
   Haiku with no lost information; this is where the token saving comes
   from (output is the expensive side).
3. An anti-reframing rule in `ART_SCOPE_POLICY`: a show/concert/play/
   workshop/talk/circus act is rejected even when called "intervención",
   "experiencia", "performance" or "muestra"; the intervention exception
   needs a concretely described gesture. Added after the **6th** instance
   of the reframe-to-approve pattern — "La Ruta del Circo y Organillero",
   approved as "intervención circense en espacio público" the day after
   circus was named in the prompt.
4. A documentary/heritage clause: a display whose purpose is to inform
   about a place, institution or infrastructure (panels, maquetas, archive
   objects, record photographs) is not a visual-art exhibition — worded
   to keep artistic photography and memory-themed artist shows in
   (Campamento Sewell 3/3 rejected; Frágil como un volantín 3/3 still
   approved on Haiku).

**Haiku:** a clear win — two more correct verdicts, same tag recall, no
false tags, a quarter fewer output tokens (~15% cheaper per item, ~$0.029
vs $0.034 per 16 posts), half the latency. Verified once more with the
real production prompt after the edit: 14/15 verdicts, 4/4 tags, 3,430
tokens.

**MiniMax:** tags are prompt-fixable (7 → 10/12) but verdicts don't
improve, it over-applies the new documentary clause (rejects Frágil como
un volantín 3/3 as "muestra patrimonial"), and — the structural part —
any added instruction inflates its reasoning: the tag-only boost nearly
doubled its output and lost a chunk again; the optimized prompt lands at
~$0.031 per 16 posts, **the same as Haiku**, at 13× the latency. The
per-call price advantage the pilot started from doesn't survive the
verbosity. Conclusion recorded for Daniel: MiniMax won't be primary; what
it contributed (catching Falun Gong, circus, Sewell) is now encoded in
the prompt rules where it belongs. Whether to keep the shadow running as
a disagreement-mining feed (~$3/month) or switch it off is his call.

**Method notes worth keeping:** both models are non-deterministic on
tags (Haiku tagged the same post 2/3 locally and 1/1 in production), so
single-run comparisons of tags are noise — repeat 3×; and anchor prompt
variants on exact production sentences so the experiment throws if the
production prompt drifts.

## Second daily run, 2026-09-15: the collab fix that never worked, and what the new prompt did live

Tuesday's run (fired 13:37 UTC, 5 min end to end) was the first full
day under PR #533's prompt and PR #532's placeholder handling, and the
per-cutoff grouping did exactly what it was built for: **two Apify
calls** — the 4 accounts added on 09-14 with the 4-day default cutoff
(8 items, 7 posts) and the 173 already-fetched accounts with the exact
timestamp of Monday's run (243 items) — and **0 posts "already seen"**,
against 93/145 on 2026-08-26 under the shared-oldest-cutoff call.
Placeholders were 102 of 243 in the main group (one per quiet account:
`error: "no_items"`, "Empty or private data for provided input"), logged
once with their keys and dropped, so 71 of 173 accounts had posted in
the 22 hours since Monday.

**The real finding — PR #518 never rescued a single post.** Reading the
run's dataset: not one of the 141 real posts carries `inputUrl`; the
actor sets it only on its placeholder/error items. So attribution had
been falling back to `ownerUsername` all along, the "111 collab posts"
seen on 09-14 were the placeholders, and the 49 (09-14) / 44 (09-15)
`unexpected owner … (requested: ?)` lines were the same collab loss as
before, just smaller. Every one of Tuesday's 44 had a registered account
among its `coauthorProducers` (munisanfelipe → culturamunisanfelipe,
canal_13c → matucana100, cramum → factoriasantarosa, sebastianmarquezmora
→ departamentojota …). Fix: `resolveAccountForPost` now falls back to
the first registered co-author (registry order) after the owner; the
parser exposes `coauthorUsernames`. Replayed over the captured dataset:
141 posts → 97 by owner + 44 by co-author, 0 dropped. Apify's dataset
is the thing to read when a field assumption matters — the 09-13 fixture
had been "confirmed" against the actor's documentation, not a real row.

**The prompt, live:** Haiku curated 97 posts for $0.187 — $0.0019 each,
same as before — with output down to ~196 tokens per item (243 on 09-14,
~250 on 09-13): the −24% measured locally showed up as −19-22% in
production. Nothing readable was lost to the 25-word cap. Both circus
posts of the day ("La Ruta del Circo y Organillero" — the same series
approved as an "intervención" on 09-14 — and "Bogardus, en Busca del
Paraíso") were rejected as circus, so no 7th reframing case; "Antuco"
(theater about the military tragedy) also rejected cleanly. But the
documentary/heritage clause missed on its first real test: **"Los
archivos de Gabriela"** (archive photographs and records of Gabriela
Mistral, Copiapó) was approved and inserted — exactly the Sewell pattern
the clause was written for — while MiniMax rejected it as "muestra
documental/patrimonial, no arte visual". Two more inserts sit on the
same edge: an exhibition of naval ship models by a "modelista naval"
(Ancud) and the Osvaldo Cáceres centenary in Los Ángeles (documentary
screening + travelling exhibit + drawing activity for an architect who
also painted). Daniel removed all three the same day (`removed_reason`
records the pattern on each) — so the documentary/heritage clause is
0-for-3 in production on its first day, one day after Sewell. As with the
theater pattern, the prompt sentence alone isn't holding; the next step,
if a 4th appears, is a deterministic check on the caption (archive /
patrimonio / maquetas / registros vocabulary with no artist named) rather
than another prompt sentence. The other three inserts are clean inauguraciones/visita guiada (Atlas Visual
de una Mala Imagen, Perderse para encontrar, Ejercicios de Empatía), and
dedup skipped 8 already-stored events and upgraded 2 (Premoniciones now
has a confirmed opening time; Registro Nacional de Espera moved to the
venue's own post).

**Shadow:** MiniMax lost one chunk (10-19, returned 9 rows for 10 —
`stop_reason=end_turn`, so a counting slip, not the token-cap failure of
09-13), which happened to hold "Atlas Visual de una Mala Imagen" (a real
inauguración) and SAFA. Tags identical to Haiku's (5 and 5). Batch-level
agreement, per-item disagreements all on the documentary edge above.

**Scorecard for the day, per Daniel's question:** Haiku 94/97 (the three
documentary inserts); MiniMax 89/97 counting the lost chunk's 10 posts
as failures — but its 8 misses are "didn't answer", not judgment: on the
documentary edge it rejected Gabriela and Cáceres (right) and approved
only the ship models. Judgment-wise MiniMax remains the stricter and
more accurate of the two on that edge; reliability is what keeps it in
shadow. And what the collab bug cost today: nothing — of the 44 posts,
40 were ramadas/cuecas/concerts/notices Haiku would have rejected, and
the 4 with art content (the "Donde cae el cielo" visita comentada,
"Alquimia Textil", "Imaginemos Futuros Posibles", "Instrucciones para
hablar con aves") were already stored from the venues' own posts or had
no dates. The historical cost is unknowable: every collab post since the
pipeline launched was dropped before curation and never persisted (196 of
645 on 09-13 alone), so whatever real events they held left no trace.

## Third daily run, 2026-09-16: collabs in, documentary clause holding, and where the cost really is

First run with co-author attribution (#538): `44/154 post(s) attributed
to the requested account despite a different author` — the real collab
count, curated instead of dropped — and a single `unexpected owner`
(`la_erre`, an agency posting about Mercado París Londres with no
registered co-author: the correct drop). Two Apify calls again (the two
accounts added the day before at the 4-day default; 171 at Tuesday's
exact timestamp), 0 already-seen, 86/232 placeholders, 8 minutes.
Daniel's morning registry pruning (#546/#547) landed 3 minutes before the
run and was picked up; the Matucana 100 and Il Posto moves to web
sources (#551/#553) apply from the next one. Haiku: 152 posts, $0.273
($0.0018/post), 194 output tokens per item — the #533 saving holds on
its third day.

**Judgment:** the documentary/heritage clause held this time — an
archaeology post (aysana, jarro antropomorfo), #PiezaPrecolombina, the
MHN furniture collection and a TV-commercials archive all rejected as
"documental/patrimonial"; and the ship-model exhibition removed on
09-15 was approved again but caught by dedup against the removed row,
so a removal sticks. Four "La Ruta del Circo" posts rejected even when
written as "intervención circense". Six inserts, all defensible
(Permanece, Veta sonora, Funga por siempre, SUR URBANO, Feria Aparte,
Orfebrería Ancestral Andina, Zaida González en Postigo). Shadow: no
chunk lost; one disagreement in MiniMax's favour ("Pegado, pegado a las
rocas" — a past conversatorio Haiku read as a visita guiada; the code
filter rejected it anyway), and 12 sensitivity tags to Haiku's 5, the
opposite of its old under-tagging, irrelevant since no insert carried a
tag.

**The `resultsLimit: 5` cap, measured.** Six accounts hit it (Fiestas
Patrias week). Decoding the shortcode timestamps on the real profiles
against the dataset: the actor keeps the **newest** 5 in the window, so
with daily runs what's lost is yesterday-afternoon posts of accounts
posting 6+/day — culturaprovidencia posted 7, lost a ciclo de cine and a
música del mundo session; culturacoyhaique posted 7, lost a jornada
dieciochera and a film; calamacultural had exactly 5. Only municipal
accounts post at that rate, and four of the five capped ones have zero
live events since they were added (Coyhaique 0/16, Puente Alto 0/16,
Cauquenes 0/9, Calama 0/13; Providencia 3/23). Cap stays at 5, no
per-account tiers: it would optimise a variable that doesn't move the
bill.

**Where the bill actually is:** across the three daily runs, **156 of
292 curated posts (53%) came from 47 accounts that have never produced a
live event** — ~52 posts/day ≈ $0.19/day ≈ $5.6 of the pipeline's ~$11
a month, and the reason the Apify credit runs out before the cycle
does. The lever is the registry, not the cap. Re-measurement scheduled
for 2026-09-27 (a one-shot Claude task builds the per-account table:
posts curated, live events, events/post, comuna and whether it has any
other source, cost of the zero-yield set) with three options per
account — keep, a manual `resultsLimit: 2` tier for a municipal account
that gave one event in a comuna nobody else covers (not implemented;
would group the Apify call by tier like it's grouped by cutoff today),
or remove. Daniel decides; nothing automatic.

## Fourth daily run, 2026-09-17: first day of the safety net, and what it missed

The run picked up #557, so the safety net ran a day earlier than
expected. Numbers: 2 Apify calls (Caja Crisol + Museo Regional de
Atacama on their first 4-day window, 8 posts; 171 accounts at
Wednesday's timestamp, 140 posts), 101/241 placeholders, **60/148 collab
posts attributed**, **199 collab edges / 149 unregistered handles
recorded** (the table works), 142 curated, 11 inserted. Caja Crisol
produced two events on its first fetch ("Ser, de lejos"; the Encuentro's
collective show).

**Safety net:** 19 approvals sent, in two chunks. Chunk 1 (10 items):
**2 vetoes, both right** — "MICELÁNEO" (a garden club's flower show
Haiku had approved as "montaje artístico") and "Artequin en Quilpué" (a
school mediation programme Haiku read as an educational exhibition).
Chunk 2 (9 items): **lost** — the second model ran away to the 20,000
output-token ceiling (thinking budget 4,000 + Haiku's 16,000) and its
JSON was cut mid-object, so the 9 approvals in it kept Haiku's verdict,
as designed. Two of those nine are the misses of the day: "Ciencia y
Territorio en Movimiento: Gran Terremoto de Valdivia de 1960" (a science
museum exhibit with a seismic simulator — documentary/heritage, and
tagged `memoria_dictadura` for a 1960 earthquake) and "PIKUNCHE: Memoria
viva del territorio" (a community-museology display about Mapuche-
Pikunche identity, also tagged `memoria_dictadura`). Both removed by
Daniel the same day — PIKUNCHE with a note: he liked it, and it opened a
real question about widening the scope to community/ethnographic
museography, collections activated as experience and material heritage
with a curatorial montage ("arte desde nuestros territorios"). Analysed
and NOT adopted: it would move the criterion from "an artist's work or
gesture" to "visual culture with a montage", which lets back in most of
what the documentary clause removes; Iconoclasistas-style collaborative
work already enters today because the collective authors the exhibited
pieces. Logged as precedent #1; the agreed next step, if a 2nd or 3rd
case appears, is to measure a month of documental/patrimonial rejections
before touching the policy. The documentary clause is now 0/5 on its own; the safety net
catches these when it answers — so what matters is that it answers.
Fix shipped: the safety-net pass curates in **chunks of 5**
(`BrightSourceCurateOpts.chunkSize`, `SAFETY_NET_CHUNK_SIZE`). It
doesn't stop a runaway, it bounds one to 5 unreviewed approvals instead
of 9-10, at the same token cost. If runaways recur, the next lever is a
retry of the failed chunk with reasoning disabled.

Also: 7 accounts at the `resultsLimit` cap today (bnchile, Casa de la
Cultura Rancagua and Centro Cultural Quillota joined the usual
municipal ones — still Fiestas Patrias week), and the `memoria_dictadura`
tag misapplied twice to non-dictatorship "memoria" — the tag definition
says dictatorship 1973-1990 explicitly, so this is Haiku pattern-matching
the word; watch whether it recurs outside this week.

## Fifth daily run, 2026-09-18: the safety net in chunks of 5, and engagement kept

One Apify call (173 accounts at Thursday's timestamp), 123 posts, 100
placeholders, 48 collab posts attributed, 165 new collab edges (364
total, 242 handles after two days), 3-minute job. Haiku $0.22; the
safety-net model's first ledger line: **$0.0125** for the day (~$0.35 a
month at this rate, under the ~$1 projected).

**Safety net, day 2:** 8 approvals in 2 chunks of ≤5, no runaway, **4
vetoes** — two clearly right (Museo Baburizza opening its fonda with a
Nemesio Antúnez work, read by Haiku as an exhibition opening; a press
note about ART CUT 26 talks read as a visita guiada), one debatable
("Perderse para Encontrar" from a press account — the event was already
live from Factor F's own post, so the veto changed nothing). Casa de la
Cultura de Rancagua re-announced Sewell and **Haiku rejected it on its
own** this time ("fotografías, maquetas, paneles") — the documentary
clause works when the caption is explicit. Four inserts (Bolaño at
Pabellón 83 in Lota, HUINCA in Concepción's Noche de las Artes de la
Visualidad, Barro y Memoria at Pucará de Chena) plus one removed by
hand: "Ser de Lejos" from culturas_atacama was the same show as "Ser, de
lejos" inserted the day before from Caja Crisol — the second dedup miss
on title punctuation/case (first: Clara Murillo, 2026-09-12); a third
means normalising titles in the comparison. Two of the inserts came
from places we don't follow (Pabellón 83, Punto de Cultura Federico
Ramírez), candidates for Monday's routine.

**Engagement kept (PR #568, migration deployed):** Apify returns likes,
comments, media type, hashtags and the owner's display name for every
post we already pay for, and all of it was dropped after parsing.
`instagram_source_post_stats` now keeps one row per fetched post (curated
or not, ~120-150 a day, upserted on `post_url`) — see data-model.md. An
editorial signal only: which openings already have traction before we
publish them, which formats the busiest venues use. Nothing in curation
reads it. Same day, an inventory of data already in hand but unused
(memory: "untapped data inventory"): own-account snapshot is weekly
only; Vercel Analytics had never been opened (first read in
architecture.md); Resend open/click isn't tracked (needed before the
audience plan's stage 2); rejected_candidates doubles as a per-venue
programming profile.

**Monday routine, extended (2026-09-18):** a 4th block, artists with a
live event and an `artist_instagram_handle` (28 of 187 artist names had
one — the handle is only extracted when the post @-mentions the artist),
plus the artists with a name but no handle and the graph handles that
look like artists. Daniel's aim: every artist knows their opening is on
the site and shares it — by hand, 5-10 a day, never automated.

## Saturday 2026-09-19: a quiet run, and the safety net on a fiesta post

The Saturday run exists on purpose (cron `1-6` since #523: Friday posts
announce Saturday openings). Today: 41 posts from 173 accounts, 140
placeholders (almost nobody posted on the 18th), 12 collab posts, the
first 41 rows in `instagram_source_post_stats`, Haiku $0.09. Haiku
approved 3; the safety net **vetoed 2, correctly** — "La Mesa Chilena"
and "Ese mar que tranquilo te baña" were one line inside Pueblito Los
Dominicos' Fiestas Patrias post (pasacalle, orquesta, gastronomía,
"exposiciones imperdibles" as one activity among many): the generic
cultural-event rule, applied as written. The third was a duplicate. 0
inserted, and the digest's per-source table now says so: PR #574 adds an
**Insertados** column (what survived dedup, the axis net and the safety
net) next to Aprobados — the subject line already counted it, the table
didn't.

Safety-net tally after four days: 12 vetoes on 38 approvals, 11 clearly
right, 1 debatable and harmless (a press re-post of an event already
stored); one runaway chunk on day one, none since chunks went to 5.

## Monday 2026-09-21: the first weekly routine, and the run behind it

**The run:** two Apify calls (Pabellón 83, added that morning, 3 posts;
173 accounts at Saturday's timestamp, 137 posts), 107 placeholders, 53
collab posts attributed, 199 collab edges, 133 engagement rows, 8
municipal/cultural accounts at the 5-post cap after the long weekend.
Safety net: 9 approvals, **2 vetoes, both right** — "Diálogos de Barro"
(an October programme of talks, workshops, a residency and a fair, no
specific show) and a *registro* post of a Los Ríos Territorio Visual
meeting (the opening itself was already stored from Réplica's post). 5
inserted, all sound, including Convergentes 2026 at Sala de Arte CCU —
found through Réplica UACh because two of the 19 artists are its
graduates, and placed in Santiago by the location filter, not Valdivia.

**The routine** (Claude Code, Mondays 10:00; ran 10:03, 38 min, all four
blocks): audience signals flat (newsletter 0/0/0, submissions 0; the
follower figure was stale at 95/09-14 because the weekly insights cron
fires Monday 20:45 UTC, *after* the routine — a daily snapshot is the
fix). Graph: 13 handles co-posting with 2+ registered venues, nearly all
already covered or rejected; it recommended **Pabellón 83** (Lota),
Daniel said "agrega", and the routine's own session evaluated it, opened
#576 and merged it — and correctly refused to re-add Caja Crisol and
Réplica, which were on its *outreach* list, not its source list. Contact
list: 41 approved events with the venue's @ and co-authors; priorities
Pabellón 83, Caja Crisol, Réplica. Artists: 18 live events with a handle,
**107 without** — the handle backfill is the biggest lever for the
outreach list. On Daniel's "síguelas tú" the routine followed
pabellon83, cajacrisol_arte and museoregionaldeatacama from
@caldearte.oficial (feria.aparte was blocked by the permission classifier
as a repeated external write and left to Daniel). It also flagged a
real duplicate ("Atlas visual de una mala imagen", two posts, same room
and hour) — removed by hand, the **third** dedup miss on differently
worded titles (Clara Murillo 09-12, "Ser, de lejos" 09-18); the next one
gets title normalisation in the comparison.

**Outreach started.** Six DMs sent from @caldearte.oficial in the
afternoon (text and list approved by Daniel; sent through Chrome): four
venues with an opening this week — Pinacoteca UdeC, Pabellón 83,
Fundación Mecenas (followed first: a registered source with no follow),
Punto de Cultura / Sala Federico Ramírez (the actual venue of HUINCA,
chosen over the municipal aggregator that posted it) — and two artists,
Agustín López Valdés and Daniel Bagnara. The gift-not-ask text from the
roadmap, link to the ficha, which unfurls in the DM as a card with the
flyer. One thing learned on the first send: Instagram italicises
`_text_` pairs, so `utm_source=share&utm_medium=dm` broke the URL; the
links carry `?utm_source=dm` (one underscore) instead. Batch 2 (Factor F,
CEINA, MUG-UPLA, Espacio 218, MAPA, Trinidad Zerené, Giovanna Elzo) goes
out Tuesday; the Monday routine measures replies, follows and shares.
Names, times and outcomes live in the local editorial log.

**Six duplicates removed by hand in ten days** — Clara Murillo (09-12),
"Ser, de lejos" (09-18), Atlas Visual, Convergentes/"Pedazos de
contingencia", Artemar/"ARTE MAR" and Premoniciones ×2 (all 09-21), each
time keeping the fuller row and copying over what the other had (artist
list, closing date). The pattern is always the same: same venue, same
opening hour, differently worded title, or one row from a web source and
one from Instagram. Dedup compares titles; it needs a "same place + same
opening datetime = same event" rule with title similarity as the
tie-break. Queued right after the cron change.

**Two operational notes from the day.** The digest's 10:30 UTC cron
fired 3-5 hours late all week and hadn't fired by 16:00 on Monday; a
manual `workflow_dispatch` sent it (the digest only reads the database
and mails — a second copy costs nothing). And `gh` had silently switched
its active account to `probable-spa` (read-only on the org), which is
why the dispatch first failed with 403; `gh auth switch --user
daniel-llach` restored admin. Both recorded in memory, no code changed.
The Instagram carousel's 12:05 UTC cron was 6 h late too; a manual
dispatch (the button defaults to dry run — pass `dry_run=false`) raced
the late cron by 17 seconds and *lost*: Instagram rejected one of its
PNGs ("chunk declares more data than the image contains") while the
cron's run published fine — one post, the right one. If that PNG error
recurs it's a flyer-generator bug, not Instagram. Daniel asked whether
to move every cron two hours earlier: no — the drift isn't a fixed
offset, it's minute-of-hour congestion (`:05`, `:17`, `:30` are popular).
Tuesday's PR (touches `.github/workflows/`, so with Daniel): odd minutes
(Instagram 8:43, digest 11:52, carousel 12:58 UTC) and, more usefully,
digest and carousel waiting for the day's Instagram run to exist instead
of trusting the clock.

## Dedup, diagnosed properly (2026-09-23): the run-range vs opening-day gap

Eight duplicates removed by hand in twelve days (Clara Murillo 09-12,
"Ser, de lejos" 09-18, Atlas Visual 09-21, Convergentes, Artemar,
Premoniciones 09-21, CONVERGENTES again and "Frágil como un volantín"
09-23) made this worth diagnosing rather than patching. Daniel's ask was
a "same place + same opening hour = same event" rule; the data says that
rule would have been a disaster: **same venue + same exact opening
instant is common for genuinely different shows** — MAC - Museo de Arte
Contemporáneo opened 8 that minute, MAC Quinta Normal 5, CNAC 3, Patricia
Ready and Aninat 2 each. A blind version would have silently dropped
~25 real events, exactly the regression this file already guards twice.

Running the real comparators over the real pairs found three separate
causes instead:

1. **Run range vs opening day.** Atlas Visual and "Ser, de lejos" had an
   identical venue and an identical opening, and still matched no tier:
   one source gave a full run range, the other only the opening, so
   `runEndDate` equality fails on a null and `locationDateOnlyKey`
   compares a range string against a single day. This was the main cause.
2. **The two-shared-words bar.** "Premoniciones" vs "Balmaceda Visual,
   Premoniciones" shares exactly one.
3. **`freeform_location` wording.** "Tucapel 482, Concepción" vs
   "Concepción", "Av. Vitacura 2680, Las Condes" vs "Santiago" — every
   location-keyed bucket splits on it. (Not fixed here; `placeName`
   buckets sidestep it.)

Fixed, inside the existing `sameVenueMatch` tier only — the one that
already demands an exact venue match AND a title match: a third
date-agreement option (`sameAnchorDay`: the opening's day when there is
one, the run's first day otherwise) and `isTitleSubsetOfOther` (a STRICT
subset, never a partial overlap). Replayed over all eight real pairs plus
MAC/CNAC/Patricia Ready as controls: 9/9 as intended.

**Still uncaught, on purpose:** "ARTE MAR" vs "Artemar" — comparing
concatenated words was tried and dropped, since "arte" is a generic
stopword and the two reduce to {mar} and {artemar}; widening the stopword
list would weaken every other comparator. "Pedazos de contingencia,
otros vocablos" vs "CONVERGENTES" — the same show under its subtitle and
its festival name, no shared vocabulary at all; only a human knows.
"Frágil como un volantín" — the two rows name the same two venues with
different wording, so they never share a `placeName` bucket. A fuzzy
venue bucket is the next lever if this shape recurs.

## Dedup: the agenda-sentence title, keyed by the title itself (2026-10-14)

The same 8 MAC pairs as 2026-07-29 came back (found 2026-10-13, the
arteinformado copies soft-removed as `duplicado` 10-14): arteinformado.com
stored first (07-24, 'Materia sensible', "MAC - Museo de Arte
Contemporáneo", comuna "Santiago" — the sede dropped this time), uchile.cl
arrived later (08-23, 'Muestra "Materia sensible" en el Museo de Arte
Contemporáneo', "MAC - Quinta Normal", comuna "Quinta Normal"). Identical
runs. The title comparators already agreed; what failed was reaching them:
the fuzzy tier buckets by comuna (split), `sameVenueMatch` by exact venue
string (split), the strict tier by both.

Fixed with a sixth tier, `coreTitleMatch` (`run.ts` `findCoreTitleMatch`,
`lib/event-filters.ts` `coreTitleKey`/`mainTitleKey`), bucketed by the
title, not the place: the quoted name is pulled out of the agenda shape
(wrapper nouns + one quoted segment + an "en el …"/"de …"/"llega …" tail;
nothing else is unwrapped) and compared word for word. It needs venues
sharing a word on both sides, plus the identical run range or the same
anchor day. A bare main title ('Colección MAC') matches the same title
with a subtitle only on the identical range and only when it points at
one subtitled show.

Not overlapping runs: "Colección MAC: Modulaciones de la imagen
fotográfica" is one exhibition split across both sedes with different
runs (Parque Forestal 07-11 → 10-11, Quinta Normal 07-18 → 09-27, two
mac.uchile.cl pages) — overlap would have folded one place into the
other. No sede-word veto either: the sources put the sede in the venue,
the comuna or nowhere, and a veto would block exactly these pairs.

Measured read-only over the 523 live approved events: the tier flags the
8 known pairs and, beyond them, only 3 live pairs an existing tier already
catches; nothing flagged by this tier alone. Overlap would have added two
probable real duplicates (Parque Cultural "Ira, Esperanza, Frustración" vs
"IRA_ESPERANZA_FRUSTRACIÓN"; Anáhuac "Mujeres en el Parque") at the cost
of the split-sede case.

## The collab graph as a discovery channel (2026-09-16)

Daniel's question after the co-author fix (#538): can collab posts point
us to new accounts to follow, or even new bright sources? Measured on the
two days of datasets at hand (292 unique posts): 236 unregistered handles
appear as co-authors of posts by registered accounts; 74 of them on
captions with exhibition vocabulary. Most are **artists** (they co-post
their own show with the gallery — coverage comes from the venue, so not
sources), **municipal/tourism accounts** (already the pruning candidates)
and **universities**. Seven looked like places and had never been
evaluated; all seven checked in Chrome, not Apify:

| Handle | Verdict | Why |
|---|---|---|
| `cajacrisol_arte` (Copiapó) | **added** | self-described gallery, real exhibitions + convocatorias, 287 posts, active |
| `museoregionaldeatacama` (Copiapó) | **added** | state museum with a monthly cartelera incl. temporary exhibitions; mixed like museoregionalrancagua |
| `lafoco_coyhaique` | skip | photo collective, not a venue; its shows are announced by `culturacoyhaique` (registered) — the same post arrived three times |
| `galponesoctay` | skip | Museo Taller's Puerto Octay branch; `museotaller` (registered) already posts its Octay hours/events |
| `espacioculturalarganda` (Arica) | rejected | community workshop space (cestería, arpilleras, micrófono abierto), no exhibitions |
| `plataforma_arte_medios` | rejected | Latin America-wide media-art aggregator (1,068 posts, 11.5k) — volume and not a place |
| `feria.aparte` | rejected as source | one fair a year, already inserted via `agac.cl`; dozens of exhibitor posts pre-fair would all curate as duplicates. Worth following from @caldearte.oficial |

Yield: 2 sources from 2 days, both in a comuna with two sources total —
the interesting property is that the graph surfaces places where the
registry is thin, because that's where a registered venue's partners are
least likely to be registered already. What makes the signal usable is
recurrence (a handle co-posting with 2-3 different registered accounts
over weeks is almost certainly a place; once is usually an artist), and
Apify datasets expire, so the graph is now persisted per run.

**Persisted (same day):** `instagram_collab_edges` — one row per fetched
post × registered account × unregistered handle, with which side wrote
the post (`handle_role`), built by `lib/instagram-collab-edges.ts`
from every fetched post (including the ones attribution drops) against
the FULL registry, upserted on the natural key so re-fetches never
double-count, logged as one line per run and never able to fail the run.
Replayed over the two captured datasets: 127 edges / 112 handles (Tue)
and 168 / 134 (Wed), ~40 per day where the unregistered handle is the
author (the stronger institutional hint). The monthly review is this
query — handles seen with 2+ distinct registered accounts, newest first,
with whether any of their posts became an event:

```sql
select e.handle,
       count(distinct e.registered_account) as venues,
       count(distinct e.post_url) as posts,
       count(distinct ev.id) as events,
       min(e.posted_at)::date as first_seen, max(e.posted_at)::date as last_seen,
       string_agg(distinct e.registered_account, ', ') as with_accounts
from instagram_collab_edges e
left join events ev on ev.source_url = e.post_url and ev.removed_at is null
group by e.handle
having count(distinct e.registered_account) >= 2
order by venues desc, last_seen desc;
```

Filter the result against the current `instagram-accounts.ts` (a handle
recorded before it was added stays in the table), then evaluate the rest
in Chrome as above. No admin view until the query has been useful twice.

**Who runs it:** a Claude Code scheduled routine on Daniel's Mac
(`revision-mensual-grafo-colaboradores-ig` — the id is historical; made
**weekly, Mondays 10:00 local, from 2026-09-21** after one day of data
showed ~150 new handles a day and Daniel judged a monthly look "too long
a wait"). Three blocks: the week's audience signals (followers,
newsletter, venue submissions, vs the previous week); the handles first
seen this week, filtered against the registry, the web sources and the
already-rejected list, place-like ones evaluated in Chrome, each with a
recommendation (Instagram source / web source / follow only / nothing);
a **contact list** — the week's approved events with the venue's @ and
the post's co-authors, so every approved event becomes a reason to
write to someone; and (since 2026-09-18) an **artists block** — every
live event with an `artist_instagram_handle`, newest marked, plus the
artists with a name but no handle (28 of 187 had one on 09-18: the
handle is only extracted when the post @-mentions the artist) and the
graph handles that look like artists. Daniel's aim is that each artist
knows their opening is on the site and shares it — by hand, 5-10 a day,
never automated. The routine never sends anything
and never adds a source; Daniel writes in his own voice. **Since
2026-10-19** it may follow accounts and like posts from @caldearte.oficial
(venues/artists with a live event, or graph places marked "follow only";
at most 5 follows and 10 likes a run, 20-40 s apart, hard stop on any
Instagram restriction notice), and it fills `artists/venues.follows_caldearte_at`
from our own followers list — still never DMs, comments or unfollows.
Context for the
shift: on 2026-09-17 the site had 98 Instagram followers, 2 confirmed
newsletter subscribers (none since 2026-08-04) and 0 venue submissions —
the machine was no longer the bottleneck, attention was. Same mechanism as the one-shot
re-measurement of the registry on 2026-09-27 (above), and the same
limit: these routines run inside the desktop app, so they fire when the
app is open (or on next launch), unlike the pipeline's GitHub Actions
crons. Two routines, two directions: the 09-27 one looks inward (what to
prune), this one looks outward (what to add).

**First manual run of the query, 2026-09-17** (ahead of the routine's
own first Monday, 2026-09-21) — 9 handles with ≥2 registered accounts
since 09-13. Evaluated in Chrome: `loretocarmonamanaut` (artist, not a
venue), `universidadaustraldechile`/`vinculacion_uach` (university
extension accounts, same "covered via the venue" pattern as other
universities), `artequinvina_educa` (educational sub-account, not the
venue's own handle) and `culturas_atacama` (Seremi de las Culturas de
Atacama — a regional government press office, same low-density pattern
as the municipal accounts already evaluated) all set aside. Two real
finds: `centrocultural.oriente` and `centroculturalbaquedano`, both
co-posting with `casadelaculturarancagua`/`espaciocultural.lamerced`,
turned out to be sedes of the same Corporación de la Cultura y las Artes
de Rancagua — **added as one web source** instead of three separate IG
accounts, see rancaguacultura.cl below. `ccmvaldivia` (Corporación
Cultural Municipal de Valdivia, co-posting with `museosaustral`/
`replica.galeria`) was evaluated and NOT added — its own site
(ccm-valdivia.cl) has a real "Exposiciones" category but only ~3 items
ever, no structured date on the one current post (prose spans Valdivia/
Santiago/Puerto Montt/Córdoba without saying which city's showing is
when), and its Linktree skews to danza/Feria del Libro/convocatorias —
same low-density verdict class as several rejected candidates above.

## Where the shadow pilot stands (2026-09-16)

Asked plainly by Daniel: is it worth swapping Haiku for MiniMax? Data
to date, `shadow_curation_comparisons` plus the per-item reviews above:

- **Bright sources:** 57 comparisons since 09-06, 13 of them errors on a
  single day (09-09, a 404 when the free model id disappeared), 40/44
  valid ones agree (91%).
- **Instagram:** four daily batches. 09-13: 8 of 22 chunks lost to
  reasoning exhausting `max_tokens` (fixed with the thinking budget +
  chunk 10); 09-14: 0 lost; 09-15: 1 of ~15 lost (returned 9 rows for 10,
  a counting slip — the chunk held a real inauguración); 09-16: 0 lost.
- **Judgment on the edge cases, cumulative:** MiniMax was right where
  Haiku was wrong on Falun Gong (twice), circus (twice), Sewell, Los
  archivos de Gabriela, Osvaldo Cáceres and the past conversatorio; it
  matched Haiku's mistake on the ship models. No case yet where MiniMax
  was wrong and Haiku right on a scope call.
- **Tags:** under-tagged 13 vs 53 on 09-13; identical 5/5 on 09-15; 12 vs
  5 on 09-16 — noisy in both directions, and only tags on *approved*
  events matter, where the two have agreed.
- **Cost and speed:** at parity with Haiku once its reasoning tokens are
  counted (measured replay, "Prompt optimization" above), ~13× the
  latency, and one chunk in ~30 still comes back short. Haiku, with the
  #533 prompt, has lost zero chunks in the same runs.

Verdict unchanged from 09-14, now with numbers: **not as a replacement**
— the reliability gap is real and the savings aren't. What the data
argues for is different: MiniMax as a **safety net on approvals**,
not as the curator. Every wrong approval Daniel has removed since the
pilot started was one MiniMax rejected, so "Haiku approved, MiniMax
rejected" is a high-precision review queue — cheaper to read than the
full list, and it would have caught Gabriela and Cáceres on the day.
That's an admin filter over data already stored (per-item alignment of
the two reasoning columns), ~$3/month to keep the shadow on. Daniel's
call whether that's worth it; the shadow stays on until he says.

## Safety net on approvals (2026-09-16): the shadow becomes a veto

Naming, per Daniel (2026-09-17): this is not a "second opinion" — MiniMax
is not an alternative curator, it's the **safety net** that reviews
everything Haiku approves before it enters the site. Everything below,
the digest line, the veto prefix and the comparison label say "red de
seguridad" / safety net for that reason. Distinct from the cross-source
*axis* safety net (curation-policy.md), which is deterministic.


Daniel's decision after the standing above: keep MiniMax, but only where
its judgment has been demonstrably better — Haiku's approvals — and take
the human out of the loop ("si minimax rechaza lo quitas no más").
`lib/safety-net.ts`, Instagram pipeline only:

- After Haiku curates the batch, the items it APPROVED (~15-22 a day,
  against ~150 curated) go to the second model with the exact same
  prompt and chunking (`curateBrightSourceItems` against the OpenRouter
  client). The full parallel shadow on the Instagram batch is gone;
  bright sources keep theirs (one call per source run, negligible).
- A **scope rejection** from the second model turns the approval into a
  rejection before `insertCandidates` runs: the candidate is recorded in
  `rejected_candidates` with the reasoning prefixed
  `[VETO red de seguridad <model>] … — Haiku había aprobado: …`, carries
  the second model's `rejectionAxis` (so the cross-source axis safety net
  still applies), stays out of curation on later runs through the
  rolling window, and shows up in the daily digest as a rejection with
  that prefix. Nothing is inserted and then removed.
- Bounded on purpose. A rejection that carries the code filters' own
  marker (`[FILTRO DE CÓDIGO …]`) is NOT a veto — it means the second
  model approved the event and merely read the dates differently. An
  item the second model returned nothing for (a short chunk, a failed
  call) keeps Haiku's verdict: the second model's failure never removes
  anything. An item with several approved candidates is vetoed only if
  the second model approved none of them.
- The comparison row still goes to `shadow_curation_comparisons`, under
  the label `instagram_safety_net` — `real_status` is always
  `approved` there, so the admin's agreement rate for Instagram now reads
  "share of Haiku approvals the second model confirmed".

Why pre-insert rather than "insert, then mark removed": no half-visible
event, the axis net works on the rejection record, and the rolling
window keeps the post from being re-curated. The cost of reversing a
wrong veto is a manual add (the same as any missed event), which the
evidence so far — 8 disagreements on approvals, 7 right, the 8th shared
with Haiku — says will be rare. Projected monthly: Haiku Instagram
~$5.2, bright sources ~$1, MiniMax ~$1 → ~$7-7.5, and ~$4.5-5 once the
zero-yield accounts are pruned on 09-27.

## Stale pre-fix titles found and manually corrected (2026-09-06)

While testing the flyer redesign (see roadmap.md's own entry) against
real event titles, found 6 approved events whose `title` was a raw
caption fragment (e.g. "📸 Compartimos algunas imágenes de la inauguración
de Apaga la luz, exposición de los artistas egresados de la Escuela de")
instead of the real exhibition name — the exact failure mode 2026-08-29's
Haiku-title-wins fix (`mergeBrightSourceCandidate`, `discover.ts`) already
addresses. All 6 were created **before** that fix (2026-08-15 to
2026-08-26); a search for the same pattern after 2026-08-29 found none,
confirming the fix holds going forward and these were stale, never-
reprocessed records, not an ongoing gap. Corrected by hand, using the real
name each event's own `curation_reasoning` had already identified
correctly (Haiku's internal reasoning named the show right even when the
`title` field itself didn't).

A 7th case was structurally different, not a title-wording problem:
"🎨 Dos nuevas exposiciones llegan al ciclo Cabo de Hornos" was one row
representing **two distinct real exhibitions** ("Huellas de un atajo" by
Christian Yovane and "Adobe y sillerías" by Rodrigo Galecio, same venue,
same opening) merged together — the kind of case `additionalEvents`
(PR #485) exists to split going forward, but this record pre-dated that
feature too. Split by hand into two separate `events` rows (same source
photo/date/venue, each with its own title and artist).

## Cost governance

A self-tracked ledger keeps both processes bounded, without depending on
Anthropic's billing API.

### The self-tracked ledger

- **`system_config`** table — plain key/value config, editable directly (no
  redeploy needed): `monthly_budget_usd`, `max_total_regions = 200`.
  **Ceiling relaxed:** the original $10/month figure is no longer a hard
  cap — up to **$50/month** is acceptable if real event quality/coverage
  justifies it, confirmed against real measured Event Discovery costs (see
  above) that stay far under that even at meaningfully larger scale.
- **`api_usage_log`** table — one row per paid LLM call: model,
  purpose, token counts (including cache read/write), estimated cost from a
  hardcoded per-model $/Mtok table (`apps/curator/src/lib/pricing.ts`).
  Since 2026-09-17 the safety-net/shadow model's calls (OpenRouter
  slug in `model`, same `event_discovery` purpose) land here too — Daniel
  wanted MiniMax in the digest's cost section, and until then its spend
  existed only on OpenRouter's dashboard. The digest splits the ledger by
  provider (`isAnthropicModel`) into "Anthropic" and "MiniMax (segunda
  opinión)" lines; the monthly ceiling counts both. The admin's cost
  chart still labels the whole ledger "Anthropic" — a ~$1/month
  mislabel, to fix the next time that chart is touched.
  **Tavily spend is not tracked here** — it's a separate provider/billing
  relationship, tracked on Tavily's own dashboard instead of force-fit into
  a schema built around Anthropic's pricing shape.
- `apps/curator/src/lib/usage-tracking.ts` exposes `recordUsage()`,
  `getCurrentMonthSpend()`, `getConfigNumber()`, `isOverBudget()`, and
  `isOverRegionCap()` — any future code touching Anthropic spend should
  route through these.

### What happens when the ceiling is hit

Hitting `monthly_budget_usd` blocks **new region activation only** — under
the simplified, fixed ~100-unit design above, this specific mechanism is
less relevant (there's no automatic expansion to block), but the ledger and
ceiling still apply generally as a spend guardrail. Raising the ceiling is a
one-line SQL update, no redeploy required.
`apps/curator/src/lib/notify.ts` opens a GitHub issue (labeled
`budget-alert`, deduplicated) the moment the ceiling is hit.

### Cost-reduction techniques

- **Tavily's own `score < 0.15` filter** — dropped before reaching Haiku,
  confirmed zero observed event loss against real logged data.
- **Image filtering** (require alt text, cap per result, drop obvious
  chrome) — cut token volume roughly 60% in a real before/after comparison
  with no observed quality loss.
- **Bright sources curated once per run, not once per unit** — avoids
  paying to re-curate the same aggregator's content N times, one per unit,
  which was the original (wasteful, and inconsistent — see above) design.
- **Prompt caching** — implemented on Event Discovery's system prompt via
  `cache_control`. ~~Currently a no-op~~ **Corrected 2026-10-02**: this was
  true when written but the prompt has grown well past Haiku's 2048-token
  minimum cacheable prefix since (axis policy, institutional exclusion,
  anti-reencuadre rules accreted over several PRs) — confirmed via real
  `api_usage_log` data that `instagram` and `bright_source` both show
  nonzero `cache_creation_input_tokens`/`cache_read_input_tokens` (~2:1
  read:write ratio). Caching is live and already reflected in the real
  costs below; no code change was needed, it started working on its own
  once the prompt crossed the threshold.

**Deferred: the Batch API** (50% discount on tokens only — doesn't apply to
Tavily's separate billing, and adds real complexity, submit-then-poll
instead of a single synchronous call). Worth revisiting only once real
volume at the ~100-unit scale justifies it.

### Real cost, measured (Event Discovery, current Tavily+Haiku design)

A full PoC run (3 test units + the bright-sources pass): **~$0.10-0.15** in
Anthropic spend per run, plus Tavily credits comfortably inside its free
1,000/month tier even projected out to ~100 units run once a month. See
"Real cost, measured" under Event Discovery above for the fuller breakdown,
including the image-token-cost tradeoff and why prompt caching doesn't
apply yet.


### Real cost, measured — Instagram pipeline, and the projection after the 2026-09-13 changes

Everything below comes from the same day's measurements, not estimates:
`platform_cost_snapshots` for Apify, `api_usage_log` for Haiku, OpenRouter's
own bill (read by Daniel) for the shadow model, and post timestamps decoded
from Instagram shortcodes for the cadence simulation. Numbers are per Apify
billing cycle (the 13th → the 13th).

| Component | Unit cost (measured) | Before (Sun/Wed) | After (daily Mon-Sat, PRs #518-#523) |
|---|---|---|---|
| Apify `instagram-post-scraper` | $0.0017 per post fetched, no per-run/per-profile charge | ~$5-5.5, with the `resultsLimit: 5` cap silently dropping posts and 18-64% re-fetch waste on runs after adding accounts | **~$5-5.6** — ~95-110 posts/day uncapped, zero re-fetch |
| Haiku, Instagram curation | $0.0019 per post curated | ~$4-4.5 (only 70% of fetched posts reached it) | **~$5.5** (collab posts now attributed → ~97% reach it) |
| Haiku, bright sources | ~$0.08-0.14 per run | ~$1 | ~$1 |
| MiniMax shadow (pilot) | ~$0.001 per item | ~$3, of which ~$0.16/run wasted on empty chunks | **~$3**, no empty chunks expected — confirm on the 09-16 bill |
| GitHub Actions / Resend / Vercel | — | $0 | $0 |
| **Total variable** | | **~$13-14** | **~$14.5-15** |

So roughly **+$1-1.5 per cycle**, and none of it comes from the cadence:
Apify is billed per post fetched with a per-account cutoff, so six runs a
week fetch the same posts two would. The increase is the collab-post fix
(content that was already paid for at Apify and thrown away before
curation). What the cadence buys is coverage: inauguraciones seen *before*
they happen go from 74% to ~93%.

**The binding constraint is Apify's $5 credit, not the cadence.** With
~175 accounts the credit runs out around day 22-25 of the cycle whatever
the cadence; this cycle started with $1.10 spent on day one (the 2-week
catch-up), so the credit is expected to run out around **October 7**,
~6 days before it renews. Daniel's explicit call (2026-09-13): accept a
short end-of-cycle blackout rather than pay. Posts published during a
blackout are still fetched afterwards — the per-account cutoff is the
last successful fetch, now capped at 7 days (`MAX_LOOKBACK_DAYS`) — but
the inauguraciones announced in that window are lost as calendar moments
(the 09-13 catch-up recovered 10 expos and exactly 1 future inauguración
from 253 older posts, while 9 inauguraciones had already expired). The way
back under $5 without paying is pruning the ~26 municipal accounts with
zero yield, deferred to a fair re-measurement around 2026-09-27/30 (they
were added days before the blackout and were the accounts most affected by
the collab bug).

**Efficiency, before → after, same measurements:** inauguraciones seen
before opening 74% → ~93%; fetched posts reaching curation 70% → ~97%;
accounts losing posts to the 5-per-run cap 7 per 4-day run → ~0 (the cap is
now 5 per day); Haiku chunks lost 1/22 → ~0; shadow chunks lost 8/22 → ~0;
Apify re-fetch waste 18-64% (after adding accounts) → 0; Instagram job
wall-clock 57 min (2-week batch) → ~5-10 min expected for a daily batch
(chunks of 10 in waves of 4, shadow in parallel).

**Still unknown, and when it gets known:** the uncapped daily post volume
(95-110/day comes from a single clean run, 2026-08-29) — one week of
daily `platform_cost_snapshots` fixes it; whether 4,000 thinking tokens is
enough for MiniMax on a 10-post chunk — the 2026-09-16 run; how much
in-batch dedup ("duplicado del ítem [N]") is lost with 10-post chunks,
showing up as more `duplicate_skipped` downstream — the week's run
summaries.

## Pre-Haiku candidate filtering: category exclusion, and why Apify is the hard one (2026-10-02)

Trigger: a real 30-day `api_usage_log` pull showed Haiku+MiniMax at ~$9/mo,
touching the informal $10/mo ceiling Daniel tracks personally (separate
from `monthly_budget_usd`'s $50 hard cap above — this is a tighter,
self-imposed target). Everything below reduces Haiku's candidate volume;
none of it touches Apify, which turned out to be a structurally different
problem (see its own subsection).

### Web pipeline: three prefilters (PRs #603-605, 2026-10-01)

- `isObviouslyExpiredByDate` (extractors.ts) — skips a bright-source item
  before `curateBrightSourceItems` when its own `structuredEndDate` or
  `rawDateText` ("MES AAAA", 3-month grace window) is obviously past.
  Measured trigger: 41 candidates from galeriametropolitana.org (a 2005-2026
  historical archive, month+year only) and 9 from galeriahifas.cl, approved
  by Haiku on content grounds and only then discarded by
  `isCurrentOrUpcoming` — a real Haiku call spent on content already known
  stale.
- `findPreCurationDuplicate` (run.ts) — reuses `insertCandidates`' own 4
  matching tiers (title/locationDate/fuzzy/sameVenue) BEFORE curation,
  narrowly scoped to items with trusted structured `location`+`placeName`+
  full date range (never `locationHint`, which is a hint for Haiku to
  confirm, not a fact). Measured trigger: chilecultura.gob.cl (national
  aggregator) re-reporting an exhibition already sourced from the
  institution's own primary source (MNBA, CNAC, MAVI) under a different URL
  every run it stays open — 12 of one day's 46 cross-source
  `duplicate_skipped` outcomes.
- Removed `artes.uchile.cl` as a registered source — measured 2026-09-30:
  13 of its 15 historical insertions were MAC exhibitions `mac.uchile.cl`
  already reports directly (it only "won the race" some weeks on timing),
  1 more independently found by `uchile.cl` root, leaving ~1 genuinely
  unique event in its whole history against real, measured noise (17
  content rejections + a chunk of the 46 cross-source duplicates above).
  `uchile.cl` root is a real superset of its scope — no coverage lost.

Both prefilters follow the same posture as every other deterministic
pre-Haiku check in this file: never invent a verdict, only skip what's
already decidable from data the extractor/dedup index already has: a
missed opportunity costs one Haiku call; a false positive here would
silently drop a real, distinct event, which this dedup system has never
risked.

### Instagram: blind category filter (PR #608) vs. account-scoped exclusion (PRs #609-611)

Measured against the FULL available Instagram history (45 days, 2,927
candidates): 85.7% of all IG candidates are rejected outright, overwhelmingly
generic out-of-scope content (talleres, conciertos, charlas, podcasts,
obituarios) from institutional accounts that post everything, not just art
— not axis violations, not ambiguous scope calls.

**Tried and measured, NOT shipped as a blind filter:** excluding
taller/concierto/charla/conversatorio/teatro/danza/circo/feria by keyword
across all accounts would have avoided 902 Haiku calls (37% of all IG
rejections) but cost **22 of 215 real inserted events (10.2% of everything
Instagram published in the window)** — e.g. a real exhibition literally
named "Materia Prima" from "Taller Barros de Pomaire", a circus-arts
creation-process showcase Haiku correctly distinguished from a conventional
circus show. Daniel's call: not worth it, the words genuinely co-occur with
real exhibitions too often. Rejected outright for the same reason:
`BOOK_LAUNCH_PATTERN`'s own doc comment (`instagram-item.ts`) already noted
"taller"/"concierto" are too risky to keyword-filter blind.

**Shipped instead — `OUT_OF_SCOPE_CATEGORY_PATTERN`** (PR #608,
`instagram-item.ts`): podcast, obituario/condolencias/funeral/velatorio/
misa, títere, ópera, salud pública, recordatorio, recital, lanzamiento —
measured ZERO real inserted events matching any of these across the full
45-day history, unlike the categories above. Same "rejected every time in
practice" bar as `BOOK_LAUNCH_PATTERN`, not a new one.

**Shipped second — account×category exclusion** (PRs #609-611): the
missing piece wasn't the word, it was the account. Cross-referencing
rejections/insertions by `source_account` (via `instagram_source_post_stats`,
live since 2026-09-19) showed the same risky categories above are 100%
noise for ~70 of ~75 accounts that trigger them at all — only a handful
mix noise with real yield. Three phases, each independently reviewable:

1. **`scripts/measure-account-category-exclusions.ts`** — reusable,
   read-only report, cross-references `discovery_run_summaries` against
   `instagram_source_post_stats`. Defaults to local Supabase like every
   other script in `scripts/`; production credentials are supplied by
   hand, never committed.
2. **`apps/curator/src/lib/instagram-category-exclusions.ts`** — 133
   static (account, category) pairs, each requiring >=2 measured
   rejections AND zero real insertions ever for that exact pair. Narrower
   than "account," not blanket: `culturallascondes` is excluded for
   concierto/charla/conversatorio but explicitly NEVER for taller, where
   it produced a real event. `taller_99` was excluded from the list
   despite passing the mechanical threshold (3 rejections, 0 real in the
   window) — a real, known engraving workshop, human judgment call over
   a small sample.
3. **`matchExcludedCategory`** (`instagram-item.ts`), wired into
   `instagram-discovery/run.ts` right after the already-seen filter, before
   `isCaptionWorthCurating`. Deliberately AFTER `usernamesWithNewItems` is
   computed — a filtered post still counts as "the account is active" for
   adaptive-cadence purposes. Every filtered candidate is upserted into
   `rejected_candidates` with an explicit `[FILTRO DE CÓDIGO: cuenta "X"
   excluida para categoría "Y"]` reason — an audit trail, not a black box,
   same posture as the web prefilters above.

**Phase 4 (re-measurement):** scheduled as a one-time Claude Code task,
fires 2026-11-02 — checks the 133 pairs for regressions (a real insertion
would mean removing that pair immediately) and proposes new candidates from
accounts that have since accumulated enough clean history. Never
auto-applies; same human-review posture as adding a bright source.

**Projected impact (linear estimate from real 30-day cost-per-candidate,
not yet confirmed against a real bill):** ~910 Instagram candidates/month
avoided combined (both mechanisms) → Haiku ~$7.06/mo → ~$5.13/mo projected.
**MiniMax is NOT expected to move** — `applySafetyNet` only reviews
candidates Haiku already APPROVED, and every filter above was specifically
measured to remove only candidates Haiku would have REJECTED anyway; the
set of approvals, and therefore MiniMax's ~20 items/day workload, is
unchanged by construction. A second one-time task (2026-10-16) checks this
projection and MiniMax's real stability against actual `api_usage_log`
data.

### MiniMax's own reasoning budget already has a cap — left alone

`SHADOW_REASONING_BUDGET_TOKENS` (`model-comparison.ts`, default 4000
tokens) already bounds MiniMax's thinking phase on both the shadow-pilot
and safety-net paths (both go through `createShadowClient`) — added
2026-09-13 after an uncapped run ate the whole `max_tokens` ceiling on 8 of
22 chunks. Not currently overridden in either GitHub Actions workflow, so
production runs on the code default. Considered lowering it further
(2026-10-02) and explicitly declined: `recordUsage` sums output across
every chunk in a run, so the real reasoning-vs-JSON split isn't visible in
`api_usage_log` alone, and — more importantly — this is the one mechanism
that exists specifically to catch Haiku's own real mistakes (Falun Gong
×2, circus ×2, Sewell, among others, all named in `safety-net.ts`'s own
doc comment). A cost lever that makes the safety net think less is a
quality/safety tradeoff, not a free optimization — left at 4000 pending a
deliberate, measured decision, not a default-driven one.

### Apify: why the easy pruning is already gone

Apify's `instagram-post-scraper` has no per-run/per-profile charge, purely
$0.0017/post fetched (confirmed in its own actor pricing, not inferred) —
so unlike Haiku, nothing upstream of the fetch (today's filters, cadence)
touches this cost at all. The only lever is fetching fewer posts, which
means either a lower `resultsLimit` (measured 2026-09-28, Daniel declined)
or removing accounts outright.

Checked two hypotheses for a safe prune (2026-10-02), both came up short:

- **High-volume accounts with sporadic real yield** (culturaprovidencia 41
  posts/13d, centroculturalquillota 38, teatromunicipalchillanoficial 36)
  — their real events (4 of the 6 checked) aren't duplicated by any other
  registered source (chilecultura.gob.cl independently covers SOME of
  Teatro Municipal de Chillán's other exhibitions, but not these specific
  ones). Removing all three would have saved ~$0.52/month against 4 lost
  real, unique events. Not worth it.
- **Confirmed zero-yield accounts** — cross-referencing all 156 active
  accounts against `events.source_account`'s full history (since
  2026-08-06) found 39 with literally zero real events ever; filtering out
  ones too new to judge fairly (added after 2026-09-11, same fairness bar
  as the 2026-09-28 pruning) leaves 32 confirmed. Combined, they generate
  only ~155 posts/month (~$0.26-0.30/month) — smaller than the hypothesis
  above, because the structural pattern is the opposite of what a
  "high-volume junk" prune needs: the top 25 accounts by volume (43% of all
  fetched posts) are almost all accounts that have produced a real event at
  least once. High posting volume correlates with being an active
  institution that occasionally holds a real exhibition, not with being
  noise.

**Conclusion:** no pruning move currently on the table reduces Apify
spend meaningfully without losing real, unique coverage. The remaining
options are the ones already on record — a lower `resultsLimit` (declined)
or the $19/month paid plan as the cost of continued registry growth, not a
reduction. One account flagged to revisit, not act on yet:
`ccesantiago` (added 2026-09-24) already shows 21 posts/13 days — the
highest volume of any zero-yield account — but hasn't had a fair chance
yet; check it alongside the Phase 4 re-measurement above.

## MiniMax: shadow off the web pipeline, safety net on what will really be inserted (2026-10-02)

Trigger: the corrected cost forecast (above) found that the MiniMax shadow
on bright sources — every candidate re-curated, one call per source run —
had grown to ~$0.35 a run (~$3/month) once many web sources went live, for
a comparison nothing acted on. The 2026-09-14 pilot had already concluded
MiniMax would not become primary. Daniel's call: drop the shadow, and give
the web pipeline the same *safety net* Instagram has had since 09-16 — but
pointed only at what will really be inserted.

**PR #618 — shadow removed.** `startShadowCuration` and its call sites in
`event-discovery/run.ts` are gone. `shadow_curation_comparisons` rows with
pipeline `bright_source` stop accumulating (history kept).

**PR 2 — safety net, both pipelines, narrowed.**

- `applySafetyNet` takes a pipeline (`instagram` | `bright_source`) and an
  optional `shouldReview(candidate)` predicate. Comparison rows are labeled
  `instagram_safety_net` / `bright_source_safety_net`, so /admin counts them
  apart; log lines use each pipeline's own prefix.
- `wouldInsertAsNew(candidate, seenKeys, now)` (event-discovery/run.ts) is
  the predicate: Haiku approved it, it has a `sourceUrl`, it is current or
  upcoming (`isCurrentOrUpcoming`), and none of `insertCandidates`' five
  dedup tiers (title, sourceUrl, location+date, fuzzy, same-venue) matches
  a stored event. The matching block was extracted verbatim from
  `insertCandidates` into `findExistingMatch` — the predicate and the real
  insert can't drift apart — and `findExistingMatch` is read-only.
- Ordering matters: the net now runs AFTER `enrichCandidates` (which can
  recover run dates and so change what is expired) and right before
  `insertCandidates`, in both pipelines. Previously the Instagram net ran
  before enrichment and reviewed everything Haiku approved, including
  duplicates and already-expired events that `insertCandidates` threw away
  a moment later — MiniMax calls that could not change any outcome.
- Semantics are unchanged from 09-16: only scope rejections veto; the
  `[FILTRO DE CÓDIGO` marker is not a veto; a MiniMax failure keeps
  Haiku's verdict; an item with several candidates is vetoed only if
  MiniMax approved none. A veto is recorded in `rejected_candidates` as
  `[VETO red de seguridad <model>] …`, exactly as for Instagram.
- Web scope: only bright sources that return structured **items** (the
  `kind: "items"` path, which is where `curateBrightSourceItems` runs) get
  the net. Sources processed as raw text blocks are not covered — they go
  through a different curation call and none of today's high-volume sources
  use it. If one does later, that is the gap to close.
- Injectable for tests: `RunDeps.safetyNetClient` (default
  `createShadowClient()`, `null` disables). `run.test.ts` has a wiring test
  (a new item vetoed by a fake MiniMax is never inserted and leaves its
  `rejected_candidates` row; a duplicate is never sent to the net) and
  `would-insert-as-new.test.ts` covers the predicate.

**Expected cost:** MiniMax was ~$4.4/month (IG net ~$1.35 + web shadow
~$3.0); with the shadow gone and both nets reviewing only would-insert
items it should settle around ~$1.3/month — lower on the IG side than
before, since duplicates/expired approvals no longer go to MiniMax. To
confirm with real data: the 10-16 verification task checks that no new
`bright_source` shadow rows appear and compares MiniMax's `api_usage_log`
spend per run.

**Veto audit (Daniel's rule: no human in the loop, but we read them).**
`rejected_candidates` rows whose reason starts `[VETO red de seguridad`
are the only way to catch a wrongly vetoed real event — same lesson as the
category-exclusion title audit. A one-time review of web+IG vetoes is
scheduled for ~2026-10-11.

### First live run of the narrowed safety net: Saturday 2026-10-03

First Instagram run after #618/#619 (cron 13:27Z, merged the night before).
What the numbers said: 94 posts fetched from 60 accounts → 21 filtered by
account×category → 72 candidates to Haiku, **$0.138** (Thursday $0.242
unfiltered, Friday $0.175); per fetched post that is ~$0.0015 against
~$0.0019 before the filters. MiniMax **$0.012** against $0.032 Friday and
$0.084 Thursday: of 18 Haiku approvals 12 were already stored and 1
expired, so the net reviewed 5 posts (6 candidates, ~7k input tokens)
instead of everything. Total LLM for the day $0.15 vs $0.33 on Thursday.
3 events inserted (Cuarto Oscuro, Donde el Afecto Ocurre, Habitar las
Huellas), 2 vetoed.

Reading the 2 vetoes and the 21 filtered titles against the real posts
(Chrome) found three things:

- **A real false veto, caused by the veto rule, not by MiniMax.** The
  `antennaorg` "Viernes de Antenna Recomienda" roundup lists a Santiago
  theater piece and "XII Bienal Internacional de Artes de Valparaíso"
  (until Feb 2027). Haiku approved the Bienal; the second model returned
  only the theater piece, rejected as a function — correct — and the
  per-URL rule ("nothing approved at this URL → veto every Haiku approval
  at it") removed the Bienal on a verdict about a different event.
  Existing since 09-16; the first of 52 IG vetoes with a title/reason
  mismatch. Fixed: a veto now applies per candidate and only when the
  rejection is about the same event (`isSameEvent`): a title in common
  wins; otherwise a conflicting city or conflicting run dates (both sides
  filled in) mean different events and Haiku's approval stands. Missing
  data never blocks a veto — a strict title match would have silently
  dropped 8 of the 52 historical vetoes (the models often title the same
  event differently: "Registro Nacional de Espera" vs "Banco de Horas"),
  all of them scope-correct. Rejected rows carry a location 100% of the
  time (1,267/1,267 Haiku rejections since 09-20), which is what makes the
  city check usable. The Bienal itself is still not on the site (not in
  `events`); `biav_valpo` is a registered source, so a later run may pick
  it up, otherwise it is a manual add — note the account's own registry
  note says the poster reads "XIII" while Antenna's roundup says "XII".
- **`taller_99` "Grabados Antigrabados": a defensible veto.** The post is
  the recap of a workshop held in Biblioteca Nacional "en el marco de la
  exposición" (open until Oct 9); Haiku approved the exhibition off a
  workshop recap with no dates, MiniMax rejected "the workshop, not the
  exhibition". A real exhibition with days left, but a thin source —
  left as is.
- **A real exhibition was filtered by account×category and no one lost
  anything only because another source had it.** `ccesantiago` "Nueva
  exposición en la Galería de la Memoria" — the inauguration of "Llevaban
  un mundo nuevo en el corazón" at the Museo de la Memoria (until
  2027-03-28) — was excluded for category *conversatorio* because the
  caption closes with "…y un conversatorio el 6 de octubre". The event is
  on the site already (web source), so nothing was lost, but it is the
  residual risk named on 10-02 happening: a real exhibition post that
  mentions a secondary talk. Of the 42 titles filtered on 10-02/10-03,
  exactly 1 contained "exposición/inauguración/muestra" (2.4%). Not
  changed — the title audit scheduled for 2026-11-02 should count these
  across the full month before deciding whether a title-keyword rescue
  ("exposición" in the title overrides the category exclusion) is worth
  the extra Haiku calls.

## Oct 4-7 reviews: first web runs with prefilters + net, and the 1000-row cap (2026-10-07)

**Web run, Sunday 10-04 vs Tuesday 09-30:** 70 candidates vs 184, expired 59→6, cross-source duplicates 46→18; Haiku $0.193 vs $0.449; MiniMax net 4 calls
$0.012 vs the old shadow's $0.349 → $0.205 vs $0.798 per run (−74%). The net vetoed 3 of 6 reviewed candidates: Foro de las Artes (month-long multidisciplinary
festival) and Expo Hojalata (community fair) were correct; "10 años resistiendo memoria" (Parque Cultural de Valparaíso) was a real textile/memory exhibition vetoed
for "no verifiable content" because the park's wp-json feed carried `extracto_corto: "jjkjkj"`. An unverifiable description is not an out-of-scope call, but the 90-day
rejection window kept it from being re-curated before the show ended, so it was added by hand. Measured rarity: that is the only gibberish description in the bright
sources' history; "texto insuficiente"-type rejections are ~2% of web rejections, and 3 of 107 web events have descriptions under 25 characters — no extractor change.

**Veto rule fix (PR #620).** A roundup post listed a Santiago theater piece and the XII Bienal de Valparaíso; the second model returned only the theater piece
(rejected) and the per-URL rule vetoed Haiku's approval of the Bienal. Vetoes are now per candidate and apply only when the rejection is about the same event
(`isSameEvent`: shared title wins; otherwise a conflicting city or dates mean different events; missing data never blocks a veto).

**The 1000-row cap (PRs #633, #634).** PostgREST truncates every response at `max_rows = 1000` without an error. `loadRecentlyRejectedSourceUrls` read
`rejected_candidates` (3,703 rows in the window) with a plain select, so ~73% of rejected URLs — the newest ones — were never excluded before curation. The table
crossed 1,000 rows around 2026-09-13; the cost showed from 09-23 (web volume had quadrupled): re-rejected candidates cost ≈ $0.14 a run on 09-23/27/30, $0.055 on 10-04
and $0.092 on 10-07 (≈ $0.58 over five runs), and Expo Hojalata / Foro de las Artes were judged by Haiku and by MiniMax twice. It was not visible earlier because the
per-run cost jump on 09-20 had a real cause (many web sources went live) and the forecast baseline absorbed it; only comparing which URLs repeat between consecutive
runs shows it. Fix: `lib/fetch-all.ts` `fetchAllRows` (range paging, ordered by id) on `loadRecentlyRejectedSourceUrls`, `loadExistingKeys` (events passes 1,000 around
November — a truncated load would have silently disabled every dedup tier) and the two region conflict checks; web `fetchApprovedEventsFromDb` pages `events_public` the
same way (493 live events, ~+10/day). Instagram was not affected in practice (it only fetches new posts). **Still latent:** `unstable_cache`'s 2 MB entry limit
(events payload ~751 kB at 493 events → ~1,300 events), newsletter/social-publish `events` selects, and the `api_usage_log` monthly selects (≤334 rows/month).

**Cross-source duplicates are now remembered for 14 days.** Of the repeated candidates in a web run, ~20 of 86 were approved by Haiku and then dropped by
`insertCandidates` as duplicates of an event already on the calendar; with no record they were re-fetched, re-curated and re-dropped every run (~$0.05). They are now
written to `rejected_candidates` with reason `[DUPLICADO: ya en el calendario como "<título>" (<id>); no se vuelve a curar por 14 días] …` (no region/anchor date, so the
axis-conflict check can't mistake them for a verdict; not for Instagram, which never re-fetches old posts) and `loadRecentlyRejectedSourceUrls` excludes them for
`DUPLICATE_SKIP_WINDOW_MS` (14 days) instead of a rejection's 90 — shorter because this one stops being true if the original is removed.

**Duplicates on the site.** ~4% of events inserted since August are duplicates. Shapes that defeat the dedup tiers: venue-name variants (also three `venue_id`s for one
place), one side without run dates (news article, reopening post), titles with a subtitle/series prefix, the account's own name used as the place. A report-only detector
(same city + same exact run range + 1 distinctive token / same place + same end date + 1 token / ≥2 distinctive tokens, excluding guided visits) runs as block 5 of the
Monday task; its first pass found "La veta" (3 copies) and MAM Chiloé, both removed. Next step, after 2-3 weeks of measured precision: a deterministic prefilter plus a
MiniMax adjudication at the safety-net step, piloted on Google Alerts (the source with the worst duplicate/exclusion rate: 3 of 9 inserted needed manual removal).

## safa.cl as a bright source: festival agenda via two public JSON endpoints (2026-10-11)

**Trigger.** SAFA (Santiago Festival de las Artes, 6-11 Oct 2026, 150+ spaces, 800+ activities) was almost entirely absent from the calendar: Camila flagged the
missing Taller Infante opening, and Daniel loaded it and Taller Navarrete by hand. SAFA had been skipped on 2026-09-13 because it was unclear whether a whole festival
counts as an event; the answer is not to ask: the festival is never an event itself, each of its exhibitions/openings is, judged like any other.

**Feasibility: a plain `fetch` is enough, no headless.** `/programa/agenda` is an empty shell filled by `programme-agenda.js` from two public JSON endpoints
(`robots.txt` allows everything): `/programa/agenda.json` (the whole programme: one row per activity-day, plus `eventsFilterMeta` = activity id → `tipos`, days) and
`/programa/eventos/detalle?ids=…` (batch, 40 ids per call verified; per activity: description, photo, `espacio`, `direccion`, `comuna`, and `fechas` with real hour
labels). 243 activities on the 2026-10-11 snapshot, all with description and photo; a full fetch is 1 + 7 requests, ~5 s. No per-activity public page exists (the card
click opens a modal), so `sourceUrl` is the venue's public `/programa/espacio/<id>` page plus `?evento=<id>&edicion=<year>`, unique per activity because
`rejected_candidates` is keyed by `source_url` (a bare venue URL would let one rejection block every other activity at that space) and the year protects against a
future edition reusing ids. `/programa/espacio/<id>` lists the venue's activities, so the link lands somewhere that shows the event.

**Scope prefilter, before Haiku (extractor config `includeTipos`).** SAFA's "events" are activities of any kind. Counted on the snapshot: Exposición 102, Inauguración
27 (one activity has both) → 127 kept; Visita Mediada 46, Encuentro con el artista 29 (talks and open studios), Taller 22, Conversatorio 9, Charla/Cine/Música/
Performance 9 → 116 dropped. Every dropped title was read: guided visits, workshops, talks, screenings, book launches, open-studio days. Not a scope decision (Haiku
still judges the rest); it only avoids paying to ask about the obviously out-of-scope format. 12 Exposición/Inauguración pairs with the same title at the same space
are merged into one item (the Inauguración's opening + the widest day span) → **115 items**, ≈ 23k input tokens, ≈ $0.10 for a whole edition with real Haiku pricing
(estimate; not run with Haiku — no spend, no production run). Items already on the calendar through the venue's own source are dropped by the existing cross-source
pre-filter before Haiku, so the real cost is lower.

**Dates — the honest limit.** None of the 102 Exposición descriptions states the exhibition's real run, so `structuredStartDate/EndDate` are the first/last day SAFA
lists the activity open: the festival window, not necessarily the show's closing. A show that continues after 11 Oct will read as ended on the 11th if SAFA is its
only source. SAFA counts as an aggregator for `shouldReplaceExisting` (no `fixedLocation`), so the venue's own site/Instagram wins ties. An Inauguración activity's
first listed day + start hour (≠ the 00:00 all-day placeholder) becomes `BrightSourceItem.structuredOpeningDatetime`: new optional field, used by
`mergeBrightSourceCandidate` over whatever Haiku reads, with `openingTimeConfirmed = true`. Verified live: Taller Infante → opening 2026-10-08 19:30, Providencia,
José Manuel Infante 1428; Taller Navarrete → 2026-10-08 19:00. `BrightSourceItem.address` (new, optional) carries the per-item street address for the Maps link,
same role as `fixedLocation.address` for single-venue sources.

**Privacy.** Activities flagged `direccion_confidencial` are skipped; email addresses in descriptions are stripped (one was seen, in an activity the prefilter drops
anyway); the endpoints carry no other contact data and nothing personal is stored in the repo.

**Between editions.** Past-dated items are discarded for free by `isObviouslyExpiredByDate` (and recorded in `rejected_candidates` once), so the weekly fetch costs
nothing until a new edition publishes. When the next edition is announced: re-check the URL, `tipos` vocabulary and whether run dates are stated.

**Venues.** Not imported. `venues` is derived exclusively from approved events (`lib/catalog.ts`), there is no import path for bare venues, and adding one would be a
hack. Rough overlap on the snapshot: of ~83 distinct spaces among the 115 items, roughly half were already in `venues`; the rest (e.g. Taller Infante, Taller Navarrete,
Galería Cripta, Galería Madre, Galería QUQU, Palacio Pereira, Centro Cultural Montecarmelo) will enter the catalog when their events are approved.

**Tests.** `extractors.test.ts` (tipos selection, mapping, email stripping, opening vs. all-day placeholder, skips, merge rules, expiry), `sources.test.ts`
(dispatch against the real config, 40-id chunking, partial chunk failure, malformed/empty programme), `discover.test.ts` (opening override, address, prompt line).

## gam.cl as a bright source: server-rendered cards, and extractDateRange inherits the start's month/year (2026-10-12)

**Why.** Group B of the SAFA venue radar (spaces already in `venues` without their own source) asked whether a source of its own would catch what other channels miss. For the Centro Cultural Gabriela Mistral the answer was yes: GAM had 6 events on the calendar (Instagram of third parties, arteinformado, chilecultura), and none of the 5 upcoming shows on its own site (COCÚN, *Del León a la Bestia, 100 años de animación en Chile*, *Exposición Salvataje*, SUBREALISTAS, *Mundo Pepo*) was in `events`.

**What.** `https://gam.cl/es/que-hacer-en-gam/artesvisuales/` is plain server-rendered HTML — a `box-cat side-box-stickers` block per show with title, date range and a link to its `/artesvisuales/<slug>/` page — so it is an ordinary `articleList` config, no new extractor kind. The listing carries no prose; a `descriptionExtractor` (`div.description` on the detail page) recovers it before curation. Thumbnails are CSS `background-image` on the card link, which `extractImgTags` already handled (cclm.cl). `fixedLocation` Santiago + address; venue's own site, so it wins dedup ties against aggregators.

**The one code change.** GAM abbreviates ranges: `14 al 25 Oct 2026` (start month and year omitted), `25 Jun al 25 Oct 2026` (start year omitted), followed by a schedule in the same block (`19 al 31 Oct 2026 Ma a Sá — 10 a 18 h`; `27 al 31 Oct 2026 Concierto 30 Oct Vi — 19 h`). `extractDateRange` now falls back to the end's month for a missing `startMonth` and to the end's year for a missing start year, and subtracts a year when an *inherited* start year would put the start after the end (`20 Dic al 10 Ene 2027`). An explicit start year is never altered. Before this, a range with an omitted start month or year returned null for every source; no existing config relied on that.

**Measured live (2026-10-12).** 6 items, all dates parsed, all images and descriptions recovered; nothing expired. The mix is not all visual art (a media installation, an animation retrospective, a poetry/music encounter): Haiku judges scope, nothing is filtered by code.

**Known risk.** *La Veta* (MAPA's show at GAM, 25 Jun–25 Oct) is already on the calendar under the MAPA venue, and two other copies — from chilecultura (`Sala MAPA GAM`) and artes.uchile.cl — were soft-removed as duplicates on 2026-10-05. `loadExistingKeys` reads rows regardless of `removed_at`, so the GAM copy should be recognised against those, but that dedup is exactly what failed twice for this show; watch the first run for a fourth copy.

**Tests.** `extractors.test.ts` (inherited month/year, first range only, New-Year crossing, explicit start year untouched), `sources.test.ts` (real-config fixture of three cards: title, URL, dates, relative background-image, kept schedule text; description recovery from a detail page; not an aggregator).

## Apify moves to the Starter plan (2026-10-13)

The Free plan's $5 credit is a hard limit: the 2026-08-30 and 2026-10-10 blackouts were both Apify refusing runs (workflow green, 0 posts, `apifyError: "Monthly usage hard limit exceeded"`).
The 09-13 → 10-12 cycle reached $10.00 because the account also carried a $5 promotional credit; the 10-13 cycle was back to $5, which at ~$0.37 a run-day (cost scales
with posts fetched, not with runs, so a lower cadence would not have saved it) would have run out around 10-26 and left ~16 dark days. Daniel subscribed to **Starter ($19/month,
$19 prepaid credit, next invoice 2026-11-13 — the cycle anchor stayed on the 13th)**. Excess usage is now billed (up to the usage limit in Apify's billing settings) instead of
blocked. Headroom at today's ~$0.06 per account per month of Apify plus ~$0.03-0.04 of Haiku/MiniMax: roughly 300 accounts before the credit is used up (about 250 before the
informal $10 LLM ceiling is hit); the real ceiling is the supply of relevant spaces (the 104-space SAFA radar yielded 7 accounts). `APIFY_FREE_TIER_USD` is now 19 (both copies) and
the digest/`/admin/costos` lines say "crédito del plan agotado … el excedente se factura" instead of "límite alcanzado — sin nuevas corridas". Billing country must be Chile: with
Czech Republic selected Apify added 21% VAT ($22.99 instead of $19.00).

### Wednesday 2026-10-14: the 14-day duplicate memory works; a sourceUrl-tier false duplicate

Web run: 31 candidates (86 on 10-07, 36 on 10-11), 2 duplicates skipped (18-20 before the memory existed), Haiku $0.102 + MiniMax $0.008 = $0.110 vs $0.243 on 10-07. The new
GAM source (#647) inserted COCÚN and Exposición Salvataje without duplicates. Things the review found:

- **The MAM Chiloé exhibition came back a fourth time** (official title "18ª Muestra Regional de Arte Contemporáneo" from mamchiloe.cl, place "Museo de Arte Moderno de Chiloé"); removed by hand.
- **The sourceUrl tier treated a different show as a duplicate.** "Arrecia el temporal" (Museo Gabriela Mistral de Vicuña, 22-sep → 17-oct) was dropped on every run as a duplicate of
  "Yin Yin" (7-jul → 12-sep) because that museum's cartelera publishes every item under one url, and the first event stored under a url made every later event from it a "same sourceUrl,
  different title" duplicate. `findExistingMatch` now ignores a sourceUrl match when both events have full run ranges and the ranges do not overlap (two different shows); missing dates or
  overlapping ranges keep the old behavior. Not covered: siblings with the same range ("Mi amigo chileno" next to "Te creo paisaje", both copied from one MNBA page).
  About 2 real events in 3.5 weeks were lost this way (checked by listing approved candidates whose sourceUrl is held by an event with an unrelated title).
- **Veto call to know about:** "Mundo Pepo" (GAM, 12-nov → 27-dic; life and work of the creator of Condorito, original archives, in the visual arts hall) was vetoed as documentary/heritage.
  Added by hand by Daniel's decision: graphic art in an art hall is in scope even when it is retrospective.

### Thursday 2026-11-05: an Instagram post's opening line no longer stands in for its shows

Galpón Independencia posted two shows twice, and both times one candidate carried the caption's first line as its title: "Este sábado 31 de octubre inauguramos dos nuevas muestras !" (10-26, removed by hand) and "¡Seguimos con las puertas abiertas en Galpón Independencia!" (11-03, removed by hand). On 10-26 it came first, went in, and its sourceUrl dropped the two real shows as duplicates of it.
`isUmbrellaOfSiblings` (`event-discovery/run.ts`) now skips such a candidate on the Instagram pipeline when its title is an exclamation, opens the caption, and a differently-titled approved candidate from the same post names the same venue. Over 75 days of `discovery_run_summaries` (62 posts mixing inserted and skipped candidates) it fires on exactly those 2 posts; the third exclamatory title in that set ("¡Este octubre La Menuda se multiplica!") has no named sibling and stays.

Two neighbours of this case were measured and left alone on purpose:

- **Same post + same venue + same run is not a duplicate.** 26 candidates in the same 75 days had that shape, and it includes a venue's season announced in one post ("Coreografías involuntarias" and "Angelus Novus", Centro Cultural Las Condes). The rule above needs the exclamation for that reason.
- **"Deglución" (11-03) is not covered.** It is a work inside Convergentes, already listed, and the post names it in quotes. A single case in 75 days, and the phrasing is the same one single-work shows use ("su obra 'Ofertas de memoria'", a real event), so it stays a manual removal. The Monday routine's duplicate review covers it.

### Thursday 2026-11-05: siblings from one post or page are no longer each other's duplicates

The 2026-10-14 entry above left this open: when one post or page yields several candidates, the first one in takes the url in `seen.sourceUrls` and the rest are dropped as "same sourceUrl, different title", unless both have full run ranges that don't overlap. Same-season siblings and captions with no dates never pass that test.

Measured by replaying `discovery_run_summaries` (122 runs, 2026-08-18 → 11-05) through the real tiers: 39 approved candidates matched the sourceUrl tier and no other (34 distinct title + url, 37 dropped, 2 that replaced their sibling), against 1,018 approved `duplicate_skipped` in all. All 39 sat next to a sibling from their own batch; none was dropped against a row from an earlier run.

`sameSourceUrlUnlessDistinctShow` (`event-discovery/run.ts`) now compares a candidate with the rows inserted from its own `insertCandidates` batch, all of them and not only the last holder of the url. The url stops counting when the two titles fail `isLikelySameTitleWithoutRatio` and `isTitleSubsetOfOther` (the `sameVenueMatch` comparators), and the title has words of its own and isn't a guided visit or mediation. A row from an earlier run keeps the old behavior, as does `wouldInsertAsNew`, which has no batch.

Replayed, the 39 become:

| Result | Candidates | Which |
|---|---|---|
| Show missing from the calendar today | 11 | Mi amigo chileno, Raku Vitrina, Herbarium minerale, Topología del vacío, Revuelta, Geometría del agua, La aventura de los fósforos, Color y Arte: Paisajes del Cielo, En un lugar aparte, Selección de obras, plus Cine Expandido (see below) |
| Already live from another source, now arriving earlier | 10 | Sastrería Doméstica, Nidos, CIMIENTOS, ENTRE TIERRA Y ASFALTO, Recordar el futuro, (DES)NUDO, and four others; the later row merges through the title or venue tiers, so no second listing |
| Programme or fair, a real place to go but not a show | 5 | Occidentosis, El Vibrazo, Performance Fuera de Foco, Cuerpo y acción desde la imagen, Feria Arte Cerámica 2026 |
| New duplicate | 2 | "Festival FFAST.cl" next to the FFAST row; "Firmamento" next to "Firmamento - No hay flecha en el tiempo" (both dateless in the summary, so it may still merge on the opening day, which summaries don't keep) |
| Stays dropped | 11 | Visita Guiada ×4, Ballroom - Visita guiada ×2, Foro de las Artes - Visita guiada ×2, Mediación junto a artistas expositores, plus the second sight of Topología del vacío and ENTRE TIERRA Y ASFALTO, which merge by title into the recovered row |

The sourceUrl tier also picks the row `shouldReplaceExisting` overwrites, so this fixes a second loss: "Chicas Terremoto", with a confirmed opening, replaced "Cine Expandido: Tres paisajes del cine" (2026-10-06, same post), which is why that show isn't on the site. Now both stay. "ANATOMICA" ×3 is untouched: identical titles stop at the title tier.

Limits of the measurement: summaries carry no opening datetime, so the same-anchor-day tier can't be replayed. 37 skipped candidates matched no tier in the replay; 7 are "Arrecia el temporal" before the 10-14 fix and the rest were reviewed by hand, with no sibling loss among them. Nothing was backfilled by code. The two shows still open were added by hand the same day on Daniel's call: Raku Vitrina (opens 11-10) and Mi amigo chileno. Mi amigo chileno's candidate shows the limit of what a sibling inherits: the MNBA page names it as a companion show, and the candidate kept the MNBA's venue and run, while the show is at Il Posto's Sala de Archivos until March 2027. The row was checked against ilposto.cl, and that source had also lost it on 10-18 ("ubicación no reconocida", with "Sala de Archivos" as the only place text).

Correction (11-05, after review): "Ballroom" was never a show of its own, only a label Haiku gave a guided visit. "Ballroom - Visita guiada" (a912445e) was a duplicate of "El valor de construir" (5c64f39b, Casa Mecenas) and was removed by hand on Daniel's call; 5c64f39b's run end moved 10-25 → 10-31 from the post's "Disponible hasta el 31". Still open: `shouldReplaceExisting` lets a confirmed hour replace a row, and `excludedSourceUrls` keeps a url already held out of Haiku on later runs, so this only helps siblings that reach curation together.

### Monday 2026-11-16: a caption's opening sentence no longer becomes the title

The Sunday 11-15 carousel went out with a single slide titled "Te invitamos a una visita guiada dialogada junto al destacado periodista y escritor mapuche Pedro Cayuqueo, autor de His". The selection itself was right: that was the only eligible event opening Monday or Tuesday. The title came from `instagram-item.ts`, which uses the caption's first line when nothing is quoted, and Haiku kept it because it found no name of its own.

Over 75 days, 5 live Instagram events had that kind of title: the one above, "La obra de la ilustradora inglesa Marianne North es reconocida por su…" (also cut at 120 characters), "Entrada liberada este domingo en el MUG-UPLA 🖋💓", "Algunas de las obras que estamos mostrando en @espacioandreabrunson…" and "¡Este octubre La Menuda se multiplica! ✨". All 5 are real events, so the candidate is kept and only its title changes.

`readableTitle` (`event-discovery/caption-sentence-title.ts`) runs in `insertCandidates` on the Instagram pipeline, after `isUmbrellaOfSiblings` (which needs to see the exclamation). The title must open the caption, and then also be cut mid-line, open with an invitation ("Te invitamos", "Entrada liberada"…), @-mention an account, or be a sentence of 5+ words ending in "!" or an emoji. Such a title becomes "Exposición de {artist}", "Inauguración en {venue}" or "Visita guiada en {venue}"; with neither known it stays as it was. A first line alone or a long title alone is not enough: "KYNOPHOBIA", "PROCESOS DE MISTIFICACIÓN" and "ANIMALIA: Una lectura contemporánea del tejido en fibra vegetal a través del imaginario animal" are real names, and they stay as they are in the tests.

Known cost: two different shows at the same venue whose titles both get relabelled would share a title and hit the title tier. None in the 75 days measured.


### Thursday 2026-11-19: a model checks what the dedup would store as new

After #702 stopped overlapping Instagram runs, about two duplicates a day were still removed by hand. None of them can be caught by comparing words, which `findExistingMatch` already documents ("América despierta", 2026-08-14): a venue posting again about its own show (inauguration photos, thanks, "últimos días", a guided visit), another account announcing it under the artist's name, or one post covering shows already listed. The opposite shape, several different shows opening the same minute in one room (the 8 MAC shows), shares just as few words.

`lib/duplicate-check.ts` asks Haiku 5.5 (low effort) about each candidate `wouldInsertAsNew` lets through, the same set the safety net reviews, against the live approved events (last date no earlier than yesterday) of its comuna or its account. One call per candidate. A match only counts with `confidence: "alta"`; then `insertCandidates` skips it like any other duplicate (sighting, 14-day memory on the web pipelines). It can only remove: a failed call, an unparseable answer or an unreachable database leaves the deterministic decision. Wired into Instagram, bright sources, headless and Google Alerts; comuna search is paused and left out.

Measured before shipping (`scripts/eval-duplicate-check.ts`, sample built read-only from production into `.scratch/dedup-eval/`), third prompt iteration:

| Set | Result |
|---|---|
| 39 rows removed by hand as duplicates in the last 50 days, the original reachable in the pool | 31 dropped (79%) |
| 158 recent approved rows nobody removed | 10 flagged |

Of the 10 flagged, 4 are duplicates still live today, missed by review: "Te creo paisaje" ×2 (MNBA), "Premoniciones" ×2 (MAC Quinta Normal, "Exposición en MAC Quinta Normal"), "fantasías, fantasmas y fulgores I, II y III" ×2 (Mercado Puerto), "Family Life" next to "Beatriz Leyton" (Macchina). 4 are programme of a show, dropped on purpose by the same rule as `isGuidedVisitTitle`: a mediated visit, a guided tour by the artist, a mediation, a "minute in the museum" capsule. 2 are errors: "AnAtómica — Activación performativa" (the prompt says a performance is its own event) and "Urdiendo Oficios", a show inside a Noche de Museos post. Roughly one show wrongly held back every two weeks against ~1.5 duplicates a day avoided.

The 8 misses are mostly cross-account announcements the model saw but rated "media" (Antenna's weekly summaries, Augusta Lecaros via Mecenas, the Prado in Concepción from two municipal accounts), the shape most likely to be two different shows, so they stay manual. 10 more hand-removed duplicates were out of reach: the original sat in another comuna (Satélite218 in Providencia vs Santiago) or had already ended by its stored dates.

Cost: the 197 measurement calls, at the biggest pools (Santiago, up to 75 events), cost $0.16. A run checks ~5–10 candidates, so well under $1 a month.

The daily digest lists every candidate the check held back ("Descartados como duplicados por el modelo"), with the show it matched (linked), the model's reason and the source post, since this section is the only place a wrong call would show. The same day, the 4 duplicates the measurement found live were removed by hand.

Do any sources repeat themselves enough to drop or special-case? Measured the same day, no. Hand removals over 90 days are spread thin and follow single events, not accounts: concepcioncultural 5 (all the Prado in Concepción), biav_valpo 4 (the bienal), fundacionmecenas 4. The accounts whose reposts the deterministic tiers skip most (culturaprovidencia 55 skipped vs 3 inserted in 60 days, espaciocultural.lamerced 20/2, factor__f 17/2) are each the only source for their own venue, so dropping one would lose its shows, and with Haiku 5.5 their skipped reposts cost cents a month.

## Monthly coverage measurement (2026-12-20)

`apps/curator/src/coverage-measure` answers "of the exhibitions the press
says opened last month, how many did we have?". It is one of the gates for a
second country (at least 80%), and its list of misses is where the next
sources come from. It reads events and changes none.

1. Reads 88 newspapers, radios, magazines and university news sites from
   all regions and Santiago that are not our own sources
   (`press-sources.ts`), through WordPress's public API or, for three of
   them, their RSS search.
2. Haiku 5.5 lists the exhibitions and opening dates each article gives, in
   batches of 3 and reading every article twice. Measured on 156 articles:
   batches of 1, 3 and 8 found the same number, and two identical runs
   differed as much as two sizes did, so a second reading helps and a
   smaller batch doesn't. Undated shows are dropped, not guessed.
3. Code, not the model, compares them with `events` and
   `rejected_candidates`: found, taken down by us (not counted), rejected
   (with its reason, to catch a wrong filter), doubtful (same venue and
   dates, another title: a person decides) or never reached us. Police and
   military venues are left out, as the curation policy does.
4. Lists the venues behind the misses that we don't follow, with their
   Instagram account when the article gives it: the to-do list for new
   sources. Nothing is added by itself.
5. Saves the month in `coverage_measurements` (measuring it again replaces
   it), which `/admin` (Misión) shows month by month, and emails the
   percentage by zone and the lists.

`measure-coverage.yml` runs it on the 8th for the previous month; run it by
hand with a `month` to repeat one. It costs about US$0.30 a month, logged in
`api_usage_log` as `coverage_measure`.

Read it as a trend, and only against its own earlier months. The hand-made
baseline for Nov 1 - Dec 19, 2026 was 20 of 36 (56%), from ~20 outlets. The
wider list finds far more small venues, so it gives a lower and more honest
number for the same period. Coverage isn't comparable between months if the
outlet list changes: re-measure an older month after changing it.

## Shared opening across shows of one post (2026-12-20)

A post that announces several shows with one opening and no closing date used
to lose all but the first: Haiku attached the opening to one show and
`enforceDateCompleteness` rejected the rest (3 of 4 in Puerto Montt's December
cycle). `shareOpeningAcrossSiblings` (`discover.ts`) now gives that opening to
the sibling shows from the same post that start that same day at the same
venue. It never shares a guided visit, and shares nothing when the post has
two different openings.

## Calendars of openings: one event per date (2026-12-29)

Galería Réplica posted its degree cycle as one list of 16 opening dates, each
with its artists and no titles. It was stored as a single event dated on the
first opening, so the week of Dec 30 looked empty. Three changes:

- `isOpeningCalendar` (`discover.ts`) spots a post with three or more dated
  lines that speaks of shows or openings in the plural, and
  `buildBrightSourceBlock` adds an instruction to **that item only**: one event
  per date, titled after the cycle plus its artists when there is no title. The
  same instruction in the system prompt also worked, but moved unrelated
  verdicts (rejections of three borderline posts went from 5 to 15 of 42).
- `isDistinctSibling` (`run.ts`) no longer treats shared title words as the same
  show when two inauguraciones from one post open on different days.
- A curation chunk cut off by `max_tokens` is retried once in two halves instead
  of losing its 10 posts. Sixteen events are about 4k output tokens.

Known limits: an account with a default venue keeps it for every date, even when
the calendar places one of them elsewhere in the same comuna. And when a show's
own post arrives later, with its real title, dedup may treat it as the event
already stored and keep the provisional title.
