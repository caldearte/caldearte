// Event Discovery orchestrator — deliberately simple (docs/region-discovery.md):
// every unit in `regions` gets a fixed cadence pass, no saturation state
// machine, no adaptive cadence. The old search_frequency/
// consecutive_zero_yield_runs columns are ignored entirely (they stay in
// the schema unread — no migration needed to stop using them);
// status='excluded' is still honored as a hard, editorial opt-out (e.g.
// OFAC), distinct from status='not_started' (a comuna simply not yet in
// the weekly batch rotation — see the 346-comuna rollout, below).
//
// Weekly batch rotation (2026-07-17): with all 346 official comunas
// seeded, running every due one every time would exceed GitHub Actions'
// 6-hour job timeout (346 sequential units ≈ 7.9h at ~82s/unit measured).
// getUnitsDueForRun caps each run to `weekly_batch_size` (system_config,
// no redeploy to change), oldest-last_run_at-first — a comuna that's
// never run (last_run_at null) sorts first, so the rotation naturally
// works through every comuna once before any repeats, then cycles
// forever with no special "reset" needed: a comuna that just ran becomes
// the newest, falls out of the "due" pool for RUN_INTERVAL_MS, and
// re-enters it once that elapses, same as always.
import Anthropic from "@anthropic-ai/sdk";
import type { Tables } from "@caldearte/shared-types";
import { getSupabaseClient } from "../lib/supabase-client.js";
import { fetchAllRows } from "../lib/fetch-all.js";
import { recordUsage, getConfigNumber, getCurrentMonthSpend } from "../lib/usage-tracking.js";
import type { Pipeline } from "../lib/pipeline.js";
import { classifyOutOfScope } from "../lib/out-of-scope-classifier.js";
import { estimateCostUsd } from "../lib/pricing.js";
import { knownSourceDomain, isAggregatorSource } from "../lib/known-sources.js";
import { KNOWN_LOW_QUALITY_SOURCE_DOMAINS } from "../lib/known-exclusions.js";
import { matchRegionId, type RegionLike } from "../lib/locations.js";
import {
  normalizeLocation,
  isLikelySameTitle,
  isLikelySameTitleIgnoringPlaceName,
  isLikelySameTitleWithoutRatio,
  isTitleSubsetOfOther,
  hasSignificantWords,
  isGuidedVisitTitle,
  placeNamesLikelySame,
  isWithinAnchorWindow,
  coreTitleKey,
  mainTitleKey,
} from "../lib/event-filters.js";
import { enrichCandidates, enrichBrightSourceItemDetails, isSocialMediaUrl, type FetchLike as PageFetchLike } from "../lib/page-fetch.js";
import { rehostImage, type RehostImageFn } from "../lib/image-rehost.js";
import { isRejectionAxis, type RejectionAxis } from "@caldearte/curation-policy";
import { sendRunSummaryEmail, type RunSummary, type CandidateSummary } from "../lib/notify.js";
import { recordEventSighting } from "../lib/event-sightings.js";
import { recordRunSummary } from "../lib/run-summary-store.js";
import { recordSourceFetches } from "../lib/source-fetch-log.js";
import {
  buildBlock,
  buildSystemPrompt,
  curate,
  curateBrightSourceItems,
  currentMonthLabel,
  EVENT_DISCOVERY_MODEL,
  filterKnownExclusions,
  isCurrentOrUpcoming,
  normalizeTitle,
  searchUnit,
  type DiscoverUsage,
  type EventCandidate,
  type MessagesClient,
  type RawResult,
} from "./discover.js";
import { isObviouslyExpiredByDate, type BrightSourceItem } from "./extractors.js";
import { createShadowClient, type ShadowClient } from "../lib/model-comparison.js";
import { applySafetyNet, SAFETY_NET_CHUNK_SIZE } from "../lib/safety-net.js";
import {
  detectNewBrightSources,
  fetchBrightSources,
  mergeBrightSources,
  type BrightSource,
} from "./sources.js";
import { syncCatalogSafely } from "../lib/catalog.js";
import { readableTitle } from "./caption-sentence-title.js";
import { DUPLICATE_CHECK_MODEL, findLlmDuplicates, loadLiveEvents, type LiveEventsClient, type LlmDuplicate } from "../lib/duplicate-check.js";

type Region = Tables<"regions">;

// ~monthly with tolerance for scheduling jitter (a cron that fires a day
// early shouldn't silently skip the whole month).
const RUN_INTERVAL_MS = 28 * 24 * 60 * 60 * 1000;

// Tavily's pay-as-you-go overage rate, confirmed against tavily.com/pricing
// (see docs/region-discovery.md's cost-governance section) — used only for
// the run-summary email's cost estimate, not for any real billing decision.
const TAVILY_COST_PER_CREDIT = 0.008;

function isDueForRun(region: Region, now: Date): boolean {
  if (!region.last_run_at) return true;
  return now.getTime() - new Date(region.last_run_at).getTime() >= RUN_INTERVAL_MS;
}

// Oldest last_run_at first; never-run (null) sorts before every real
// timestamp, so brand-new comunas get priority into the batch over ones
// merely due for a refresh.
function byOldestLastRunFirst(a: Region, b: Region): number {
  if (!a.last_run_at && !b.last_run_at) return 0;
  if (!a.last_run_at) return -1;
  if (!b.last_run_at) return 1;
  return a.last_run_at.localeCompare(b.last_run_at);
}

export async function getUnitsDueForRun(now: Date = new Date()): Promise<Region[]> {
  const { data, error } = await getSupabaseClient()
    .from("regions")
    .select("*")
    .neq("status", "excluded");

  if (error) {
    throw new Error(`Failed to load units: ${error.message}`);
  }

  const due = (data ?? []).filter((r) => isDueForRun(r, now)).sort(byOldestLastRunFirst);
  const batchSize = await getConfigNumber("weekly_batch_size");
  return due.slice(0, batchSize);
}

// All regions, regardless of status — region_id is a location tag, not a
// "should we search here" flag, so an event can still match an excluded
// or not-yet-due region by name.
export async function loadAllRegions(): Promise<RegionLike[]> {
  const { data, error } = await getSupabaseClient().from("regions").select("id, name");

  if (error) {
    throw new Error(`Failed to load regions: ${error.message}`);
  }

  return data ?? [];
}

async function loadDetectedSources(): Promise<BrightSource[]> {
  const { data, error } = await getSupabaseClient()
    .from("detected_sources")
    .select("url, note, source_type");

  if (error) {
    throw new Error(`Failed to load detected sources: ${error.message}`);
  }

  return (data ?? []).map((row) => ({
    url: row.url,
    note: row.note,
    type: row.source_type as BrightSource["type"],
  }));
}

// Per-source cadence gating (isSourceDue/loadBrightSourceFetchState)
// removed 2026-08-24 — see dueBrightSources' own doc comment further
// down for why. bright_source_fetch_state is still written to (below),
// purely for the admin dashboard's "último fetch" display; nothing reads
// it to decide whether to fetch anymore.

// Records an attempt, not just a success — fetchBrightSources already
// swallows a single source's failure (network error, 404, etc.) and logs
// it rather than throwing, so by the time this runs there's no per-source
// success/failure signal left to key off. Retrying a broken source every
// single run wastes just as much time as retrying a working one; the
// 7-day backoff applies equally, same posture as regions' own due-check
// (which doesn't distinguish a zero-yield run from a failed one either).
export async function recordBrightSourcesFetched(urls: string[], now: Date): Promise<void> {
  const client = getSupabaseClient();
  for (const url of urls) {
    const { error } = await client.from("bright_source_fetch_state").upsert({ url, last_fetched_at: now.toISOString() });
    if (error) {
      console.error(`[event-discovery] failed to record fetch state for ${url}: ${error.message}`);
    }
  }
}

// Cross-run dedup: don't re-insert an event already in the calendar (e.g.
// a mid-July re-run must not duplicate everything found on July 1st).
// Three keys, any one is enough to count as a duplicate:
// - Normalized title — the same event routinely surfaces with slightly
//   different punctuation/quoting across sources and runs, which
//   exact-match comparison misses (a real observed failure).
// - sourceUrl — a real production bug (found 2026-07-16): the SAME bright
//   source content, re-curated in a later run, got a DIFFERENT title from
//   Haiku each time ("Rama torcida" vs "Muestra "Rama torcida" en el
//   Museo de Arte Contemporáneo" — same source_url, same image, same
//   event) — title extraction isn't stable across separate Haiku calls
//   even on identical input, so title-only dedup missed it entirely.
//   sourceUrl doesn't have that instability, so it catches what title
//   dedup can't. Only applied when sourceUrl is non-null — never used to
//   dedup two different candidates that both happen to lack one.
// - location + date fingerprint — a real production bug (found
//   2026-07-18): the same San Felipe exhibition, posted by 3 DIFFERENT
//   accounts (2 Instagram, 1 Facebook), got 3 differently-punctuated
//   titles ("SALa FEM 2026" / "SAlaFEM2026" / "SalaFEM 2026") AND 3
//   different sourceUrls — evading both keys above — while sharing the
//   exact same location, run dates, and opening time. That combination is
//   an extremely unlikely coincidence for genuinely different events, so
//   it's treated as a third dedup signal.
//
//   ONLY checked against events already in the DB from a PAST run
//   (`seen.locationDates`, loaded once via loadExistingKeys and never
//   mutated below) — deliberately NOT re-applied blindly between sibling
//   candidates within the SAME run's own batch. Real production bug
//   (found 2026-07-23): a single arteinformado.com pass had 9 genuinely
//   DIFFERENT concurrent exhibitions ("Ejercicios de enlaces", "Vestiario",
//   "Materia sensible", ...) all opening the same day in the same MAC wing
//   — same location, same exact run dates, completely unrelated titles.
//   Blind same-batch matching kept only the first and silently dropped
//   the other 8 as "duplicates". Within a single batch, only the
//   title-similarity-aware fuzzy check below (isFuzzyDuplicateTitle)
//   applies — safe for both real shapes: a repost with a garbled title
//   still needs the title to be at least somewhat similar to get merged
//   (true for real reposts, false for e.g. "Vestiario" vs "Materia
//   sensible").
//
//   Real production bug, found 2026-08-12 (via a user-requested audit):
//   the SAME thing can happen ACROSS runs, not just within one batch — a
//   venue running a whole "temporada" of concurrent shows that all open
//   and close on the museum's shared season dates. MAC - Parque Forestal
//   had 3 genuinely different real exhibitions ("Nazca/Sudamericana",
//   "Obras extraordinarias", "El ángel de la historia") all sharing the
//   exact same placeName + 11-jul-to-11-oct run. "Nazca/Sudamericana" was
//   inserted first (a prior week's run); the other two, discovered later,
//   collided on the exact fingerprint against it and got silently dropped
//   as "duplicates". `seen.locationDates` is now list-valued (one
//   venue+date combo can legitimately hold several real events) and
//   requires a title match too — but plain isLikelySameTitle isn't safe
//   here: uchile.cl/artes.uchile.cl bakes the venue name straight into
//   every title ("... en el MAC Parque Forestal"), so ALL THREE of these
//   titles share enough words (the venue name itself) to pass isLikelySameTitle
//   even though they're unrelated exhibitions — confirmed by this fix's own
//   first attempt, caught by its regression test. Uses
//   isLikelySameTitleIgnoringPlaceName instead (event-filters.ts), which
//   strips placeName's own words from both titles first. The San Felipe
//   case above still passes fine (its titles don't embed a venue name at
//   all), so this only closes the gap, doesn't reopen it.
// placeName joined the fingerprint (2026-07-28, alongside comuna and
// title): a real cross-source case (chilecultura.gob.cl vs. the venue's
// own site both listing "Balmaceda Arte Joven" / "Estado de Posibilidad")
// showed comuna alone is too coarse — many venues share a comuna — while
// place_name pins it down to the actual venue. Normalized the same way as
// title (accents/quotes/case), since venue names get punctuated
// differently across sources too ("Balmaceda Arte Joven" vs "BAJ RM").
function locationDateKey(
  location: string,
  placeName: string | null,
  c: Pick<EventCandidate, "openingDatetime" | "runStartDate" | "runEndDate">,
): string {
  const dateFingerprint = c.openingDatetime ?? `${c.runStartDate ?? ""}|${c.runEndDate ?? ""}`;
  return `${normalizeLocation(location)}|${normalizeTitle(placeName ?? "")}|${dateFingerprint}`;
}

// Date-only (no time-of-day) companion to locationDateKey, for the fuzzy
// title-similarity fallback below — deliberately coarser than
// locationDateKey's exact-datetime fingerprint, since the whole point is to
// catch cases where two sources report slightly different exact hours for
// what's otherwise the same real opening (inauguración: date only, per the
// user's own read of the odds — two distinct inauguraciones sharing venue,
// title-similarity AND day, differing only by hour, is negligible). For an
// exposición (no openingDatetime), both runStartDate AND runEndDate are
// part of the fingerprint — a real exhibition run is defined by its whole
// span, not just when it opens; using only runStartDate (as this used to)
// would treat two different-length runs starting the same day as one.
//
// Deliberately does NOT include placeName in the BUCKET key (real bug,
// found 2026-07-29 running a manual curation audit): 8 exhibitions at the
// same physical MAC - Quinta Normal venue were inserted TWICE, once from
// arteinformado.com ("MAC - Museo de Arte Contemporáneo") and once from
// uchile.cl ("MAC - Quinta Normal") — same real venue, worded differently
// per source. Requiring an EXACT placeName string match to even land in
// the same bucket meant isLikelySameTitle never got a chance to compare
// "Vestiario" against "Exposición 'Vestiario' en el Museo de Arte
// Contemporáneo" — the exact case this fuzzy fallback exists for.
// placeName isn't dropped from the dedup decision entirely, though — see
// placeNamesLikelySame below, checked alongside title similarity at the
// call site. Broadening this bucket to comuna+date alone, with no
// placeName check anywhere, would reopen the false-merge case placeName
// was added to prevent in the first place — this file's own existing
// test seeds exactly that scenario (two DIFFERENT venues sharing a
// comuna, a near-identical title, same day — must NOT merge) and would
// fail without placeNamesLikelySame's veto. locationDateKey (above) keeps
// placeName in its STRICT exact-match tier unchanged.
// Prefers the run-date RANGE over openingDatetime when both are present —
// the opposite priority from locationDateKey's strict fingerprint above.
// Real bug, found 2026-07-29 building the MAC - Quinta Normal fix itself:
// the two real duplicate rows had IDENTICAL run_start_date/run_end_date
// ("2026-04-25"/"2026-08-23"), but only the arteinformado.com one also had
// a confirmed openingDatetime — with openingDatetime prioritized first
// (the original logic here), the two rows' dateOnly fingerprints came out
// as "2026-04-24" (opening day) vs "2026-04-25|2026-08-23" (run range):
// different buckets, so placeNamesLikelySame's fix above still couldn't
// have caught them without this too. The run-date range is the more
// stable, more-often-present signal for "the same exhibition" (an
// opening is one specific moment WITHIN a run, a narrower concept) — only
// fall back to openingDatetime when a candidate genuinely has no run
// range at all (a bare inauguración with no separately-stated exhibition
// span, allowed by enforceDateCompleteness).
function locationDateOnlyKey(
  location: string,
  c: Pick<EventCandidate, "openingDatetime" | "runStartDate" | "runEndDate">,
): string {
  const dateOnly =
    c.runStartDate && c.runEndDate
      ? `${c.runStartDate}|${c.runEndDate}`
      : (c.openingDatetime?.slice(0, 10) ?? `${c.runStartDate ?? ""}|${c.runEndDate ?? ""}`);
  return `${normalizeLocation(location)}|${dateOnly}`;
}

// The single day two rows about the same real event agree on, whatever
// date fields each source happened to fill: the opening's day when there
// is one, the run's first day otherwise. See sameVenueMatch's own comment
// for the duplicates this exists to catch.
function anchorDay(e: Pick<EventCandidate, "openingDatetime" | "runStartDate">): string | null {
  return e.openingDatetime?.slice(0, 10) ?? e.runStartDate ?? null;
}

function sameAnchorDay(
  a: Pick<EventCandidate, "openingDatetime" | "runStartDate">,
  b: Pick<EventCandidate, "openingDatetime" | "runStartDate">,
): boolean {
  const dayA = anchorDay(a);
  const dayB = anchorDay(b);
  return dayA !== null && dayA === dayB;
}

// Carries enough of an already-stored event's own data for
// shouldReplaceExisting (below) to judge it against a new duplicate
// candidate, and for insertCandidates to target the exact row with an
// UPDATE when the new one wins.
export interface ExistingEventInfo {
  id: string;
  title: string;
  placeName: string | null;
  sourceUrl: string | null;
  openingDatetime: string | null;
  openingTimeConfirmed: boolean;
  // Added 2026-08-14 for titlesByPlaceName's own venue+end-date dedup tier
  // — see that map's doc comment for why runStartDate alone isn't a
  // reliable match key here.
  runStartDate: string | null;
  runEndDate: string | null;
  // Added 2026-10-01 (buildSeenKeys' own extraction from loadExistingKeys):
  // the row's freeform_location (NOT NULL in the DB schema), needed to
  // build locationDates/titlesByLocationDateOnly's bucket keys from
  // ExistingEventInfo alone instead of the raw DB row. Not used by any
  // tier's actual MATCH decision (title/placeName/date comparisons drive
  // that) — only to narrow the bucket a candidate's own location is
  // compared within.
  location: string;
  // Sent through the "agrega tu expo" form (source='submitted'). Set only by
  // loadExistingKeys; rows built mid-run are scraped by definition.
  submitted?: boolean;
}

export interface SeenKeys {
  titles: Map<string, ExistingEventInfo>;
  sourceUrls: Map<string, ExistingEventInfo>;
  // List-valued (2026-08-12, real production bug): a venue running a whole
  // "temporada" of concurrent exhibitions can have several genuinely
  // DIFFERENT shows sharing the exact same placeName + run dates (found via
  // MAC - Parque Forestal, 3 real 11-jul-to-11-oct exhibitions —
  // "Nazca/Sudamericana", "Obras extraordinarias", "El ángel de la
  // historia"). Treating the fingerprint alone as proof of "same event"
  // (the original single-value map) silently dropped the other 2 as
  // duplicates of the first one inserted. See the title-similarity check
  // at the call site below — same fix shape as titlesByLocationDateOnly's
  // own fuzzy tier, applied to this stricter exact-fingerprint tier too.
  locationDates: Map<string, ExistingEventInfo[]>;
  // Real bug (found 2026-07-20, via a user-requested audit): none of the
  // three exact-match signals above catch two DIFFERENT sources reporting
  // the SAME real event with different exact hours ("19:00" vs "19:30")
  // and different exact title wording — the location+datetime fingerprint
  // misses on the time difference, and title/sourceUrl obviously differ
  // too. Bucketed by the coarser date-only key (comuna + date, no
  // placeName — see locationDateOnlyKey's own doc comment); within a
  // bucket, a new candidate is a duplicate if BOTH its title (see
  // isLikelySameTitle) AND its placeName (see placeNamesLikelySame,
  // 2026-07-29, deliberately more lenient) are a close match to the SAME
  // existing entry already in that bucket — deliberately conservative on
  // the title side (both a Jaccard threshold AND a minimum shared-word
  // count) since a false merge here silently drops a real, distinct
  // event, which is worse than an occasional missed duplicate.
  titlesByLocationDateOnly: Map<string, ExistingEventInfo[]>;
  // Real bug found 2026-08-14 (hifas.galeria, "Cartografía del Fuego"):
  // two Instagram posts about the same real exhibition, both missing an
  // explicit opening date in their OWN text — fillRunStartFromPublishedDate
  // (discover.ts) backfills runStartDate from each POST'S OWN publish
  // date, which genuinely differs post to post, so locationDateOnlyKey
  // (which keys on the full runStartDate+runEndDate pair) puts them in
  // DIFFERENT buckets even though they're the same real event with the
  // same real runEndDate. Bucketed by exact placeName alone (normalized),
  // independent of any date — the dedup check at the call site below
  // additionally requires a matching runEndDate (the one date signal
  // that's actually grounded in the source text here, not backfilled)
  // plus isLikelySameTitleWithoutRatio, so this stays narrow: it only
  // fires for the exact-venue-exact-enddate case, never a blanket
  // same-venue merge.
  titlesByPlaceName: Map<string, ExistingEventInfo[]>;
  // Bucketed by coreTitleKey / mainTitleKey (lib/event-filters.ts), with no
  // location or venue in the key at all — see coreTitleMatch in
  // findExistingMatch for the venue and date checks that make that safe.
  // mainTitles only holds rows whose title HAS a subtitle.
  coreTitles: Map<string, ExistingEventInfo[]>;
  mainTitles: Map<string, ExistingEventInfo[]>;
}

function pushToBucket(map: Map<string, ExistingEventInfo[]>, key: string, info: ExistingEventInfo): void {
  const bucket = map.get(key);
  if (bucket) bucket.push(info);
  else map.set(key, [info]);
}

// Shared by buildSeenKeys and insertCandidates' two in-batch updates, so a
// sibling candidate later in the same run is compared against this one too.
function indexCoreTitle(seen: Pick<SeenKeys, "coreTitles" | "mainTitles">, info: ExistingEventInfo): void {
  const core = coreTitleKey(info.title);
  if (core) pushToBucket(seen.coreTitles, core, info);
  const main = mainTitleKey(info.title);
  if (main) pushToBucket(seen.mainTitles, main, info);
}

export async function loadExistingKeys(): Promise<SeenKeys> {
  // "submitted" joined 2026-08-31 alongside the "agrega tu expo" form
  // (apps/web/src/app/api/submit-event): a gallery can now submit its own
  // exhibition directly, and Event Discovery may ALSO scrape the same
  // gallery's own Instagram/website later — without this, that scraped
  // repost would sail right past every dedup signal below (all of them
  // key off rows loaded here) and land as a real duplicate on the live
  // calendar. Every source='submitted' row is already curation_status
  // 'approved' (a rejected submission is never persisted — see the API
  // route), same invariant 'discovered' rows already rely on here, so no
  // extra status filter is needed.
  const client = getSupabaseClient();
  let rows: Array<{
    id: string;
    title: string;
    source_url: string | null;
    freeform_location: string;
    place_name: string | null;
    opening_datetime: string | null;
    opening_time_confirmed: boolean;
    run_start_date: string | null;
    run_end_date: string | null;
    source: string;
  }>;
  try {
    // Paged: this table passes PostgREST's 1000-row cap around 2026-11, and a
    // truncated load silently disables every dedup tier for the missing rows.
    rows = await fetchAllRows((from, to) =>
      client
        .from("events")
        .select("id, title, source_url, freeform_location, place_name, opening_datetime, opening_time_confirmed, run_start_date, run_end_date, source")
        .in("source", ["discovered", "submitted"])
        .order("id")
        .range(from, to),
    );
  } catch (error) {
    throw new Error(`Failed to load existing discovered events: ${error instanceof Error ? error.message : String(error)}`);
  }

  const toInfo = (row: (typeof rows)[number]): ExistingEventInfo => ({
    id: row.id,
    title: row.title,
    placeName: row.place_name,
    sourceUrl: row.source_url,
    openingDatetime: row.opening_datetime,
    openingTimeConfirmed: row.opening_time_confirmed,
    runStartDate: row.run_start_date,
    runEndDate: row.run_end_date,
    location: row.freeform_location,
    submitted: row.source === "submitted",
  });

  return buildSeenKeys(rows.map(toInfo));
}

// Pure map-building step, factored out of loadExistingKeys so it's
// testable without a database — same inputs/outputs, just given
// already-fetched rows instead of fetching them itself. Also what
// findPreCurationDuplicate's own tests build a SeenKeys against.
export function buildSeenKeys(rows: ExistingEventInfo[]): SeenKeys {
  const titlesByPlaceName = new Map<string, ExistingEventInfo[]>();
  for (const row of rows) {
    if (!row.placeName) continue;
    const key = normalizeTitle(row.placeName);
    const existing = titlesByPlaceName.get(key);
    if (existing) existing.push(row);
    else titlesByPlaceName.set(key, [row]);
  }

  const titlesByLocationDateOnly = new Map<string, ExistingEventInfo[]>();
  for (const row of rows) {
    const key = locationDateOnlyKey(row.location, row);
    const existing = titlesByLocationDateOnly.get(key);
    if (existing) existing.push(row);
    else titlesByLocationDateOnly.set(key, [row]);
  }

  const locationDates = new Map<string, ExistingEventInfo[]>();
  for (const row of rows) {
    const key = locationDateKey(row.location, row.placeName, row);
    const existing = locationDates.get(key);
    if (existing) existing.push(row);
    else locationDates.set(key, [row]);
  }

  const coreTitleMaps = { coreTitles: new Map<string, ExistingEventInfo[]>(), mainTitles: new Map<string, ExistingEventInfo[]>() };
  for (const row of rows) indexCoreTitle(coreTitleMaps, row);

  return {
    titles: new Map(rows.map((row) => [normalizeTitle(row.title), row])),
    sourceUrls: new Map(rows.flatMap((row) => (row.sourceUrl ? [[row.sourceUrl, row] as const] : []))),
    locationDates,
    titlesByLocationDateOnly,
    titlesByPlaceName,
    ...coreTitleMaps,
  };
}

// Pre-curation cross-source duplicate check, 2026-10-01: a national/
// multi-venue aggregator (chilecultura.gob.cl, today's real case — see
// its own known-sources.ts note) re-reports an exhibition we already have
// from that institution's OWN primary source (mnba.gob.cl,
// centronacionaldearte.cultura.gob.cl, mavi.uc.cl...) under a different
// URL every single run for as long as the show stays open — measured
// 2026-09-30: 12 of that day's 46 cross-source "duplicate_skipped"
// candidates, each one a real Haiku call spent only to be thrown away at
// insertCandidates afterward. Runs the exact same matching tiers
// insertCandidates already uses post-curation (titleMatch/
// locationDateMatch/fuzzyMatch/sameVenueMatch — see that function's own
// comments for why each tier exists) against the raw BrightSourceItem,
// just earlier — never a new comparison, only the proven one moved up.
//
// Deliberately narrow: only runs when the item already carries TRUSTED
// structured location+placeName (BrightSourceItem.location/.placeName —
// never .locationHint, which is explicitly a hint for Haiku to confirm,
// not a fact — see that field's own doc comment) and a full start+end
// date pair. Anything short of that (the common case for an
// HTML-scraped aggregator with no fixedLocation, e.g. the since-removed
// artes.uchile.cl) falls straight through to Haiku exactly as before —
// a missed pre-filter opportunity costs one Haiku call; a false merge
// here would silently drop a real, distinct event, which is the one
// mistake this whole dedup system has always refused to risk.
//
// Doesn't replicate shouldReplaceExisting (below) on purpose: a pre-Haiku
// match only ever SKIPS the candidate, never updates the stored row with
// possibly-better data the way insertCandidates' post-curation path can.
// That's an accepted, narrow tradeoff — an occasional missed refresh of
// an already-correct event, never a lost one — not worth needing Haiku's
// normalized output just to decide whether to overwrite.
export function findPreCurationDuplicate(item: BrightSourceItem, seen: SeenKeys): ExistingEventInfo | undefined {
  if (!item.location || !item.placeName || !item.structuredStartDate || !item.structuredEndDate) return undefined;

  const pseudo = { openingDatetime: null, runStartDate: item.structuredStartDate, runEndDate: item.structuredEndDate };
  const locDateKey = locationDateKey(item.location, item.placeName, pseudo);
  const locDateOnlyKey = locationDateOnlyKey(item.location, pseudo);

  const titleMatch = seen.titles.get(normalizeTitle(item.title));
  const locationDateMatch = (seen.locationDates.get(locDateKey) ?? []).find((existing) =>
    isLikelySameTitleIgnoringPlaceName(existing.title, item.title, item.placeName),
  );
  const fuzzyMatch = (seen.titlesByLocationDateOnly.get(locDateOnlyKey) ?? []).find(
    (existing) =>
      isLikelySameTitleIgnoringPlaceName(existing.title, item.title, item.placeName) &&
      placeNamesLikelySame(existing.placeName, item.placeName),
  );
  const sameVenueMatch = (seen.titlesByPlaceName.get(normalizeTitle(item.placeName)) ?? []).find(
    (existing) =>
      ((existing.runEndDate && pseudo.runEndDate && existing.runEndDate === pseudo.runEndDate) ||
        locationDateOnlyKey(item.location as string, existing) === locDateOnlyKey ||
        sameAnchorDay(existing, pseudo)) &&
      (isLikelySameTitleWithoutRatio(existing.title, item.title, item.placeName) ||
        isTitleSubsetOfOther(existing.title, item.title, item.placeName)),
  );

  return titleMatch ?? locationDateMatch ?? fuzzyMatch ?? sameVenueMatch;
}

// Real rule, set by the project owner (2026-07-28): a duplicate isn't
// always a wash — the "better" version should win and REPLACE the stored
// row instead of being silently dropped. Two tiers, in order:
// 1. Whichever side has a CONFIRMED opening date+time wins outright — a
//    candidate with only a bare date (or nothing) never beats one that
//    has the real hour, regardless of source.
// 2. If both sides tie on that (both confirmed, or neither), the venue's
//    own site wins over an aggregator merely re-listing it (see
//    isAggregatorSource) — real case: chilecultura.gob.cl carried a stale
//    run_end_date for an MSSA exhibition that MSSA's own detail page had
//    already corrected. A true tie (same tier on both signals) keeps
//    whatever's already stored, per explicit instruction.
// Above both: a row the gallery sent through the form is never replaced by
// a scraped version of it (Daniel, 2026-11-20) — the form is the venue's
// own word, and since that date the form replaces scraped rows, not the
// other way round. Already true by the two tiers (a form row always has a
// confirmed opening and no source url), stated so a change to them can't
// undo it.
export function shouldReplaceExisting(candidate: EventCandidate, existing: ExistingEventInfo): boolean {
  if (existing.submitted) return false;
  const candidateHasOpening = candidate.openingDatetime !== null && candidate.openingTimeConfirmed;
  const existingHasOpening = existing.openingDatetime !== null && existing.openingTimeConfirmed;
  if (candidateHasOpening !== existingHasOpening) return candidateHasOpening;

  const candidateIsAggregator = candidate.sourceUrl !== null && isAggregatorSource(candidate.sourceUrl);
  const existingIsAggregator = existing.sourceUrl !== null && isAggregatorSource(existing.sourceUrl);
  if (candidateIsAggregator !== existingIsAggregator) return !candidateIsAggregator;

  return false;
}

// --- Cross-source axis safety net (2026-09-07) ------------------------
// Replaces the cross-source ESCALATION flow (2026-07-30 to 2026-09-07),
// which emailed Daniel an Accept/Reject choice on every cross-source
// disagreement and held the new candidate until he clicked.
//
// Why it was removed: in 5 weeks it fired 15 times and NOT ONE was ever
// resolved — the de-facto behaviour was always "keep the existing
// decision", and reviewing the 15 showed that was right almost every
// time, because 14 of them weren't editorial disagreements at all. They
// were the same event described with different metadata completeness in
// two sources, where a CODE filter (date completeness, grounding,
// location whitelist) had forced one side to `rejected` while Haiku
// itself judged both in scope. The last one ("Albergue Transitorio",
// 2026-09-06) is the clearest: both sides' reasoning says the content is
// in scope and clears all five axes.
//
// What genuinely needed protecting is the 1 remaining case ("Existen
// otros mundos, pero están en este", 2026-08-17, the audit that prompted
// the original feature): a more detailed source revealed religious
// imagery the vaguer one never surfaced. There the default was right —
// but only by luck of crawl order. Had the sources arrived the other way
// round, "keep the existing" would have left an axis-disqualified event
// on the calendar.
//
// So the human step is gone and the ordering luck with it: if EITHER
// side rejected on one of the five axes, the event stays out, whichever
// arrived first. That's docs/curation-policy.md's own default-exclude
// rule applied across sources. Everything else — the other 14 — now just
// flows through the ordinary dedup path with no email and no holding.
//
// Fails OPEN by construction: it acts only on an explicit, recognised
// `rejectionAxis` (see REJECTION_AXIS_POLICY). A null, unrecognised or
// missing axis means no action, i.e. exactly the plain "keep the
// existing decision" default.

// Best-effort single anchor date for a candidate/existing row — same
// priority order locationDateOnlyKey already uses (a run's own start
// date is the more stable signal than a single opening moment).
function anchorDateOf(c: { openingDatetime: string | null; runStartDate: string | null; runEndDate: string | null }): string | null {
  return c.runStartDate ?? c.openingDatetime?.slice(0, 10) ?? c.runEndDate ?? null;
}

interface ConflictMatch {
  kind: "approved_event" | "rejected_candidate";
  id: string;
  title: string;
  sourceUrl: string;
  reasoning: string;
  // Only ever set on a `rejected_candidate` match, and only for rows
  // stored since the 2026-09-07 migration — older rows read as null and
  // simply don't trigger the net (they age out via the existing 90-day
  // prune).
  rejectionAxis: RejectionAxis | null;
}

// Looks for an already-APPROVED event describing what's likely the same
// real thing as a candidate that's about to be REJECTED, from a
// different source_url, within isWithinAnchorWindow's ±30-day default.
// Scoped to the candidate's own region_id — cheap and precise, same value
// insertCandidates already computes for its own insert/update payload.
// Known simplification: this re-queries the full region every call
// rather than caching per-region results across a batch — fine at this
// project's scale (a run's candidates rarely exceed a few dozen), worth
// revisiting only if it's ever measured to matter.
async function findConflictingApprovedEvent(
  client: ReturnType<typeof getSupabaseClient>,
  candidate: Pick<EventCandidate, "title" | "placeName" | "sourceUrl" | "openingDatetime" | "runStartDate" | "runEndDate">,
  regionId: string | null,
  anchorDate: string | null,
): Promise<ConflictMatch | null> {
  if (!regionId || !anchorDate) return null;

  let data;
  try {
    data = await fetchAllRows((from, to) =>
      client
        .from("events")
        .select("id, title, place_name, source_url, curation_reasoning, opening_datetime, run_start_date, run_end_date")
        .eq("curation_status", "approved")
        .eq("region_id", regionId)
        .order("id")
        .range(from, to),
    );
  } catch (error) {
    console.error(`[event-discovery] conflict check (approved events) failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }

  for (const row of data) {
    if (!row.source_url || row.source_url === candidate.sourceUrl) continue;
    const rowAnchor = anchorDateOf({ openingDatetime: row.opening_datetime, runStartDate: row.run_start_date, runEndDate: row.run_end_date });
    if (!rowAnchor || !isWithinAnchorWindow(anchorDate, rowAnchor)) continue;
    if (!isLikelySameTitle(row.title, candidate.title)) continue;
    if (!placeNamesLikelySame(row.place_name, candidate.placeName)) continue;
    return { kind: "approved_event", id: row.id, title: row.title, sourceUrl: row.source_url, reasoning: row.curation_reasoning ?? "", rejectionAxis: null };
  }
  return null;
}

// Same idea, the other direction: looks for an already-REJECTED candidate
// that likely describes the same real thing as a candidate that's about
// to be APPROVED. rejected_candidates only carries region_id/anchor_date
// since the migration that added this feature — older rows simply won't
// match, which is fine, they age out via the existing 90-day prune
// anyway. No placeName check here (rejected_candidates never stored it,
// deliberately minimal — see that table's own migration comment) — title
// + region + date window is still a 3-signal check.
async function findConflictingRejectedCandidate(
  client: ReturnType<typeof getSupabaseClient>,
  candidate: Pick<EventCandidate, "title" | "sourceUrl">,
  regionId: string | null,
  anchorDate: string | null,
): Promise<ConflictMatch | null> {
  if (!regionId || !anchorDate) return null;

  let data;
  try {
    data = await fetchAllRows((from, to) =>
      client
        .from("rejected_candidates")
        .select("id, title, source_url, reason, anchor_date, rejection_axis")
        .eq("region_id", regionId)
        .not("anchor_date", "is", null)
        .order("id")
        .range(from, to),
    );
  } catch (error) {
    console.error(`[event-discovery] conflict check (rejected candidates) failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }

  for (const row of data) {
    if (row.source_url === candidate.sourceUrl) continue;
    if (!row.anchor_date || !isWithinAnchorWindow(anchorDate, row.anchor_date)) continue;
    if (!isLikelySameTitle(row.title, candidate.title)) continue;
    return {
      kind: "rejected_candidate",
      id: row.id,
      title: row.title,
      sourceUrl: row.source_url,
      reasoning: row.reason,
      rejectionAxis: isRejectionAxis(row.rejection_axis) ? row.rejection_axis : null,
    };
  }
  return null;
}

// Soft-removes an already-approved event that a later, more detailed
// source has now rejected on one of the five axes. Reuses the same
// removed_at/removed_reason columns the admin "Quitar" button writes, so
// it's visible and reversible in the admin UI rather than a destructive
// delete. Never throws — ancillary to the run, same posture as this
// file's other side effects.
async function softRemoveOnAxisConflict(
  client: ReturnType<typeof getSupabaseClient>,
  existing: ConflictMatch,
  candidate: EventCandidate,
  axis: RejectionAxis,
  now: Date,
): Promise<void> {
  console.log(
    `[event-discovery] axis conflict: "${candidate.title}" rejected on axis "${axis}" by ${candidate.sourceUrl} — soft-removing already-approved "${existing.title}" (${existing.sourceUrl})`,
  );

  const { error } = await client
    .from("events")
    .update({
      removed_at: now.toISOString(),
      removed_reason: `Retirado automáticamente: otra fuente (${candidate.sourceUrl}) describe el mismo evento y lo rechaza por el eje "${axis}". Razón de esa fuente: ${candidate.curationReasoning}`,
    })
    .eq("id", existing.id)
    .is("removed_at", null);

  if (error) {
    console.error(`[event-discovery] failed to soft-remove "${existing.title}" on axis conflict: ${error.message}`);
  }
}

export interface ExistingMatches {
  titleMatch: ExistingEventInfo | undefined;
  sourceUrlMatch: ExistingEventInfo | undefined;
  locationDateMatch: ExistingEventInfo | undefined;
  fuzzyMatch: ExistingEventInfo | undefined;
  sameVenueMatch: ExistingEventInfo | undefined;
  coreTitleMatch: ExistingEventInfo | undefined;
  existingMatch: ExistingEventInfo | undefined;
}

// Both rows name a venue and the names share a significant word — the
// same lenient check the fuzzy tier uses, minus its "no place name means
// no veto" leniency: coreTitleMatch's buckets carry no location at all, so
// the venue has to actually be there to weigh in.
function venuesLikelySame(a: { placeName: string | null }, b: { placeName: string | null }): boolean {
  return a.placeName !== null && b.placeName !== null && placeNamesLikelySame(a.placeName, b.placeName);
}

type RunDates = Pick<EventCandidate, "openingDatetime" | "runStartDate" | "runEndDate">;

function sameRunRange(a: RunDates, b: RunDates): boolean {
  return a.runStartDate !== null && a.runEndDate !== null && a.runStartDate === b.runStartDate && a.runEndDate === b.runEndDate;
}

// Tier added 2026-10-14 after 8 MAC exhibitions were found doubled on the
// live site (uchile.cl's 'Muestra "Materia sensible" en el Museo de Arte
// Contemporáneo', place "MAC - Quinta Normal", comuna "Quinta Normal" vs
// arteinformado.com's 'Materia sensible', place "MAC - Museo de Arte
// Contemporáneo", comuna "Santiago"; identical runs). The titles already
// agreed, but every tier that compares titles is reached through a bucket
// keyed by comuna or by exact venue string, and the two sources wrote both
// differently. This tier is keyed by the title itself instead:
//
// 1. Equal core title (coreTitleKey: the quoted name pulled out of an
//    agenda sentence, then compared word for word, nothing dropped) +
//    venues sharing a word + the same run range or the same anchor day.
//    NOT merely overlapping runs: "Colección MAC: Modulaciones de la
//    imagen fotográfica" is one exhibition split across both MAC sedes
//    with different runs (Parque Forestal 07-11 → 10-11, Quinta Normal
//    07-18 → 09-27, per mac.uchile.cl's own two pages) — two places to
//    send someone, and overlap would have folded one into the other.
//    Exact normalized-title equality is already a match on its own in
//    titleMatch, with no venue or date check at all, so this is strictly
//    narrower than a tier the system has trusted since the start; it only
//    adds the unwrapping.
// 2. A bare main title against the same title with a subtitle ('Colección
//    MAC' vs 'Colección MAC. Modulaciones de la imagen fotográfica') +
//    venues sharing a word + the IDENTICAL run range, and only when the
//    bare side points at exactly ONE subtitled show — a venue running
//    "Colección MAC: X" and "Colección MAC: Y" in the same season is the
//    MAC - Parque Forestal temporada shape, and then nothing merges.
//
// What it deliberately does not do: compare word bags (the shared "en el
// MAC Parque Forestal" tail is what made the temporada regression), or
// look at sede words ("Quinta Normal"/"Parque Forestal") to veto — the
// sources put the sede in the venue, the comuna or nowhere, and a veto on
// that would have blocked exactly the pairs this tier exists for.
function findCoreTitleMatch(c: EventCandidate, seen: SeenKeys): ExistingEventInfo | undefined {
  const core = coreTitleKey(c.title);
  if (!core) return undefined;
  const equal = (seen.coreTitles.get(core) ?? []).find(
    (existing) => venuesLikelySame(existing, c) && (sameRunRange(existing, c) || sameAnchorDay(existing, c)),
  );
  if (equal) return equal;

  const main = mainTitleKey(c.title);
  const sameSeason = (existing: ExistingEventInfo) => venuesLikelySame(existing, c) && sameRunRange(existing, c);
  if (main === null) {
    // Candidate is the bare title: the one stored show it abbreviates.
    const subtitled = (seen.mainTitles.get(core) ?? []).filter(sameSeason);
    return subtitled.length === 1 ? subtitled[0] : undefined;
  }
  // Candidate carries the subtitle: a stored bare title it expands, unless
  // a different subtitled show under the same main title is already stored
  // for that venue and season.
  const bare = (seen.coreTitles.get(main) ?? []).filter((existing) => mainTitleKey(existing.title) === null && sameSeason(existing));
  const siblings = (seen.mainTitles.get(main) ?? []).filter((existing) => coreTitleKey(existing.title) !== core && sameSeason(existing));
  return bare.length === 1 && siblings.length === 0 ? bare[0] : undefined;
}

// Which already-stored event (if any) a candidate duplicates, tier by tier.
// Two candidates sharing a sourceUrl are normally the same event reported
// twice — but some sources publish a whole listing under ONE url (the block
// path of a cartelera page, a multi-event post), so the first event inserted
// from it used to make every later, genuinely different event from the same
// url a "duplicate". Found 2026-10-14: "Arrecia el temporal" (Museo Gabriela
// Mistral de Vicuña, 22-sep → 17-oct) was dropped on every run as a duplicate
// of "Yin Yin" (7-jul → 12-sep) because both carry the cartelera's url. Two
// full run ranges that do not overlap are two different shows, so that match
// doesn't count. Anything less certain (a missing date on either side, ranges
// that overlap) keeps the old behavior: the same event re-reported with
// reworded dates must still be skipped.
//
// Same-range siblings are the other half (2026-11-05): a post or page naming
// several shows yields one candidate per show, all with the same url and
// often the same season dates or none, and the first one in dropped the rest.
// Replayed over 79 days of runs, that was the whole loss: 39 candidates
// dropped by this tier alone, every one next to a sibling from its own batch,
// none against a row from an earlier run. So only `insertedFromBatch` is
// compared by title; a row from an earlier run keeps the old behavior, and so
// does anything isDistinctSibling can't vouch for.
function sameSourceUrlUnlessDistinctShow(
  existing: ExistingEventInfo | undefined,
  c: EventCandidate,
  insertedFromBatch: ReadonlyMap<string, ExistingEventInfo[]> | undefined,
): ExistingEventInfo | undefined {
  if (!existing) return undefined;
  if (existing.runStartDate && existing.runEndDate && c.runStartDate && c.runEndDate) {
    if (existing.runEndDate < c.runStartDate || c.runEndDate < existing.runStartDate) return undefined;
  }
  const siblings = c.sourceUrl !== null ? insertedFromBatch?.get(c.sourceUrl) : undefined;
  if (!siblings?.some((sibling) => sibling.id === existing.id)) return existing;
  return siblings.find((sibling) => !isDistinctSibling(sibling, c));
}

// Both comparators are the ones sameVenueMatch uses, so "Ballroom - Visita
// guiada" next to "Ballroom" stays one event. The title also has to name
// something on its own: a guided visit or mediation is the show's programme
// even when it shares no word with it ("Visita Guiada" ×4 next to one show at
// Casa Mecenas, "Mediación junto a artistas expositores" next to "Exposición
// SAFA"). Not extended to talleres or conversatorios: 79 days have no such
// sibling, and "Exposición de cierre del taller de Fotografía Digital" is a
// real show carrying that word.
//
// Shared title words don't count when the two open on different days
// (2026-12-29): a calendar of openings ("Ciclo de egreso UACh", 16 dates in one
// post) names every show after the cycle plus its artists, so all of them share
// the cycle's words. Only between inauguraciones, and each title still needs
// words the other lacks: "X" and "X - Inauguración" stay one event.
function isDistinctSibling(sibling: ExistingEventInfo, c: EventCandidate): boolean {
  return (
    hasSignificantWords(c.title, c.placeName) &&
    !isGuidedVisitTitle(c.title) &&
    (opensOnAnotherDay(sibling, c) || !isLikelySameTitleWithoutRatio(sibling.title, c.title, c.placeName)) &&
    !isTitleSubsetOfOther(sibling.title, c.title, c.placeName)
  );
}

function opensOnAnotherDay(sibling: ExistingEventInfo, c: EventCandidate): boolean {
  if (c.eventType !== "inauguracion" || !c.openingDatetime || !sibling.openingDatetime) return false;
  return !sameAnchorDay(sibling, c);
}

// Extracted VERBATIM from insertCandidates (2026-10-02) so the safety net
// can ask "would this candidate end up as a brand-new event?" with the
// exact same matching insertCandidates then applies — one source of truth,
// not a second copy that could drift. Read-only: it never writes to `seen`.
// `insertedFromBatch` (url → rows stored by the current insertCandidates call)
// is only passed there; see sameSourceUrlUnlessDistinctShow.
export function findExistingMatch(
  c: EventCandidate,
  seen: SeenKeys,
  insertedFromBatch?: ReadonlyMap<string, ExistingEventInfo[]>,
): ExistingMatches {
  const titleKey = normalizeTitle(c.title);
  const locDateKey = locationDateKey(c.location, c.placeName, c);
  const locDateOnlyKey = locationDateOnlyKey(c.location, c);
  const titleMatch = seen.titles.get(titleKey);
  const sourceUrlMatch = c.sourceUrl !== null ? sameSourceUrlUnlessDistinctShow(seen.sourceUrls.get(c.sourceUrl), c, insertedFromBatch) : undefined;
  const locationDateMatch = (seen.locationDates.get(locDateKey) ?? []).find((existing) =>
    isLikelySameTitleIgnoringPlaceName(existing.title, c.title, c.placeName),
  );
  // isLikelySameTitleIgnoringPlaceName here too (2026-08-12, same MAC -
  // Parque Forestal bug as locationDateMatch above) — this bucket's own
  // placeNamesLikelySame check confirms the venues are alike separately,
  // but without stripping placeName's words from the title comparison
  // first, a source that bakes its venue name into every title (uchile.cl/
  // artes.uchile.cl) still passes on the venue name alone.
  const fuzzyMatch = (seen.titlesByLocationDateOnly.get(locDateOnlyKey) ?? []).find(
    (existing) =>
      isLikelySameTitleIgnoringPlaceName(existing.title, c.title, c.placeName) &&
      placeNamesLikelySame(existing.placeName, c.placeName),
  );
  // Real gap found 2026-08-14 (factor__f, "BOTÁNICA"): two independently-
  // worded Instagram captions about the same real opening, sharing only
  // 3 of ~9 significant words each — not enough for isLikelySameTitle's
  // 0.6 jaccard/overlap bar, so fuzzyMatch above missed it even though
  // locDateOnlyKey already matched. When the venue name is an EXACT
  // match (not just placeNamesLikelySame's looser "some shared word"),
  // that's already strong independent evidence — only a single
  // genuinely shared significant word is required here, see
  // isLikelySameTitleWithoutRatio's own doc comment.
  //
  // Bucketed by placeName ALONE (titlesByPlaceName), not locDateOnlyKey
  // — a second real gap found the same day (hifas.galeria, "Cartografía
  // del Fuego"): when neither post states an explicit opening date,
  // fillRunStartFromPublishedDate (discover.ts) backfills runStartDate
  // from each POST'S OWN publish date, which genuinely differs post to
  // post — putting the two candidates in DIFFERENT locDateOnlyKey
  // buckets despite being the same real event with the same real
  // runEndDate. Matching on runEndDate alone (when both sides have one)
  // sidesteps that: it's the one date signal actually grounded in the
  // source text here, not backfilled.
  // KNOWN, UNFIXED gap found 2026-08-14 (mssachile, "América despierta"):
  // an institution that posts several content-marketing "highlight" posts
  // about individual rooms/artworks within ONE running exhibition — each
  // captioned with genuinely disjoint vocabulary ("¿Conoces las obras...",
  // "Te invitamos a conocer la sala...", "Últimos días para..." — sharing
  // 0-1 significant words pairwise, since "exposición" itself is a
  // GENERIC_TITLE_WORDS stopword) — produces 4 separate DB rows for the
  // same real exhibition despite an identical placeName + exact
  // runEndDate. Deliberately NOT fixed by dropping the title check for an
  // exact runEndDate match: that would directly reopen the MAC - Parque
  // Forestal regression this file already guards against (below,
  // "Nazca/Sudamericana" vs "Obras extraordinarias" — two genuinely
  // DIFFERENT exhibitions sharing a venue's season-wide dates, same
  // shape: same placeName, same run dates, ~0 shared title words). The
  // two real cases are structurally indistinguishable by word-overlap
  // alone; telling them apart needs actually understanding the caption's
  // content, not just its vocabulary — out of scope for a deterministic
  // string comparator. Accepted as a bounded cost (a duplicate real
  // listing is noise, not fabrication) rather than risking the
  // regression; a moderator can merge duplicates via the admin "Quitar"
  // action same as any other curation touch-up.
  // Third date-agreement option added 2026-09-23 after 8 duplicates
  // removed by hand in 12 days. Two of them (Sala de Obra's "Atlas
  // visual de una mala imagen", Caja Crisol's "Ser, de lejos") had the
  // SAME venue and the SAME opening instant, and still matched no tier:
  // one source gave a full run range and the other only the opening, so
  // runEndDate comparison fails on a null and locationDateOnlyKey
  // compares a range against a single day. anchorDay reduces both
  // shapes to the one day they actually agree on — the opening when
  // there is one, the run start otherwise. Safe here only because this
  // tier already demands an exact venue match AND a title match: the
  // MAC - Parque Forestal shape (8 genuinely different shows opening the
  // same minute in the same room) shares venue and day but no title
  // words, and the regression test for it is in this file.
  const sameVenueMatch = c.placeName
    ? (seen.titlesByPlaceName.get(normalizeTitle(c.placeName)) ?? []).find(
        (existing) =>
          ((existing.runEndDate && c.runEndDate && existing.runEndDate === c.runEndDate) ||
            locationDateOnlyKey(c.location, existing) === locDateOnlyKey ||
            sameAnchorDay(existing, c)) &&
          (isLikelySameTitleWithoutRatio(existing.title, c.title, c.placeName) ||
            isTitleSubsetOfOther(existing.title, c.title, c.placeName)),
      )
    : undefined;
  const coreTitleMatch = findCoreTitleMatch(c, seen);
  const existingMatch = titleMatch ?? sourceUrlMatch ?? locationDateMatch ?? fuzzyMatch ?? sameVenueMatch ?? coreTitleMatch;
  return { titleMatch, sourceUrlMatch, locationDateMatch, fuzzyMatch, sameVenueMatch, coreTitleMatch, existingMatch };
}

// An Instagram post about several shows can come back as one candidate per
// show PLUS one carrying the post's own opening line as its title, because
// that line is the title instagram-item.ts derives when the caption quotes
// nothing. Measured over 75 days of runs (2026-11-03): 2 real cases, both at
// Galpón Independencia ("Este sábado 31 de octubre inauguramos dos nuevas
// muestras !", "¡Seguimos con las puertas abiertas en Galpón Independencia!"),
// each a third listing for CIMIENTOS and ENTRE TIERRA Y ASFALTO. No other tier
// can see it: the wording shares nothing with the shows it announces, and when
// the umbrella comes first its sourceUrl used to drop the real shows instead.
//
// Every condition below is needed. A caption's first line alone is not
// enough, since "PROCESOS DE MISTIFICACIÓN" and "KYNOPHOBIA" are real shows
// titled that way; the exclamation is what makes it an invitation,
// not a name. The sibling is what makes dropping it safe: the post's content
// is still represented, so no place to go is lost. Deliberately not extended
// to "same post + same venue + same run" without the exclamation: that shape
// is also a venue's season announced in one post ("Coreografías involuntarias"
// next to "Angelus Novus" at Centro Cultural Las Condes, "Te creo paisaje"
// next to "Mi amigo chileno" at the MNBA), genuinely different shows.
function isExclamation(title: string): boolean {
  return /!\P{L}*$/u.test(title);
}

export function isUmbrellaOfSiblings(c: EventCandidate, batch: EventCandidate[]): boolean {
  if (!c.sourceUrl || !c.placeName || !c.description || !isExclamation(c.title)) return false;
  const title = normalizeTitle(c.title);
  if (!normalizeTitle(c.description).startsWith(title)) return false;
  const place = normalizeTitle(c.placeName);
  return batch.some(
    (other) =>
      other !== c &&
      other.status === "approved" &&
      other.sourceUrl === c.sourceUrl &&
      other.placeName !== null &&
      normalizeTitle(other.placeName) === place &&
      normalizeTitle(other.title) !== title &&
      !isExclamation(other.title),
  );
}

// The set the MiniMax safety net reviews: approved candidates that would
// really be INSERTED as new events — not the ones insertCandidates is
// about to drop (already expired, or a duplicate of something stored) and
// not in-place REPLACEMENTS of an event that is already live (replacing
// one is not a scope risk). On a typical web run that is ~8 of ~184
// candidates, and on Instagram ~9 of ~15 approvals: reviewing the rest
// only paid for verdicts nothing could use. Deliberately approximate at
// the edges: two candidates of the same run that duplicate EACH OTHER both
// look "new" here (insertCandidates catches the second one), which costs a
// review, never a wrong decision.
export function wouldInsertAsNew(c: EventCandidate, seen: SeenKeys, now: Date): boolean {
  if (c.status !== "approved" || !c.sourceUrl) return false;
  if (!isCurrentOrUpcoming(c, now)) return false;
  return findExistingMatch(c, seen).existingMatch === undefined;
}


// What actually happened to an individual candidate after curation decided
// it — distinct from `status` (Haiku's own "is this real, in-scope art"
// verdict), which is all the email report used to show. Real bug found via
// a user-requested audit (2026-08-10): a report showed "25 aprobados · 0
// insertados" and the user couldn't tell from the per-row "✅ Aprobado"
// badges alone which of the 25 were actually new — turned out ALL 25 were
// re-approvals of events already on the site (see "duplicate_skipped"
// below), but the badge gave no hint of that. This type lets the email
// show the real per-row outcome instead of just Haiku's verdict.
// Runs lib/duplicate-check.ts over the candidates the deterministic tiers
// would insert as new, and records its cost. Called by every pipeline right
// before insertCandidates, with the same seen keys, so "would be new" here
// is what insertCandidates then decides (same reasoning as the safety net).
export async function findLlmDuplicatesForInsert(
  messagesClient: MessagesClient,
  candidates: EventCandidate[],
  regions: RegionLike[],
  seen: SeenKeys,
  now: Date,
  pipeline: Pipeline,
): Promise<Map<EventCandidate, LlmDuplicate>> {
  const { matches, checked, usage } = await findLlmDuplicates(messagesClient, candidates, {
    shouldCheck: (c) => wouldInsertAsNew(c, seen, now),
    toEvent: (c) => ({
      title: c.title,
      placeName: c.placeName,
      location: c.location,
      regionId: matchRegionId(c.location, regions),
      sourceAccount: c.sourceAccount,
      runStartDate: c.runStartDate,
      runEndDate: c.runEndDate,
      openingDatetime: c.openingDatetime,
      description: c.description,
    }),
    loadLive: () => loadLiveEvents(getSupabaseClient() as unknown as LiveEventsClient, now),
  });
  if (checked > 0) {
    console.log(`[event-discovery] duplicate check (${pipeline}): ${matches.size}/${checked} new candidate(s) already on the calendar`);
    await recordUsage({ purpose: "event_discovery", model: DUPLICATE_CHECK_MODEL, pipeline, usage });
  }
  return matches;
}

// See the duplicate_skipped branch of insertCandidates for why web
// duplicates are recorded and Instagram ones aren't.
async function recordSkippedDuplicate(
  client: ReturnType<typeof getSupabaseClient>,
  c: EventCandidate,
  pipeline: Pipeline,
  now: Date,
  existing: { id: string; title: string },
): Promise<void> {
  if (!c.sourceUrl || pipeline === "instagram") return;
  const { error } = await client.from("rejected_candidates").upsert(
    {
      source_url: c.sourceUrl,
      title: c.title,
      reason: `${DUPLICATE_SKIP_MARKER}: ya en el calendario como "${existing.title}" (${existing.id}); no se vuelve a curar por 14 días] ${c.curationReasoning}`,
      created_at: now.toISOString(),
      location: c.location,
      pipeline,
      source_account: c.sourceAccount,
    },
    { onConflict: "source_url" },
  );
  if (error) {
    console.error(`[event-discovery] failed to record skipped duplicate "${c.title}": ${error.message}`);
  }
}

export type InsertOutcome = "inserted" | "replaced" | "duplicate_skipped" | "axis_blocked" | "expired" | "insert_failed";

export async function insertCandidates(
  candidates: EventCandidate[],
  regions: RegionLike[],
  seen: SeenKeys,
  now: Date,
  pipeline: Pipeline,
  rehostImageFn: RehostImageFn = rehostImage,
  opts: { llmDuplicates?: ReadonlyMap<EventCandidate, LlmDuplicate> } = {},
): Promise<{ insertedCount: number; outcomes: Map<EventCandidate, InsertOutcome> }> {
  const client = getSupabaseClient();
  let inserted = 0;
  const outcomes = new Map<EventCandidate, InsertOutcome>();
  const insertedFromBatch = new Map<string, ExistingEventInfo[]>();

  for (const c of candidates) {
    const regionId = matchRegionId(c.location, regions);
    const anchorDate = anchorDateOf(c);

    // Cross-source axis safety net — checked BEFORE either branch below,
    // for both approved- and rejected-bound candidates, but only ever
    // against the OPPOSITE existing status (same-status agreements aren't
    // conflicts at all — the ordinary dedup logic already handles those).
    // Needs a real sourceUrl, both for the cross-source comparison and
    // for a useful audit trail; an approved candidate always has one (see
    // the INVARIANT enforced elsewhere), a rejected one without one just
    // can't be checked.
    //
    // Both directions collapse to the same rule — if either side named an
    // axis, the event stays out — but they act differently because the
    // existing row is in a different place each time.
    if (c.sourceUrl) {
      if (c.status === "approved") {
        // This candidate would go on the calendar, but a different source
        // was already rejected for the same real event. Only an explicit
        // AXIS rejection blocks it; every other rejection reason (missing
        // dates, out of scope, unclear location) is exactly the noisy
        // 14-of-15 case and must NOT stop a real event.
        const conflict = await findConflictingRejectedCandidate(client, c, regionId, anchorDate);
        if (conflict?.rejectionAxis) {
          console.log(
            `[event-discovery] axis conflict: "${c.title}" approved here, but ${conflict.sourceUrl} rejected the same event on axis "${conflict.rejectionAxis}" — keeping it out`,
          );
          outcomes.set(c, "axis_blocked");
          continue;
        }
      } else if (c.rejectionAxis) {
        // The mirror case, and the one the old escalation existed for:
        // THIS source rejected on an axis, and an earlier, vaguer source
        // already got the same event approved onto the calendar. Pull it.
        const conflict = await findConflictingApprovedEvent(client, c, regionId, anchorDate);
        if (conflict) {
          await softRemoveOnAxisConflict(client, conflict, c, c.rejectionAxis, now);
        }
      }
    }

    // Rejected candidates are no longer stored in `events` — was
    // originally kept for audit (spotting false negatives, a real event
    // wrongly rejected), but that auditing never actually happened in
    // practice, while storing rejected rows was the direct cause of a
    // real crash (2026-07-22, see lib/event-filters.ts/lib/locations.ts's
    // null-safety fixes): processing every candidate, not just approved
    // ones, through the dedup/region-match code let a rejected
    // candidate's null `location` reach a code path that assumed it was
    // always a string. A log line is enough for now — full
    // curationReasoning stays visible in the run's own logs without the
    // DB write or the crash surface that came with it.
    if (c.status !== "approved") {
      console.log(`[event-discovery] rejected: "${c.title}" — ${c.curationReasoning}`);
      // Recorded by source_url only — never touches `location` in the
      // fields that caused the 2026-07-22 crash (location/region_id/
      // anchor_date below are all nullable and best-effort, same
      // defensive posture the 2026-07-30 migration that added them used).
      // Lets a future run skip re-curating this same item (see
      // loadRecentlyRejectedSourceUrls, above) instead of re-spending
      // Haiku tokens on the same verdict every fetch cycle, and lets a
      // LATER candidate's conflict check (above) find this one. Ancillary
      // — a failure here must never break the actual run.
      if (c.sourceUrl) {
        const { error: rejectError } = await client.from("rejected_candidates").upsert(
          {
            source_url: c.sourceUrl,
            title: c.title,
            reason: c.curationReasoning,
            created_at: now.toISOString(),
            location: c.location,
            region_id: regionId,
            anchor_date: anchorDate,
            pipeline,
            source_account: c.sourceAccount,
            // Stored so a LATER approved candidate for the same real
            // event can see that this rejection was an axis call, not a
            // metadata one — the whole basis of the safety net above.
            rejection_axis: c.rejectionAxis,
          },
          { onConflict: "source_url" },
        );
        if (rejectError) {
          console.error(`[event-discovery] failed to record rejected candidate "${c.title}": ${rejectError.message}`);
        }
      }

      // Best-effort, same defensive posture as the rejected_candidates
      // write above — a failure here must never break the run. Runs
      // regardless of sourceUrl (unlike the write above, which is keyed
      // on it) — source_url is nullable on out_of_scope_signals, and a
      // rejection with no URL is just as real a signal as one with one.
      // See out-of-scope-classifier.ts's own doc comment for why this is
      // a deterministic keyword classifier, not a new Haiku field.
      const outOfScopeCategory = classifyOutOfScope(c.curationReasoning);
      if (outOfScopeCategory) {
        const { error: signalError } = await client.from("out_of_scope_signals").insert({
          pipeline,
          category: outOfScopeCategory,
          source_url: c.sourceUrl,
          source_account: c.sourceAccount,
          title: c.title,
          reason: c.curationReasoning,
          region_id: regionId,
          anchor_date: anchorDate,
        });
        if (signalError) {
          console.error(`[event-discovery] failed to record out-of-scope signal "${c.title}": ${signalError.message}`);
        }
      }
      continue;
    }

    if (!isCurrentOrUpcoming(c, now)) {
      // Was previously silent (no log, no DB write at all) — a real,
      // approved candidate could vanish here with zero trace anywhere,
      // found 2026-08-13 tracing a genuinely missing Instagram event that
      // turned out to be exactly this case. Ancillary logging only, same
      // posture as the "rejected"/"duplicate_skipped" branches around it.
      console.log(`[event-discovery] expired before insertion: "${c.title}" (opening/run dates already past)`);
      outcomes.set(c, "expired");
      // Real gap found 2026-08-17, auditing a week of rejections: unlike
      // an ordinary rejection (written to rejected_candidates below, and
      // thus protected by loadRecentlyRejectedSourceUrls' 90-day window),
      // an "expired" candidate got NO durable record at all — its
      // sourceUrl never entered `seen` either (that only happens in the
      // "inserted"/"replaced" branches further down). For a source whose
      // stale content stays on the page indefinitely (a news/blog-style
      // listing, e.g. Centex — confirmed 15 such candidates in a single
      // run, 2026-08-17), that meant re-fetching, re-curating, and
      // re-expiring the SAME item every single week, forever, with zero
      // memory. Recording it here — same upsert, same table, same shape
      // as an ordinary rejection — gives it the exact same 90-day
      // dedup protection instead of none at all.
      if (c.sourceUrl) {
        const { error: expiredError } = await client.from("rejected_candidates").upsert(
          {
            source_url: c.sourceUrl,
            title: c.title,
            reason: `${c.curationReasoning} [FILTRO DE CÓDIGO: aprobado por Haiku pero expiró antes de insertarse; fechas ya pasadas al momento de la corrida]`,
            created_at: now.toISOString(),
            location: c.location,
            region_id: regionId,
            anchor_date: anchorDate,
            pipeline,
            source_account: c.sourceAccount,
            // Stored so a LATER approved candidate for the same real
            // event can see that this rejection was an axis call, not a
            // metadata one — the whole basis of the safety net above.
            rejection_axis: c.rejectionAxis,
          },
          { onConflict: "source_url" },
        );
        if (expiredError) {
          console.error(`[event-discovery] failed to record expired candidate "${c.title}": ${expiredError.message}`);
        }
      }
      continue;
    }

    if (pipeline === "instagram" && isUmbrellaOfSiblings(c, candidates)) {
      console.log(`[event-discovery] skipping umbrella post title: "${c.title}" (the post's shows are listed as their own candidates)`);
      outcomes.set(c, "duplicate_skipped");
      continue;
    }

    // After the umbrella check on purpose: see caption-sentence-title.ts.
    if (pipeline === "instagram") {
      const relabelled = readableTitle(c);
      if (relabelled !== c.title) {
        console.log(`[event-discovery] caption sentence as title: "${c.title}" -> "${relabelled}"`);
        c.title = relabelled;
      }
    }

    const titleKey = normalizeTitle(c.title);
    const locDateOnlyKey = locationDateOnlyKey(c.location, c);
    const { titleMatch, sourceUrlMatch, locationDateMatch, fuzzyMatch, sameVenueMatch, coreTitleMatch, existingMatch } = findExistingMatch(c, seen, insertedFromBatch);

    if (existingMatch && !shouldReplaceExisting(c, existingMatch)) {
      const reason = fuzzyMatch && !titleMatch && !sourceUrlMatch && !locationDateMatch
        ? " (same location + date, similar title — likely the same event reported with a different exact hour)"
        : locationDateMatch && !titleMatch && !sourceUrlMatch
          ? " (same location + date, different title/source)"
          : sourceUrlMatch && !titleMatch
            ? " (same sourceUrl, different title)"
            : sameVenueMatch && !titleMatch && !sourceUrlMatch && !locationDateMatch && !fuzzyMatch
              ? " (same exact venue + date, differently-worded title — likely two posts about the same real opening)"
              : coreTitleMatch && !titleMatch && !sourceUrlMatch && !locationDateMatch && !fuzzyMatch && !sameVenueMatch
                ? ` (same exhibition title once the agenda wrapper is stripped, similar venue, same run — "${existingMatch.title}")`
                : "";
      console.log(`[event-discovery] skipping duplicate: "${c.title}"${reason}`);
      outcomes.set(c, "duplicate_skipped");
      await recordEventSighting(
        client,
        { eventId: existingMatch.id, sourceUrl: c.sourceUrl, pipeline, sourceAccount: c.sourceAccount, stage: "duplicate_skipped" },
        now,
      );
      // Without a record, a candidate Haiku approves but insertCandidates
      // drops as a cross-source duplicate was re-fetched, re-curated and
      // re-dropped every run (measured 2026-10-07: ~20 of 86 candidates in a
      // web run, ~$0.05). Recorded under DUPLICATE_SKIP_MARKER so
      // loadRecentlyRejectedSourceUrls excludes it for DUPLICATE_SKIP_WINDOW_MS
      // only — shorter than a rejection's 90 days because, unlike a
      // rejection, this one stops being true when the original is removed.
      // Instagram never re-fetches old posts, so it isn't recorded there.
      // No region_id/anchor_date: this is not a verdict about the event, and
      // the axis-conflict check (rejected_candidates by region + date) must
      // not mistake it for one.
      await recordSkippedDuplicate(client, c, pipeline, now, existingMatch);
      continue;
    }

    // The model's second look (lib/duplicate-check.ts): only ever asked
    // about candidates no tier above matched, so it can only add a skip.
    const llmDuplicate = existingMatch ? undefined : opts.llmDuplicates?.get(c);
    if (llmDuplicate) {
      console.log(`[event-discovery] skipping duplicate: "${c.title}" (model: same show as "${llmDuplicate.existingTitle}" — ${llmDuplicate.reason})`);
      outcomes.set(c, "duplicate_skipped");
      await recordEventSighting(
        client,
        { eventId: llmDuplicate.existingId, sourceUrl: c.sourceUrl, pipeline, sourceAccount: c.sourceAccount, stage: "duplicate_skipped" },
        now,
      );
      await recordSkippedDuplicate(client, c, pipeline, now, { id: llmDuplicate.existingId, title: llmDuplicate.existingTitle });
      continue;
    }

    // Instagram/Facebook's own imageUrl is a signed CDN link that rots
    // within hours-to-days (confirmed against real production samples) —
    // only ever re-hosted for a candidate that's actually about to be
    // inserted (approved, guaranteed by the status check at the top of
    // this loop now). On failure this resolves to null rather than
    // storing a link already known to rot; see image-rehost.ts's own doc
    // comment.
    let imageUrl = c.imageUrl;
    if (imageUrl && c.sourceUrl && isSocialMediaUrl(c.sourceUrl)) {
      imageUrl = await rehostImageFn(imageUrl, client);
    }

    // Real rule, set by the project owner (2026-07-28): a "better" version
    // of an already-stored event (confirmed opening date+time it lacked,
    // or the venue's own site over an aggregator — see
    // shouldReplaceExisting above) REPLACES the existing row in place
    // (same id, so nothing downstream keyed off it breaks) instead of
    // being silently dropped as a duplicate.
    if (existingMatch) {
      const { error: updateError } = await client
        .from("events")
        .update({
          freeform_location: c.location,
          place_name: c.placeName,
          address: c.address,
          region_id: regionId,
          title: c.title,
          description: c.description,
          artist: c.artist,
          opening_datetime: c.openingDatetime,
          opening_time_confirmed: c.openingTimeConfirmed,
          run_start_date: c.runStartDate,
          run_end_date: c.runEndDate,
          medium_type: c.mediumType,
          event_type: c.eventType,
          sensitivity_tags: c.sensitivityTags,
          source_url: c.sourceUrl,
          pipeline,
          source_account: c.sourceAccount,
          artist_instagram_handle: c.artistInstagramHandle,
          image_url: imageUrl,
          curation_status: c.status,
          curation_reasoning: c.curationReasoning,
          // New artist/place text → let the catalog sync re-link it.
          catalog_synced_at: null,
        })
        .eq("id", existingMatch.id);

      if (updateError) {
        console.error(`[event-discovery] failed to replace duplicate "${c.title}": ${updateError.message}`);
        continue;
      }

      console.log(
        `[event-discovery] replaced duplicate: "${c.title}" — ${
          c.openingDatetime && c.openingTimeConfirmed && !(existingMatch.openingDatetime && existingMatch.openingTimeConfirmed)
            ? "new version confirms the opening date+time, the stored one didn't"
            : "new version is from the venue's own site, the stored one was from an aggregator"
        }`,
      );

      const updatedInfo: ExistingEventInfo = {
        id: existingMatch.id,
        title: c.title,
        placeName: c.placeName,
        sourceUrl: c.sourceUrl,
        openingDatetime: c.openingDatetime,
        openingTimeConfirmed: c.openingTimeConfirmed,
        runStartDate: c.runStartDate,
        runEndDate: c.runEndDate,
      };
      seen.titles.set(titleKey, updatedInfo);
      if (c.sourceUrl) {
        seen.sourceUrls.set(c.sourceUrl, updatedInfo);
        const siblings = (insertedFromBatch.get(c.sourceUrl) ?? []).filter((sibling) => sibling.id !== updatedInfo.id);
        insertedFromBatch.set(c.sourceUrl, [...siblings, updatedInfo]);
      }
      const bucket = seen.titlesByLocationDateOnly.get(locDateOnlyKey);
      if (bucket) bucket.push(updatedInfo);
      else seen.titlesByLocationDateOnly.set(locDateOnlyKey, [updatedInfo]);
      if (c.placeName) {
        const placeKey = normalizeTitle(c.placeName);
        const placeBucket = seen.titlesByPlaceName.get(placeKey);
        if (placeBucket) placeBucket.push(updatedInfo);
        else seen.titlesByPlaceName.set(placeKey, [updatedInfo]);
      }
      indexCoreTitle(seen, updatedInfo);
      outcomes.set(c, "replaced");
      await recordEventSighting(
        client,
        { eventId: existingMatch.id, sourceUrl: c.sourceUrl, pipeline, sourceAccount: c.sourceAccount, stage: "replaced" },
        now,
      );
      continue;
    }

    const { data: insertedRow, error } = await client
      .from("events")
      .insert({
        freeform_location: c.location,
        place_name: c.placeName,
        address: c.address,
        region_id: regionId,
        title: c.title,
        description: c.description,
        artist: c.artist,
        opening_datetime: c.openingDatetime,
        opening_time_confirmed: c.openingTimeConfirmed,
        run_start_date: c.runStartDate,
        run_end_date: c.runEndDate,
        medium_type: c.mediumType,
        event_type: c.eventType,
        sensitivity_tags: c.sensitivityTags,
        source: "discovered",
        pipeline,
        source_account: c.sourceAccount,
        artist_instagram_handle: c.artistInstagramHandle,
        source_url: c.sourceUrl,
        image_url: imageUrl,
        curation_status: c.status,
        curation_reasoning: c.curationReasoning,
      })
      .select("id")
      .single();

    if (error) {
      // Real production incident: one malformed candidate (missing every
      // date field the DB accepts) threw and crashed the entire run,
      // losing every remaining unit and the bright-sources pass. One bad
      // candidate must not cost the whole month's data — log it and move
      // on; it's visible in the workflow's own logs for follow-up.
      console.error(`[event-discovery] failed to insert "${c.title}": ${error.message}`);
      outcomes.set(c, "insert_failed");
      continue;
    }

    // Real id (not just the key strings) recorded here too — .select()
    // above, added alongside the replace-a-duplicate feature (2026-07-28)
    // — so a LATER candidate in this same batch that turns out to be a
    // "better" version of THIS one (see shouldReplaceExisting) can UPDATE
    // it in place instead of just being dropped as a same-batch duplicate.
    const freshInfo: ExistingEventInfo = {
      id: insertedRow.id,
      title: c.title,
      placeName: c.placeName,
      sourceUrl: c.sourceUrl,
      openingDatetime: c.openingDatetime,
      openingTimeConfirmed: c.openingTimeConfirmed,
      runStartDate: c.runStartDate,
      runEndDate: c.runEndDate,
    };
    seen.titles.set(titleKey, freshInfo);
    if (c.sourceUrl) {
      seen.sourceUrls.set(c.sourceUrl, freshInfo);
      pushToBucket(insertedFromBatch, c.sourceUrl, freshInfo);
    }
    // seen.locationDates is deliberately NOT updated here — see this
    // function's own doc comment above (2026-07-23 MAC case): the blind
    // location+date fingerprint only applies against events already
    // stored from a PAST run, never between sibling candidates in this
    // same batch. Sibling comparisons rely on titlesByLocationDateOnly
    // below instead, which requires title similarity too.
    const bucket = seen.titlesByLocationDateOnly.get(locDateOnlyKey);
    if (bucket) bucket.push(freshInfo);
    else seen.titlesByLocationDateOnly.set(locDateOnlyKey, [freshInfo]);
    if (c.placeName) {
      const placeKey = normalizeTitle(c.placeName);
      const placeBucket = seen.titlesByPlaceName.get(placeKey);
      if (placeBucket) placeBucket.push(freshInfo);
      else seen.titlesByPlaceName.set(placeKey, [freshInfo]);
    }
    indexCoreTitle(seen, freshInfo);
    outcomes.set(c, "inserted");
    inserted += 1;
    await recordEventSighting(
      client,
      { eventId: insertedRow.id, sourceUrl: c.sourceUrl, pipeline, sourceAccount: c.sourceAccount, stage: "inserted" },
      now,
    );
  }

  return { insertedCount: inserted, outcomes };
}

const EVENT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

// overview.md's retention policy: delete REJECTED/PENDING events roughly a
// year past their run's end — approved ones are never deleted (the SQL
// function excludes them; since 2026-09-28 they are the artists/venues
// catastro, see lib/catalog.ts). Mirrors date.ts's activeRange "end"
// derivation (run_end_date, else run_start_date, else opening_datetime) so
// an event with only a confirmed opening and no run dates is still retained
// relative to that date. Piggybacked on this run's own weekly cadence
// rather than a separate cron (same reasoning as pruneOldRawSearchResults)
// — ancillary, a failure here must never break the actual run.
async function pruneExpiredEvents(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - EVENT_RETENTION_MS).toISOString().slice(0, 10);
  const { error } = await getSupabaseClient().rpc("prune_expired_events", { cutoff_date: cutoff });
  if (error) {
    console.error(`[event-discovery] failed to prune expired events: ${error.message}`);
  }
}

const RAW_SEARCH_RESULTS_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Not a permanent archive — a short rolling window so an on-demand review
// ("¿hay fuentes brillantes nuevas?" shortly after a run) has real data to
// query, without needing a separate cleanup job. Piggybacked on this
// run's own cadence (Event Discovery is manually triggered, no schedule
// yet) rather than a new automation. Ancillary — a failure here must never
// break the actual run.
async function pruneOldRawSearchResults(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - RAW_SEARCH_RESULTS_RETENTION_MS).toISOString();
  const { error } = await getSupabaseClient().from("raw_search_results").delete().lt("created_at", cutoff);
  if (error) {
    console.error(`[event-discovery] failed to prune raw_search_results: ${error.message}`);
  }
}

// ~3 months — see rejected_candidates' own migration doc comment for why
// this window exists at all (skip re-curating a bright source's typically-
// static listing every run, without excluding an item forever if its
// content genuinely changes later).
export const REJECTED_CANDIDATE_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

async function pruneOldRejectedCandidates(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - REJECTED_CANDIDATE_WINDOW_MS).toISOString();
  const { error } = await getSupabaseClient().from("rejected_candidates").delete().lt("created_at", cutoff);
  if (error) {
    console.error(`[event-discovery] failed to prune rejected_candidates: ${error.message}`);
  }
}

// Pre-curation dedup — bright sources only (see docs/region-discovery.md's
// dated section on this): a fixed listing (e.g. a museum's cartelera, or
// chilecultura.gob.cl's ~50-item national Artes-visuales feed) mostly
// repeats week to week, and until now every item got re-sent to Haiku
// regardless, spending real tokens re-deriving the exact same verdict.
// Returns every source_url this bright-source item set should be filtered
// against BEFORE it ever reaches curateBrightSourceItems: source_urls
// already rejected within the rolling window, keyed only by source_url
// (never touches location — that's the field whose null-ness caused the
// 2026-07-22 crash that got rejected-candidate storage removed from
// `events` in the first place).
// Rows recorded for a skipped cross-source duplicate (insertCandidates) start
// with this marker and only count for the shorter window below.
export const DUPLICATE_SKIP_MARKER = "[DUPLICADO";
export const DUPLICATE_SKIP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export async function loadRecentlyRejectedSourceUrls(now: Date): Promise<Set<string>> {
  const cutoff = new Date(now.getTime() - REJECTED_CANDIDATE_WINDOW_MS).toISOString();
  const duplicateCutoff = new Date(now.getTime() - DUPLICATE_SKIP_WINDOW_MS).toISOString();
  const client = getSupabaseClient();
  let rejected: Array<{ source_url: string }>;
  let duplicates: Array<{ source_url: string }>;
  try {
    [rejected, duplicates] = await Promise.all([
      fetchAllRows((from, to) =>
        client
          .from("rejected_candidates")
          .select("source_url")
          .gte("created_at", cutoff)
          .not("reason", "like", `${DUPLICATE_SKIP_MARKER}%`)
          .order("id")
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        client
          .from("rejected_candidates")
          .select("source_url")
          .gte("created_at", duplicateCutoff)
          .like("reason", `${DUPLICATE_SKIP_MARKER}%`)
          .order("id")
          .range(from, to),
      ),
    ]);
  } catch (error) {
    throw new Error(`Failed to load rejected_candidates: ${error instanceof Error ? error.message : String(error)}`);
  }
  return new Set([...rejected, ...duplicates].map((row) => row.source_url));
}

// Logs EVERY raw Tavily hit for a unit (before filterKnownExclusions, so
// the log reflects everything Tavily actually returned) — not just what
// Haiku turns into a candidate. `events` can't serve this purpose: a
// weak-snippet aggregator page can show up in every search and never
// produce a single candidate, so it would never appear there. Purpose:
// spot a domain that keeps showing up (a possible bright-source
// candidate, found the same way mnba.gob.cl was) without re-running
// searches by hand. Ancillary — a failure here must never break the
// actual run.
async function logRawSearchResults(unitName: string, results: RawResult[]): Promise<void> {
  if (results.length === 0) return;
  const rows = results.map((r) => {
    let domain: string;
    try {
      domain = knownSourceDomain(r.url);
    } catch {
      domain = r.url; // unparseable — keep something queryable rather than dropping the row
    }
    return { unit_name: unitName, domain, url: r.url, title: r.title, score: r.score };
  });
  const { error } = await getSupabaseClient().from("raw_search_results").insert(rows);
  if (error) {
    console.error(`[event-discovery] failed to log raw search results for ${unitName}: ${error.message}`);
  }
}

// Ancillary bookkeeping, same posture as pruneOldRawSearchResults/
// recordBrightSourcesFetched — a failure here must never fail the whole
// run, since by the time this runs (the very last step) every unit and
// bright source has already been fully processed and saved. Real
// production bug (2026-07-17): a domain-normalization mismatch (fixed in
// detectNewBrightSources) let an ALREADY-known source repeatedly get
// flagged "new", hitting detected_sources' unique constraint on url and
// crashing an otherwise-fully-successful run at the last step. Even with
// that root cause fixed, this loop stays defensive — a duplicate/race
// here is a real possibility (e.g. two runs overlapping) and shouldn't
// be allowed to mark real, already-saved event data as a failed run.
async function persistNewBrightSources(candidates: EventCandidate[], now: Date, excludeDomains: string[]): Promise<void> {
  const detected = detectNewBrightSources(candidates, now, excludeDomains);
  if (detected.length === 0) return;

  const client = getSupabaseClient();
  for (const source of detected) {
    const { error } = await client.from("detected_sources").insert({
      url: source.url,
      note: source.note,
    });
    if (error) {
      console.error(`[event-discovery] failed to persist detected source ${source.url}: ${error.message}`);
      continue;
    }
    console.log(`[event-discovery] new bright source auto-added: ${source.url}`);
  }
}

export interface RunDeps {
  messagesClient?: MessagesClient;
  searchUnitFn?: typeof searchUnit;
  fetchBrightSourcesFn?: typeof fetchBrightSources;
  pageFetchFn?: PageFetchLike;
  rehostImageFn?: RehostImageFn;
  sendRunSummaryEmailFn?: typeof sendRunSummaryEmail;
  now?: Date;
  // The MiniMax safety net's client (lib/safety-net.ts). Absent = built
  // from OPENROUTER_API_KEY, which is also how it silently turns itself off
  // when that secret isn't set; null forces it off (tests).
  safetyNetClient?: ShadowClient | null;
  // Added 2026-07-23: a manual "just run bright sources" request kept
  // triggering a full run, which also picked up the next `weekly_batch_size`
  // due comunas — spending real Tavily/Haiku cost on a batch nobody asked
  // for, just to test/refresh a handful of bright sources. Skips
  // getUnitsDueForRun and the whole comuna loop entirely — every bright
  // source itself always runs (no cadence gate, see dueBrightSources'
  // own comment below), this just removes the comuna batch as a side
  // effect of checking.
  brightSourcesOnly?: boolean;
  // Added 2026-07-23: debugging one misbehaving bright source (e.g.
  // arteinformado.com's "Cannot read properties of null" failure) meant
  // clearing EVERY source's fetch state just to force logs for the one
  // you actually wanted. A substring match against each source's own url
  // (e.g. "arteinformado.com", "parquecultural.cl") — when set, only the
  // matched source(s) run, everything else is skipped. Implies
  // brightSourcesOnly in spirit (there's rarely a reason to also want
  // the comuna batch when debugging one named source) but doesn't force
  // it — set both explicitly if that's not what you want.
  brightSourceUrlFilter?: string[];
}

export function toCandidateSummary(c: EventCandidate, outcome?: InsertOutcome, llmDuplicate?: LlmDuplicate): CandidateSummary {
  return {
    title: c.title,
    status: c.status,
    location: c.location,
    placeName: c.placeName,
    runStartDate: c.runStartDate,
    runEndDate: c.runEndDate,
    curationReasoning: c.curationReasoning,
    sourceUrl: c.sourceUrl,
    outcome: outcome ?? null,
    imageUrl: c.imageUrl,
    duplicateOf:
      outcome === "duplicate_skipped" && llmDuplicate
        ? { id: llmDuplicate.existingId, title: llmDuplicate.existingTitle, reason: llmDuplicate.reason }
        : null,
  };
}

export async function run(deps: RunDeps = {}): Promise<void> {
  const tavilyApiKey = process.env.TAVILY_API_KEY;
  if (!tavilyApiKey && !deps.searchUnitFn) {
    throw new Error("TAVILY_API_KEY is not set");
  }

  const now = deps.now ?? new Date();
  const messagesClient: MessagesClient = deps.messagesClient ?? new Anthropic();
  const searchUnitFn = deps.searchUnitFn ?? searchUnit;
  const fetchBrightSourcesFn = deps.fetchBrightSourcesFn ?? fetchBrightSources;
  const pageFetchFn = deps.pageFetchFn ?? fetch;
  const rehostImageFn = deps.rehostImageFn ?? rehostImage;
  const client = getSupabaseClient();
  const safetyNetClient = deps.safetyNetClient === undefined ? createShadowClient() : deps.safetyNetClient;

  await pruneOldRawSearchResults(now);
  await pruneExpiredEvents(now);
  await pruneOldRejectedCandidates(now);

  const systemPrompt = buildSystemPrompt(currentMonthLabel(now));
  const brightSources = mergeBrightSources(await loadDetectedSources());
  // excludeDomains stays based on EVERY known bright source, not just the
  // due ones — a domain we've decided to treat as a bright source should
  // never resurface via regular Tavily search, independent of whether
  // we're actually re-fetching it this particular run. Also includes the
  // known low-quality-extraction domains (KNOWN_LOW_QUALITY_SOURCE_DOMAINS,
  // e.g. infobae.com's multi-country agenda-cultura pages) — passed to
  // Tavily so it ideally never returns them at all (saves the credits/
  // tokens of a result we'd discard anyway); filterKnownExclusions still
  // filters the same domains from whatever Tavily actually returns, since
  // exclude_domains isn't perfectly reliable on Tavily's side.
  const excludeDomains = [...brightSources.map((s) => knownSourceDomain(s.url)), ...KNOWN_LOW_QUALITY_SOURCE_DOMAINS];
  // No cadence gate, 2026-08-24 — every bright source runs every time
  // (unless narrowed by brightSourceUrlFilter, still a real filter for
  // single-source debugging). Dropped the old 7-day isSourceDue check:
  // the plain fetch() itself is free (no Apify/Tavily cost like
  // Instagram or comuna_search), and the real cost driver — Haiku only
  // ever seeing genuinely new items — was already fully handled by
  // excludedSourceUrls below, independent of fetch frequency. See
  // instagram-fetch-state.ts's own 2026-08-24 doc comment for the fuller
  // reasoning (same principle, applied first to Instagram).
  const dueBrightSources = deps.brightSourceUrlFilter?.length
    ? brightSources.filter((s) => deps.brightSourceUrlFilter!.some((f) => s.url.includes(f)))
    : brightSources;
  const seenKeys = await loadExistingKeys();
  const regions = await loadAllRegions();
  const allCandidates: EventCandidate[] = [];
  // Pre-curation dedup, bright sources only (docs/region-discovery.md).
  // Never asks Haiku about an item we've already approved (any age) or
  // rejected (within the rolling window) — computed once per run, reused
  // across every due bright source below.
  const rejectedSourceUrls = await loadRecentlyRejectedSourceUrls(now);
  const excludedSourceUrls = new Set([...seenKeys.sourceUrls.keys(), ...rejectedSourceUrls]);

  const units = deps.brightSourcesOnly ? [] : await getUnitsDueForRun(now);
  console.log(
    deps.brightSourcesOnly
      ? `[event-discovery] bright-sources-only run: skipping comuna batch, ${dueBrightSources.length}/${brightSources.length} bright source(s) due`
      : `[event-discovery] ${units.length} unit(s) due, ${dueBrightSources.length}/${brightSources.length} bright source(s) due`,
  );

  // Accumulated purely from data the run already computes (usage/credits
  // already returned by curate()/searchUnitFn) — no new API calls, see
  // sendRunSummaryEmail's own doc comment.
  const summary: RunSummary = {
    startedAt: now,
    units: { total: 0, failed: [] },
    comunas: [],
    brightSources: { due: dueBrightSources.length, total: brightSources.length },
    candidates: {
      total: 0,
      approvedByCuration: 0,
      rejectedByCuration: 0,
      insertedCount: 0,
      byMediumType: {},
      sensitivityTagged: 0,
    },
    eventGroups: [],
    cost: { anthropicUsd: 0, tavilyCredits: 0, tavilyUsd: 0, totalUsd: 0, monthToDateUsd: 0, monthlyBudgetUsd: 0 },
  };

  for (const unit of units) {
    summary.units.total += 1;
    summary.comunas.push(unit.name);

    // Real production bug (2026-07-17, weekly-batch rollout's first live
    // run): an uncaught exception processing ONE unit (Haiku returned
    // status:"approved" with location:null, crashing isChileanLocation)
    // killed the entire run — losing every remaining unit in the batch,
    // not just the bad one, and none of them got their last_run_at
    // updated despite Tavily credits/Haiku tokens already spent on the
    // ones that DID complete first. A weekly batch of 25+ units makes
    // this much more costly than it was as a single-digit-unit risk
    // before. Isolating per-unit like insertCandidates already isolates
    // per-candidate: one broken unit is logged and skipped, not fatal to
    // the rest of the batch. Deliberately does NOT update last_run_at/
    // status for a failed unit — it stays "due" and gets retried next
    // run, rather than being silently marked done with no real data.
    try {
      const { results: rawResults, credits } = await searchUnitFn(tavilyApiKey ?? "", unit.name, now, excludeDomains);
      console.log(`[event-discovery] ${unit.name}: ${rawResults.length} results, ${credits} Tavily credits`);
      summary.cost.tavilyCredits += credits;
      await logRawSearchResults(unit.name, rawResults);

      // Drop known-out-of-scope results before they ever reach Haiku — saves
      // both the input tokens for that result's content and the output
      // tokens Haiku would've spent on a candidate we'd just discard anyway.
      const results = filterKnownExclusions(rawResults);
      if (results.length !== rawResults.length) {
        console.log(`[event-discovery] ${unit.name}: dropped ${rawResults.length - results.length} known-excluded result(s) before curation`);
      }

      let inserted = 0;
      if (results.length > 0) {
        const block = buildBlock(`Resultados de búsqueda para "${unit.name}"`, results);
        const { candidates, usage } = await curate(messagesClient, systemPrompt, block);
        await recordUsage({
          purpose: "event_discovery",
          model: EVENT_DISCOVERY_MODEL,
          regionId: unit.id,
          pipeline: "comuna_search",
          usage,
        });
        summary.cost.anthropicUsd += estimateCostUsd(EVENT_DISCOVERY_MODEL, usage);
        await enrichCandidates(candidates, pageFetchFn, now, regions);
        allCandidates.push(...candidates);
        const { insertedCount, outcomes } = await insertCandidates(candidates, regions, seenKeys, now, "comuna_search", rehostImageFn);
        summary.eventGroups.push({ label: unit.name, candidates: candidates.map((c) => toCandidateSummary(c, outcomes.get(c))) });
        summary.candidates.insertedCount += insertedCount;
        inserted = insertedCount;
      }

      // A comuna's first real run graduates it out of 'not_started' — restores
      // real meaning to `status` (previously written once at seed time, then
      // never touched again by a run). 'active'/'excluded' otherwise pass
      // through untouched; only 'not_started' ever flips here.
      const nextStatus = unit.status === "not_started" ? "active" : unit.status;
      const { error } = await client
        .from("regions")
        .update({ last_run_at: now.toISOString(), status: nextStatus })
        .eq("id", unit.id);
      if (error) {
        throw new Error(`Failed to update last_run_at for ${unit.name}: ${error.message}`);
      }

      console.log(`[event-discovery] ${unit.name}: ${inserted} new approved event(s)`);
    } catch (err) {
      summary.units.failed.push(unit.name);
      console.error(`[event-discovery] ${unit.name}: unit failed, skipping (stays due for next run): ${(err as Error).message}`);
    }
  }

  // Bright sources: fetched directly, curated ONE SOURCE AT A TIME — not
  // attached to each unit's prompt (real runs showed Haiku inconsistently
  // surfacing that content when attached per-unit). Only the ones due for
  // their own 7-day cadence get fetched at all.
  //
  // Was ONE combined curate() call over every due source's content at
  // once — real production crash (2026-07-23): with enough sources due
  // together (arteinformado.com's own multi-page content alone is
  // sizeable), Haiku's response hit its max_tokens ceiling mid-JSON and
  // curate() choked, losing EVERY source's candidates for that run, not
  // just the oversized one. curate() itself was also hardened the same
  // day to degrade to zero candidates (keeping the real usage) instead of
  // throwing on a parse failure — but that alone doesn't fix a single
  // source alone being enough to blow the budget. Splitting into
  // one-call-per-source, same isolation as the per-unit comuna loop
  // above, means a single oversized/truncated source only loses ITS OWN
  // candidates, not every other due source's.
  if (dueBrightSources.length > 0) {
    const brightResults = await fetchBrightSourcesFn(dueBrightSources);
    await recordSourceFetches(
      getSupabaseClient(),
      brightResults.map((result) => ({
        pipeline: "bright_source",
        sourceKey: result.source.url,
        location: result.source.fixedLocation?.location ?? null,
        itemsCount: result.kind === "items" ? result.items.length : 1,
      })),
      now,
    );
    const monthLabel = currentMonthLabel(now);
    for (const result of brightResults) {
      // "items": a source with a real extractor config — deterministic
      // title/sourceUrl/imageUrl/dates, Haiku only does curatorial
      // judgment (curateBrightSourceItems, discover.ts). "rawResult": the
      // old fallback path, still used for auto-detected sources with no
      // extractor config yet — unchanged curate()/isBrightSource behavior.
      const sourceUrl = result.kind === "items" ? result.source.url : result.result.url;
      try {
        let candidates: EventCandidate[];
        let usage: DiscoverUsage;
        // The extractor-item path only: the safety net re-curates specific
        // ITEMS, which the raw-block path below has no way to select.
        let reviewItems: BrightSourceItem[] | null = null;
        if (result.kind === "items") {
          // Pre-curation dedup — skip anything already approved (ever) or
          // rejected (within the rolling window) before it ever reaches
          // Haiku. See excludedSourceUrls' own comment, above.
          const unseenItems = result.items.filter((item) => !excludedSourceUrls.has(item.sourceUrl));
          const skipped = result.items.length - unseenItems.length;
          if (skipped > 0) {
            console.log(`[event-discovery] bright source ${sourceUrl}: ${skipped}/${result.items.length} item(s) already seen, skipped before curation`);
          }
          // Second pre-curation filter — obviously stale by the source's
          // OWN date text/structured date, before Haiku ever sees it. See
          // isObviouslyExpiredByDate's own doc comment (extractors.ts) for
          // why this exists and its conservative grace window.
          const staleItems = unseenItems.filter((item) => isObviouslyExpiredByDate(item, now));
          const newItems = unseenItems.filter((item) => !isObviouslyExpiredByDate(item, now));
          if (staleItems.length > 0) {
            console.log(`[event-discovery] bright source ${sourceUrl}: ${staleItems.length}/${unseenItems.length} item(s) obviously past-dated, skipped before curation`);
            for (const item of staleItems) {
              const { error: staleError } = await getSupabaseClient().from("rejected_candidates").upsert(
                {
                  source_url: item.sourceUrl,
                  title: item.title,
                  reason: `[FILTRO DE CÓDIGO: fecha obviamente pasada (${item.structuredEndDate ?? item.rawDateText}); no se envió a Haiku]`,
                  created_at: now.toISOString(),
                  location: item.location,
                  pipeline: "bright_source",
                  source_account: item.sourceAccount ?? null,
                },
                { onConflict: "source_url" },
              );
              if (staleError) {
                console.error(`[event-discovery] failed to record obviously-expired candidate "${item.title}": ${staleError.message}`);
              }
            }
          }
          // Third pre-curation filter — same real event, already on the
          // calendar via a different source (a national/multi-venue
          // aggregator re-reporting an institution's own exhibition). See
          // findPreCurationDuplicate's own doc comment for the matching
          // tiers reused and why it's scoped narrowly.
          const freshItems: BrightSourceItem[] = [];
          let crossSourceDupeCount = 0;
          for (const item of newItems) {
            const preCurationDuplicate = findPreCurationDuplicate(item, seenKeys);
            if (preCurationDuplicate) {
              crossSourceDupeCount++;
              await recordEventSighting(
                getSupabaseClient(),
                {
                  eventId: preCurationDuplicate.id,
                  sourceUrl: item.sourceUrl,
                  pipeline: "bright_source",
                  sourceAccount: item.sourceAccount ?? null,
                  stage: "pre_curation_duplicate",
                },
                now,
              );
            } else {
              freshItems.push(item);
            }
          }
          if (crossSourceDupeCount > 0) {
            console.log(`[event-discovery] bright source ${sourceUrl}: ${crossSourceDupeCount}/${newItems.length} item(s) already on the calendar via another source, skipped before curation`);
          }
          if (freshItems.length === 0) {
            console.log(`[event-discovery] bright source ${sourceUrl}: nothing new, skipping curation entirely`);
            continue;
          }
          // Real production bug, found 2026-07-28 (museodeancud.gob.cl): a
          // genuine exhibition got rejected because Haiku only ever saw its
          // title/dates/place, never the real description — this source's
          // LISTING page has no prose, only its detail page does, and that
          // was previously only fetched for already-approved candidates.
          // See enrichBrightSourceItemDetails' own doc comment.
          await enrichBrightSourceItemDetails(freshItems, pageFetchFn);
          // No MiniMax shadow here since 2026-10-02: it re-curated every
          // candidate of every source (~$0.35 a run, ~$3 a month) only to
          // log a comparison nothing acted on — the pilot had already
          // concluded MiniMax would not become the primary curator. Its
          // useful role is the safety net on events about to be inserted.
          ({ candidates, usage } = await curateBrightSourceItems(messagesClient, freshItems, monthLabel, {
            fixedLocation: result.source.fixedLocation,
          }));
          reviewItems = freshItems;
        } else {
          const block = buildBlock("Fuentes brillantes (no específicas a ninguna comuna)", [result.result]);
          ({ candidates, usage } = await curate(messagesClient, systemPrompt, block, { isBrightSource: true }));
        }
        await recordUsage({ purpose: "event_discovery", model: EVENT_DISCOVERY_MODEL, pipeline: "bright_source", usage });
        summary.cost.anthropicUsd += estimateCostUsd(EVENT_DISCOVERY_MODEL, usage);
        await enrichCandidates(candidates, pageFetchFn, now, regions);
        // MiniMax safety net on the events about to be INSERTED as new
        // (wouldInsertAsNew), after enrichment so the review set is decided
        // with the same data insertCandidates uses — see
        // instagram-discovery/run.ts for the same step. Never throws.
        if (safetyNetClient && reviewItems) {
          await applySafetyNet(
            safetyNetClient,
            candidates,
            reviewItems,
            (netClient, items) =>
              curateBrightSourceItems(netClient, items, monthLabel, {
                fixedLocation: result.source.fixedLocation,
                chunkSize: SAFETY_NET_CHUNK_SIZE,
              }),
            { pipeline: "bright_source", shouldReview: (c) => wouldInsertAsNew(c, seenKeys, now) },
          );
        }
        allCandidates.push(...candidates);
        // Model second look at what would be stored as new (lib/duplicate-check.ts).
        const llmDuplicates = await findLlmDuplicatesForInsert(messagesClient, candidates, regions, seenKeys, now, "bright_source");
        const { insertedCount, outcomes } = await insertCandidates(candidates, regions, seenKeys, now, "bright_source", rehostImageFn, { llmDuplicates });
        summary.eventGroups.push({ label: sourceUrl, candidates: candidates.map((c) => toCandidateSummary(c, outcomes.get(c), llmDuplicates.get(c))) });
        summary.candidates.insertedCount += insertedCount;
        console.log(`[event-discovery] bright source ${sourceUrl}: ${insertedCount} new approved event(s)`);
      } catch (err) {
        // Stack, not just message — a real production case (2026-07-23,
        // arteinformado.com: "Cannot read properties of null (reading
        // 'replace')") had no line number to go on afterward, since only
        // .message was ever logged.
        console.error(`[event-discovery] bright source ${sourceUrl}: pass failed, skipping: ${(err as Error).stack ?? (err as Error).message}`);
      }
    }
    await recordBrightSourcesFetched(
      dueBrightSources.map((s) => s.url),
      now,
    );
  }

  await persistNewBrightSources(allCandidates, now, excludeDomains);

  // Ancillary reporting only — by this point every unit/bright-source has
  // already been fully processed and saved, so a failure computing or
  // sending the summary must never surface as a failed run (this file has
  // no top-level error handling; an uncaught rejection here would mark an
  // otherwise fully-successful GitHub Action run as failed).
  try {
    summary.candidates.total = allCandidates.length;
    for (const c of allCandidates) {
      if (c.status === "approved") summary.candidates.approvedByCuration += 1;
      if (c.status === "rejected") summary.candidates.rejectedByCuration += 1;
      summary.candidates.byMediumType[c.mediumType] = (summary.candidates.byMediumType[c.mediumType] ?? 0) + 1;
      if (c.sensitivityTags.length > 0) summary.candidates.sensitivityTagged += 1;
    }
    summary.cost.tavilyUsd = summary.cost.tavilyCredits * TAVILY_COST_PER_CREDIT;
    summary.cost.totalUsd = summary.cost.anthropicUsd + summary.cost.tavilyUsd;
    summary.cost.monthToDateUsd = await getCurrentMonthSpend();
    summary.cost.monthlyBudgetUsd = await getConfigNumber("monthly_budget_usd");

    // Recorded BEFORE the email send — this must survive a real Resend
    // failure (RESEND_API_KEY not set today just no-ops, doesn't throw,
    // but a genuine API error shouldn't cost us the persisted summary
    // too, see recordRunSummary's own doc comment on why this exists).
    // Artists/venues registry (lib/catalog.ts): links this run's new events.
    await syncCatalogSafely("event-discovery");
    await recordRunSummary("event_discovery", summary.startedAt, summary.candidates, summary.eventGroups, summary.cost);
    // Individual per-pipeline email disabled 2026-08-26 — superseded by
    // the consolidated once-a-day digest (daily-digest/run.ts), which
    // reads this same recorded summary from discovery_run_summaries.
    // deps.sendRunSummaryEmailFn is kept for tests that still want to
    // assert on the built RunSummary's contents.
    await (deps.sendRunSummaryEmailFn ?? (async () => {}))(summary);
  } catch (err) {
    console.error(`[event-discovery] failed to build/send run-summary email: ${(err as Error).message}`);
  }
}
