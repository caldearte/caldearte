import { normalizeLocation, shareName } from "@caldearte/event-matching";

// "¿Cuántas de las exposiciones que publicó la prensa teníamos?", month by
// month. Measured by apps/curator/src/coverage-measure on the 8th.

// Same goal as the curator's COVERAGE_GOAL: Daniel's gate for a second
// country (2026-12-20).
export const COVERAGE_GOAL_PCT = 80;

export interface CoverageShow {
  title: string;
  venue: string | null;
  comuna: string | null;
  openingDate: string;
  link: string;
  status: "found" | "removed" | "rejected" | "maybe" | "missing";
  note: string | null;
  instagram: string | null;
  newVenue: boolean; // when measured, a venue we had nothing from
}

export interface CoverageMeasurement {
  month: string; // YYYY-MM
  found: number;
  total: number;
  maybe: number;
  zones: Array<{ zone: string; found: number; total: number }>;
  shows: CoverageShow[];
  measuredAt: string;
}

export interface CoverageRow extends CoverageMeasurement {
  monthLabel: string;
  pct: number | null;
  // Points against the previous measured month, null for the first one.
  deltaPts: number | null;
  notFound: CoverageShow[]; // missing first, then doubtful, then rejected
}

const pctOf = (m: { found: number; total: number }) => (m.total > 0 ? Math.round((100 * m.found) / m.total) : null);
const NOT_FOUND_ORDER = ["missing", "maybe", "rejected"];

export function monthLabel(month: string): string {
  const label = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Newest month first.
export function coverageRows(measurements: CoverageMeasurement[]): CoverageRow[] {
  const sorted = [...measurements].sort((a, b) => b.month.localeCompare(a.month));
  return sorted.map((m, i) => {
    const pct = pctOf(m);
    const before = sorted[i + 1] ? pctOf(sorted[i + 1]) : null;
    return {
      ...m,
      monthLabel: monthLabel(m.month),
      pct,
      deltaPts: pct !== null && before !== null ? pct - before : null,
      notFound: m.shows
        .filter((s) => NOT_FOUND_ORDER.includes(s.status))
        .sort((a, b) => NOT_FOUND_ORDER.indexOf(a.status) - NOT_FOUND_ORDER.indexOf(b.status)),
    };
  });
}

export interface VenueLead {
  venue: string;
  comuna: string | null;
  instagram: string | null;
  shows: Array<{ title: string; month: string; link: string }>;
}

// Venues we don't follow, across every measured month: the to-do list for
// new sources, most misses first. One leaves by itself once it has an event
// with us (it is then in the venue catalog).
export function venueLeads(measurements: CoverageMeasurement[], venues: Array<{ name: string; comuna: string | null }>): VenueLead[] {
  const same = (a: { venue: string; comuna: string | null }, name: string, comuna: string | null) =>
    (!a.comuna || !comuna || normalizeLocation(a.comuna) === normalizeLocation(comuna)) && shareName(a.venue, name, a.comuna ?? comuna);
  const leads: VenueLead[] = [];
  for (const m of [...measurements].sort((a, b) => b.month.localeCompare(a.month))) {
    for (const s of m.shows) {
      if (s.status !== "missing" || !s.newVenue || !s.venue) continue;
      const lead = { venue: s.venue, comuna: s.comuna };
      if (venues.some((v) => same(lead, v.name, v.comuna))) continue;
      const show = { title: s.title, month: m.month, link: s.link };
      const known = leads.find((l) => same(lead, l.venue, l.comuna));
      if (known) {
        known.shows.push(show);
        known.instagram ??= s.instagram;
      } else leads.push({ ...lead, instagram: s.instagram, shows: [show] });
    }
  }
  return leads.sort((a, b) => b.shows.length - a.shows.length);
}

// Links come from third-party news sites: only plain web links are rendered.
export function safeLink(link: string): string | null {
  return /^https?:\/\//i.test(link) ? link : null;
}
