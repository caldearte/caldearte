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

// Links come from third-party news sites: only plain web links are rendered.
export function safeLink(link: string): string | null {
  return /^https?:\/\//i.test(link) ? link : null;
}
