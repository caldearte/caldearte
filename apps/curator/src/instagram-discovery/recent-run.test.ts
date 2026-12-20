import { test } from "node:test";
import assert from "node:assert/strict";
import { hasRecentInstagramRun } from "./recent-run.js";

const now = new Date("2026-12-22T15:17:00.000Z");

function client(rows: { started_at: string; raw_summary: unknown }[], error: Error | null = null) {
  let data = rows;
  const builder = {
    select: () => builder,
    eq: () => builder,
    gte: (_column: string, since: string) => {
      data = data.filter((r) => r.started_at >= since);
      return builder;
    },
    then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : data, error }),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double
  return { from: () => builder } as any;
}

test("hasRecentInstagramRun: today's search counts, yesterday's 11:00 one doesn't", async () => {
  assert.equal(await hasRecentInstagramRun(client([{ started_at: "2026-12-22T14:01:00.000Z", raw_summary: { apifyError: null } }]), now), true);
  assert.equal(await hasRecentInstagramRun(client([{ started_at: "2026-12-21T14:01:00.000Z", raw_summary: {} }]), now), false);
});

test("hasRecentInstagramRun: a failed search or an unreadable table lets the fallback run", async () => {
  assert.equal(await hasRecentInstagramRun(client([{ started_at: "2026-12-22T14:01:00.000Z", raw_summary: { apifyError: "401" } }]), now), false);
  assert.equal(await hasRecentInstagramRun(client([], new Error("down")), now), false);
});
