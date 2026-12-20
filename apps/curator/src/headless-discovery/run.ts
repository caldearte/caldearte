// Separate, deferred orchestrator for bright sources that need a real
// browser to read at all (MAVI UC today — see lib/mavi-headless.ts for
// why). Deliberately its OWN process/workflow, not folded into
// event-discovery/run.ts: the main weekly run already sits close to
// GitHub Actions' 6-hour job ceiling across 346 comunas (docs/
// region-discovery.md), and a headless browser launch + page render is
// several seconds versus sub-second for a plain fetch() — mixing the two
// risks that budget for a source most runs won't even need to re-fetch
// (bright_source_fetch_state's existing 7-day per-source cadence, reused
// as-is here). Isolating it in its own workflow also means a Playwright
// failure (a new, more fragile dependency than anything else in this
// pipeline) can never fail the main run.
//
// Reuses event-discovery/run.ts's curation/insertion pipeline completely
// unchanged (same curateBrightSourceItems, same
// nullifyOpeningDatetimeForKnownSources safety net, same insertCandidates
// dedup) — the only new thing here is HOW the source content gets fetched,
// not how it gets curated. MAVI is a single physical museum (confirmed
// 2026-07-24 against a real captured API response, mavi-headless.test.ts's
// own fixture: `place.name` is always "Museo de Artes Visuales MAVI UC")
// so, like the other single-venue bright sources, its location is
// deterministic — Haiku only judges scope/content, never re-derives where
// the museum is.
import Anthropic from "@anthropic-ai/sdk";
import { recordUsage, getConfigNumber, getCurrentMonthSpend } from "../lib/usage-tracking.js";
import { estimateCostUsd } from "../lib/pricing.js";
import { enrichCandidates, enrichBrightSourceItemDetails, type FetchLike as PageFetchLike } from "../lib/page-fetch.js";
import { fetchMaviActivities, type MaviActivity } from "../lib/mavi-headless.js";
import { sendHeadlessRunSummaryEmail, type HeadlessRunSummary } from "../lib/notify.js";
import { recordRunSummary } from "../lib/run-summary-store.js";
import { getSupabaseClient } from "../lib/supabase-client.js";
import { recordSourceFetches } from "../lib/source-fetch-log.js";
import { curateBrightSourceItems, currentMonthLabel, EVENT_DISCOVERY_MODEL, type MessagesClient } from "../event-discovery/discover.js";
import type { BrightSourceItem } from "../event-discovery/extractors.js";
import {
  findLlmDuplicatesForInsert,
  insertCandidates,
  loadAllRegions,
  loadExistingKeys,
  loadRecentlyRejectedSourceUrls,
  recordBrightSourcesFetched,
  toCandidateSummary,
} from "../event-discovery/run.js";
import { syncCatalogSafely } from "../lib/catalog.js";

// The listing page itself is the identity tracked in
// bright_source_fetch_state — same table/cadence mechanism the main run's
// bright sources already use (see lib/mavi-headless.ts's own doc comment
// for why THIS URL specifically can't be fetched any other way).
const MAVI_SOURCE_URL = "https://mavi.uc.cl/exposiciones-actuales/";
const MAVI_FIXED_LOCATION = { location: "Santiago", placeName: "Museo de Artes Visuales MAVI UC" };

function maviActivityToBrightSourceItem(activity: MaviActivity): BrightSourceItem {
  return {
    title: activity.title,
    sourceUrl: activity.detailUrl,
    imageUrl: activity.imageUrl,
    description: activity.content,
    locationHint: null, // fixedLocation below — MAVI is always the same museum
    rawDateText: activity.content,
    structuredStartDate: null, // MAVI's API never gives structured dates, see lib/mavi-headless.ts
    structuredEndDate: null,
    location: null, // fixedLocation above — MAVI is always the same museum
    placeName: null,
  };
}

export interface HeadlessRunDeps {
  messagesClient?: MessagesClient;
  fetchMaviActivitiesFn?: typeof fetchMaviActivities;
  pageFetchFn?: PageFetchLike;
  sendHeadlessRunSummaryEmailFn?: typeof sendHeadlessRunSummaryEmail;
  now?: Date;
}

export async function run(deps: HeadlessRunDeps = {}): Promise<void> {
  const now = deps.now ?? new Date();
  const messagesClient: MessagesClient = deps.messagesClient ?? new Anthropic();
  const fetchMaviActivitiesFn = deps.fetchMaviActivitiesFn ?? fetchMaviActivities;
  const pageFetchFn = deps.pageFetchFn ?? fetch;

  // No cadence gate, 2026-08-24 — this workflow only ever runs on its
  // own weekly cron anyway, so isSourceDue's old 7-day check was always
  // ~true by the time it fired; removed for the same reason it was
  // removed from event-discovery/run.ts's bright-source loop (see that
  // file's own 2026-08-24 doc comment): the real cost driver (Haiku only
  // seeing genuinely new items) is already handled by the sourceUrl
  // dedup below, independent of fetch frequency.
  const summary: HeadlessRunSummary = {
    startedAt: now,
    sourcesFetched: [MAVI_SOURCE_URL],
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

  const activities = await fetchMaviActivitiesFn();
  console.log(`[headless-discovery] fetched ${activities.length} MAVI activity(ies)`);

  if (activities.length > 0) {
    // Only when something came back (a failed fetch throws before this): an
    // empty listing is more likely a changed API than a museum with no shows.
    await recordSourceFetches(
      getSupabaseClient(),
      [{ pipeline: "headless", sourceKey: MAVI_SOURCE_URL, location: MAVI_FIXED_LOCATION.location, itemsCount: activities.length }],
      now,
    );
    const items = activities.map(maviActivityToBrightSourceItem);

    // Pre-curation dedup, same mechanism as event-discovery/run.ts's
    // bright-source loop (docs/region-discovery.md) — skip anything
    // already approved (ever) or rejected (within the rolling window)
    // before it ever reaches Haiku.
    const seenKeys = await loadExistingKeys();
    const rejectedSourceUrls = await loadRecentlyRejectedSourceUrls(now);
    const excludedSourceUrls = new Set([...seenKeys.sourceUrls.keys(), ...rejectedSourceUrls]);
    const newItems = items.filter((item) => !excludedSourceUrls.has(item.sourceUrl));
    const skipped = items.length - newItems.length;
    if (skipped > 0) {
      console.log(`[headless-discovery] ${MAVI_SOURCE_URL}: ${skipped}/${items.length} item(s) already seen, skipped before curation`);
    }

    if (newItems.length > 0) {
      // Same pre-curation description recovery as event-discovery/run.ts's
      // bright-source loop — a no-op here in practice (MAVI's description
      // always comes from activity.content already), kept for consistency
      // in case that ever changes.
      await enrichBrightSourceItemDetails(newItems, pageFetchFn);
      const { candidates, usage } = await curateBrightSourceItems(messagesClient, newItems, currentMonthLabel(now), {
        fixedLocation: MAVI_FIXED_LOCATION,
      });

      await recordUsage({ purpose: "event_discovery", model: EVENT_DISCOVERY_MODEL, pipeline: "headless", usage });
      summary.cost.anthropicUsd = estimateCostUsd(EVENT_DISCOVERY_MODEL, usage);
      summary.cost.totalUsd = summary.cost.anthropicUsd;

      const regions = await loadAllRegions();
      await enrichCandidates(candidates, pageFetchFn, now, regions);

      // Model second look at what would be stored as new (lib/duplicate-check.ts).
      const llmDuplicates = await findLlmDuplicatesForInsert(messagesClient, candidates, regions, seenKeys, now, "headless");
      const { insertedCount, outcomes } = await insertCandidates(candidates, regions, seenKeys, now, "headless", undefined, { llmDuplicates });

      summary.candidates.total = candidates.length;
      summary.candidates.insertedCount = insertedCount;
      summary.eventGroups.push({ label: MAVI_SOURCE_URL, candidates: candidates.map((c) => toCandidateSummary(c, outcomes.get(c), llmDuplicates.get(c))) });
      for (const c of candidates) {
        if (c.status === "approved") summary.candidates.approvedByCuration += 1;
        if (c.status === "rejected") summary.candidates.rejectedByCuration += 1;
        summary.candidates.byMediumType[c.mediumType] = (summary.candidates.byMediumType[c.mediumType] ?? 0) + 1;
        if (c.sensitivityTags.length > 0) summary.candidates.sensitivityTagged += 1;
      }
      console.log(`[headless-discovery] ${insertedCount} new approved event(s) inserted`);
    } else {
      console.log(`[headless-discovery] ${MAVI_SOURCE_URL}: nothing new, skipping curation entirely`);
    }
  }

  await recordBrightSourcesFetched([MAVI_SOURCE_URL], now);

  try {
    summary.cost.monthToDateUsd = await getCurrentMonthSpend();
    summary.cost.monthlyBudgetUsd = await getConfigNumber("monthly_budget_usd");
  } catch (err) {
    // Ancillary reporting only — every event is already fully saved by
    // this point, same posture as event-discovery/run.ts's own summary
    // try/catch.
    console.error(`[headless-discovery] failed to compute month-to-date spend for the summary email: ${(err as Error).message}`);
  }

  // Artists/venues registry (lib/catalog.ts): links this run's new events.
  await syncCatalogSafely("headless-discovery");
  await recordRunSummary("headless", summary.startedAt, summary.candidates, summary.eventGroups, summary.cost);
  // Individual per-pipeline email disabled 2026-08-26 — superseded by
  // the consolidated once-a-day digest (daily-digest/run.ts).
  // deps.sendHeadlessRunSummaryEmailFn is kept for tests that still want
  // to assert on the built HeadlessRunSummary's contents.
  await (deps.sendHeadlessRunSummaryEmailFn ?? (async () => {}))(summary);
}
