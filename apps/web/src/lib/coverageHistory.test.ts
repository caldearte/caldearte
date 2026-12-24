import { test } from "node:test";
import assert from "node:assert/strict";
import { coverageRows, safeLink, venueLeads, type CoverageMeasurement, type CoverageShow } from "./coverageHistory";

const show = (status: CoverageShow["status"]): CoverageShow => ({ title: status, venue: null, comuna: null, openingDate: "2026-11-02", link: "https://x.cl", status, note: null, instagram: null, newVenue: false });
const measurement = (month: string, found: number, total: number, shows: CoverageShow[] = []): CoverageMeasurement => ({ month, found, total, maybe: 0, zones: [], shows, measuredAt: "2026-12-08T12:47:00Z" });

test("coverageRows orders newest first and compares with the previous measured month", () => {
  const rows = coverageRows([measurement("2026-11", 16, 30), measurement("2026-12", 12, 20)]);
  assert.deepEqual(rows.map((r) => [r.month, r.pct, r.deltaPts]), [["2026-12", 60, 7], ["2026-11", 53, null]]);
  assert.match(rows[1].monthLabel, /^Noviembre/);
});

test("coverageRows lists only what we didn't have, missing first; an empty month has no percentage", () => {
  const [row] = coverageRows([measurement("2026-11", 0, 0, [show("found"), show("rejected"), show("maybe"), show("removed"), show("missing")])]);
  assert.deepEqual(row.notFound.map((s) => s.status), ["missing", "maybe", "rejected"]);
  assert.equal(row.pct, null);
});

test("safeLink drops anything that isn't a web link", () => {
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink("https://x.cl/nota"), "https://x.cl/nota");
});

test("venueLeads groups misses by venue across months and drops venues we already have", () => {
  const miss = (title: string, venue: string, comuna: string): CoverageShow => ({ ...show("missing"), title, venue, comuna, newVenue: true });
  const leads = venueLeads(
    [
      measurement("2026-11", 0, 2, [miss("A", "Galería Garbo", "Las Condes"), miss("B", "Sala Aurora", "Lota")]),
      measurement("2026-12", 0, 2, [miss("C", "Sala Aurora", "Lota"), miss("D", "Centro Bosque Nativo", "Puerto Varas"), show("missing")]),
    ],
    [{ name: "Bosque Nativo", comuna: "Puerto Varas" }],
  );
  assert.deepEqual(leads.map((l) => [l.venue, l.shows.map((s) => s.title)]), [["Sala Aurora", ["C", "B"]], ["Galería Garbo", ["A"]]]);
});
