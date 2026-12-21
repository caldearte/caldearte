// Monthly coverage measurement: of the exhibitions the regional press says
// opened, how many did we have? First done by hand 2026-12-20 (20 of 36,
// 56%); it is one of the gates for opening a second country, and what it
// lists as missing is where the next sources come from. Read-only on
// events: it adds and changes none.
import { Resend } from "resend";
import { normalizeLocation } from "@caldearte/event-matching";
import { INSTAGRAM_ACCOUNTS } from "../lib/instagram-accounts.js";
import { getSupabaseClient } from "../lib/supabase-client.js";
import { RUN_SUMMARY_RECIPIENT } from "../lib/notify.js";
import { estimateCostUsd } from "../lib/pricing.js";
import { getConfigNumber, getCurrentMonthSpend, recordUsage } from "../lib/usage-tracking.js";
import { extractExhibitions, MODEL, type MessagesClient } from "./extract.js";
import { dedupeExhibitions, isNewVenue, matchExhibition, type OurEvent, type OurRejection } from "./match.js";
import { PRESS_SOURCES } from "./press-sources.js";
import { fetchPressPosts } from "./press.js";
import { buildHtml, buildRow, buildSubject, buildText, type CoverageReport } from "./report.js";

const DAY_MS = 86_400_000;
const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);

export interface Window {
  month: string;
  start: string; // first day, inclusive
  end: string; // first day of the next month, exclusive
}

// "YYYY-MM", or the month before `now` when not given.
export function monthWindow(now: Date, month?: string): Window {
  const m = month || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new Error(`Mes inválido: "${m}" (se espera YYYY-MM)`);
  const [y, mm] = m.split("-").map(Number);
  return { month: m, start: `${m}-01`, end: new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 10) };
}

// PostgREST silently truncates at 1,000 rows (2026-10-07).
async function loadAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(`Failed to read from Supabase: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}

export async function run(now = new Date()): Promise<void> {
  const window = monthWindow(now, process.env.COVERAGE_MONTH);
  const supabase = getSupabaseClient();

  const [spend, budget] = await Promise.all([getCurrentMonthSpend(), getConfigNumber("monthly_budget_usd")]);
  if (spend >= budget) {
    console.warn("[coverage] monthly budget already exceeded, skipping.");
    return;
  }

  // Openings get announced before the month starts and reviewed after it ends.
  const results = await Promise.all(
    PRESS_SOURCES.map(async (source) => ({ host: source.host, ...(await fetchPressPosts(source, addDays(window.start, -10), addDays(window.end, 7))) })),
  );
  const posts = results.flatMap((r) => r.posts);
  const hostErrors = results.flatMap((r) => (r.error ? [{ host: r.host, error: r.error }] : []));
  console.log(`[coverage] ${window.month}: ${posts.length} article(s) from ${results.length - hostErrors.length}/${results.length} outlet(s).`);

  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  let costUsd = 0;
  const extracted = await extractExhibitions(new Anthropic() as unknown as MessagesClient, posts, async (u) => {
    const usage = {
      inputTokens: u.input_tokens,
      outputTokens: u.output_tokens,
      cacheCreationInputTokens: u.cache_creation_input_tokens ?? 0,
      cacheReadInputTokens: u.cache_read_input_tokens ?? 0,
    };
    costUsd += estimateCostUsd(MODEL, usage);
    await recordUsage({ purpose: "coverage_measure", model: MODEL, pipeline: null, usage }).catch((err) =>
      console.warn(`[coverage] ${(err as Error).message}`),
    );
  });
  const exhibitions = dedupeExhibitions(extracted.exhibitions.filter((e) => e.openingDate >= window.start && e.openingDate < window.end));

  const since = addDays(window.start, -120);
  const [events, rejected, regions, venues] = await Promise.all([
    loadAll((a, b) =>
      supabase
        .from("events")
        .select("title, place_name, freeform_location, artist, description, opening_datetime, run_start_date, removed_at")
        .eq("curation_status", "approved")
        .gte("created_at", since)
        .order("id")
        .range(a, b),
    ),
    loadAll((a, b) => supabase.from("rejected_candidates").select("title, reason, source_account, location").gte("created_at", since).order("id").range(a, b)),
    loadAll((a, b) => supabase.from("regions").select("name, admin_region_name").order("id").range(a, b)),
    loadAll((a, b) => supabase.from("venues").select("name, comuna").order("id").range(a, b)),
  ]);
  const ours: OurEvent[] = events.map((e) => ({
    title: e.title,
    placeName: e.place_name,
    comuna: e.freeform_location,
    text: [e.title, e.artist, e.description].filter(Boolean).join(" "),
    date: e.opening_datetime?.slice(0, 10) ?? e.run_start_date,
    removed: e.removed_at !== null,
  }));
  const rejections: OurRejection[] = rejected.map((r) => ({ title: r.title ?? "", comuna: r.location, reason: r.reason ?? "", sourceAccount: r.source_account }));

  const accounts = new Set(INSTAGRAM_ACCOUNTS.map((a) => a.username.toLowerCase()));

  const report: CoverageReport = {
    month: window.month,
    measured: exhibitions.map((exhibition) => ({ exhibition, outcome: matchExhibition(exhibition, ours, rejections), newVenue: isNewVenue(exhibition, venues, accounts) })),
    adminRegionByComuna: new Map(regions.map((r) => [normalizeLocation(r.name), r.admin_region_name ?? ""])),
    articlesRead: posts.length,
    failedPosts: extracted.failedPosts,
    hostErrors,
    costUsd,
  };
  console.log(`${buildSubject(report)}\n\n${buildText(report)}`);

  // Nothing read means the measurement failed, not that coverage is unknown
  // for the month: fail so the run shows red instead of mailing "0 de 0".
  if (posts.length === 0 || extracted.failedPosts === posts.length) throw new Error("[coverage] no article could be read");

  // Before the email, so a failed send doesn't lose the month.
  const { error: saveError } = await supabase
    .from("coverage_measurements")
    .upsert({ ...buildRow(report), measured_at: now.toISOString() }, { onConflict: "month" });
  if (saveError) throw new Error(`[coverage] failed to save the measurement: ${saveError.message}`);

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("[coverage] RESEND_API_KEY not set, report not emailed.");
    return;
  }
  const { error } = await new Resend(apiKey).emails.send({
    from: "Caldearte <contacto@caldearte.com>",
    to: RUN_SUMMARY_RECIPIENT,
    subject: buildSubject(report),
    text: buildText(report),
    html: buildHtml(report),
  });
  if (error) throw new Error(`[coverage] email failed: ${error.message}`);
}
