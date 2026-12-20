// GitHub's own schedule is only the fallback for Supabase's clock
// (migration 20261220150000), and it arrives up to 22 h late. Every search
// is billed by Apify even for accounts with nothing new, so the fallback
// skips when a good search already started within this many hours. 23 and not
// 24: yesterday's 11:00 run must never hide today's missing one.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@caldearte/shared-types";

const RECENT_RUN_HOURS = 23;

export async function hasRecentInstagramRun(client: SupabaseClient<Database>, now: Date): Promise<boolean> {
  const { data, error } = await client
    .from("discovery_run_summaries")
    .select("raw_summary")
    .eq("entrypoint", "instagram")
    .gte("started_at", new Date(now.getTime() - RECENT_RUN_HOURS * 3600_000).toISOString());
  // Better a repeated search than a missed day.
  if (error) {
    console.error(`[instagram-discovery] failed to check for a recent run, searching anyway: ${error.message}`);
    return false;
  }
  // A run whose Apify calls failed doesn't count: the fallback is its retry.
  return (data ?? []).some((r) => !(r.raw_summary as { apifyError?: string | null } | null)?.apifyError);
}
