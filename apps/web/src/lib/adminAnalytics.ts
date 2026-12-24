import { redirect } from "next/navigation";
import { auth, isAdminSession } from "@/lib/auth";
import type { CoverageMeasurement } from "@/lib/coverageHistory";

export interface AdminAnalyticsPayload {
  generatedAt: string;
  events: Array<{
    openingDate: string | null;
    runStart: string | null;
    runEnd: string | null;
    adminRegionName: string | null;
    pipeline: string | null;
    eventType: string | null;
    // 2026-10-25, Misión page. Optional for the same reason as the
    // fields at the bottom: a web deploy can land before the function's.
    venueId?: string | null;
    venueKind?: "institucional" | "municipal" | "independiente" | null;
  }>;
  outOfScopeSignals: Array<{
    createdAt: string;
    category: string;
    pipeline: string | null;
    adminRegionName: string | null;
  }>;
  pipelineComparison: Array<{
    pipeline: string;
    accepted: number;
    rejected: number;
    avgCostUsdPerEvent: number | null;
    totalCostUsd: number;
    approvalRate: number | null;
  }>;
  brightSources: Array<{
    url: string;
    lastFetchedAt: string | null;
    intervalDays: number | null;
    accepted: number;
    rejected: number;
    // Duplicate re-listings within `rejected` (heuristic over the
    // rejection text, see the Edge Function) — optional so a web deploy
    // that lands before the function redeploy still renders.
    rejectedDuplicates?: number;
    possiblyDead: boolean;
    category: "bright_source" | "headless" | "google_alerts";
  }>;
  instagramSources: Array<{
    username: string;
    lastFetchedAt: string | null;
    intervalDays: number | null;
    accepted: number;
    rejected: number;
    // Duplicate re-listings within `rejected` (heuristic over the
    // rejection text, see the Edge Function) — optional so a web deploy
    // that lands before the function redeploy still renders.
    rejectedDuplicates?: number;
    possiblyDead: boolean;
    isInactive: boolean;
    consecutiveZeroYieldAtCap: number;
  }>;
  anthropicCostByDay: Array<{ date: string; amountUsd: number }>;
  apifyCostByDay: Array<{ date: string; amountUsd: number }>;
  // "Cobertura" — last 90 days, one row per curator run, real outcome
  // funnel per run (see run-summary-store.ts). Real gap found
  // 2026-08-17: this data was already computed every run, it just fed a
  // summary email whose Resend half was never wired up.
  discoveryRunSummaries: Array<{
    entrypoint: "event_discovery" | "headless" | "instagram" | "google_alerts";
    startedAt: string;
    candidatesTotal: number;
    approvedByCuration: number;
    rejectedByCuration: number;
    insertedCount: number;
    replacedCount: number;
    duplicateSkippedCount: number;
    axisBlockedCount: number;
    expiredCount: number;
    insertFailedCount: number;
    costUsd: number;
  }>;
  // Instagram engagement (real question, 2026-08-24: is the deliberate
  // Monday "inauguraciones" repeat worth it, or too soon after Sunday's
  // own post?) — row-level, last 120 days, client buckets by
  // granularity same as everything else here. postType's old 3 values
  // are retired as of the 2026-08-31 redesign (single "agenda" carousel
  // now) but kept here so historical rows still type correctly.
  instagramPosts: Array<{
    mediaId: string;
    postType: "inauguracion" | "no_te_la_pierdas" | "destacada" | "agenda";
    weekStart: string;
    publishedAt: string;
    reach: number | null;
    saved: number | null;
    likeCount: number | null;
    commentsCount: number | null;
  }>;
  instagramAccountSnapshots: Array<{
    snapshotDate: string;
    followersCount: number;
    mediaCount: number;
  }>;
  // Shadow-mode model comparison pilot (Daniel, 2026-09-04): a free
  // OpenRouter model runs alongside the real Haiku curation call on the
  // same input, purely to measure agreement — see
  // apps/curator/src/lib/model-comparison.ts. Last 90 days, row-level.
  shadowCurationComparisons: Array<{
    createdAt: string;
    pipeline: "bright_source" | "instagram";
    label: string;
    model: string;
    realStatus: "approved" | "rejected" | "empty";
    shadowStatus: "approved" | "rejected" | "empty" | "error";
    agree: boolean;
    realTags: string[];
    shadowTags: string[];
    realReasoning: string;
    shadowReasoning: string;
    error: string | null;
  }>;
  // Señales de uso (Daniel, 2026-09-14) — see the Edge Function's own
  // comment. Optional on the type so a web deploy that lands before the
  // function redeploy renders the section as empty rather than crashing
  // (the two ship independently — a real incident shape, see
  // architecture.md's admin section).
  newsletterSubscribers?: Array<{
    createdAt: string;
    confirmedAt: string | null;
    unsubscribedAt: string | null;
  }>;
  submittedEvents?: Array<{
    createdAt: string;
    title: string;
    placeName: string | null;
    adminRegionName: string | null;
    removedAt: string | null;
  }>;
  // Intent clicks (web_events), last 90 days — Misión page, 2026-10-25.
  webEvents?: Array<{
    createdAt: string;
    event: string;
    country: string | null;
    referrerHost: string | null;
  }>;
  // Venue catalog for /admin/espacios, 2026-10-25 — every venue, with
  // its live-event count and latest opening.
  venues?: AdminVenue[];
  // system_config.monthly_budget_usd (Anthropic ceiling), /admin/maquina.
  monthlyBudgetUsd?: number | null;
  // Monthly coverage measurement, newest first — Misión page, 2026-12-20.
  coverageMeasurements?: CoverageMeasurement[];
}

export interface AdminVenue {
  id: string;
  name: string;
  comuna: string | null;
  adminRegionName: string | null;
  instagramHandle: string | null;
  kind: "institucional" | "municipal" | "independiente" | null;
  followsCaldearteAt: string | null;
  newsletterSubscribedAt: string | null;
  liveEvents: number;
  lastOpening: string | null;
}

// Shared by every /admin/* page — same auth gate + fetch, extracted
// 2026-08-16 when the cost history chart moved to its own /admin/costos
// route so both pages didn't duplicate this boilerplate. Deliberately
// server-only (redirect(), env vars, the shared x-admin-secret) — never
// import this from a client component.
export async function requireAdminSession(): Promise<void> {
  const session = await auth();
  if (!isAdminSession(session)) {
    redirect("/login");
  }
}

export async function fetchAdminAnalytics(): Promise<AdminAnalyticsPayload | { error: string }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const adminSecret = process.env.ADMIN_ACTIONS_SECRET;
  if (!supabaseUrl || !adminSecret) {
    return { error: "NEXT_PUBLIC_SUPABASE_URL o ADMIN_ACTIONS_SECRET no configurados." };
  }

  const res = await fetch(`${supabaseUrl}/functions/v1/admin-analytics`, {
    headers: { "x-admin-secret": adminSecret },
    cache: "no-store",
  });

  if (!res.ok) {
    return { error: `admin-analytics respondió ${res.status}.` };
  }

  return (await res.json()) as AdminAnalyticsPayload;
}
