import { shareName } from "@caldearte/event-matching";
import { escapeHtml } from "../lib/notify.js";
import { zoneOf, type Measured, type Zone } from "./match.js";

// The gate Daniel approved 2026-12-20 for opening a second country.
export const COVERAGE_GOAL = 0.8;
const ZONES: Zone[] = ["Santiago (RM)", "Valparaíso", "Resto de Chile", "Sin comuna"];

export interface CoverageReport {
  month: string; // YYYY-MM
  measured: Measured[];
  adminRegionByComuna: Map<string, string>;
  articlesRead: number;
  failedPosts: number;
  hostErrors: Array<{ host: string; error: string }>;
  costUsd: number;
}

const pct = (n: number, d: number) => (d === 0 ? "sin datos" : `${Math.round((100 * n) / d)}%`);
const isFound = (m: Measured) => m.outcome.status === "found";
// What we took down on purpose is neither a hit nor a miss.
const counted = (r: CoverageReport) => r.measured.filter((m) => m.outcome.status !== "removed");

export function buildSubject(r: CoverageReport): string {
  const found = r.measured.filter(isFound).length;
  return `Cobertura ${r.month}: ${found} de ${counted(r).length} (${pct(found, counted(r).length)})`;
}

// The row stored in coverage_measurements, for the admin's month-by-month
// history. Same counting rules as the email.
export function buildRow(r: CoverageReport) {
  const rows = counted(r);
  return {
    month: r.month,
    found: rows.filter(isFound).length,
    total: rows.length,
    maybe: rows.filter((m) => m.outcome.status === "maybe").length,
    zones: ZONES.flatMap((zone) => {
      const inZone = rows.filter((m) => zoneOf(m.exhibition.comuna, r.adminRegionByComuna) === zone);
      return inZone.length > 0 ? [{ zone, found: inZone.filter(isFound).length, total: inZone.length }] : [];
    }),
    shows: r.measured.map(({ exhibition: e, outcome, newVenue }) => ({
      title: e.title,
      venue: e.venue,
      comuna: e.comuna,
      openingDate: e.openingDate,
      link: e.link,
      status: outcome.status,
      instagram: e.instagram,
      newVenue,
      note: outcome.status === "rejected" ? outcome.reason.slice(0, 200) : outcome.status === "maybe" ? outcome.event : null,
    })),
    articles_read: r.articlesRead,
    cost_usd: r.costUsd,
  };
}

function line(m: Measured): string {
  const e = m.exhibition;
  return `${e.title} — ${[e.venue, e.comuna].filter(Boolean).join(", ") || "lugar sin precisar"} (${e.openingDate})`;
}

export interface VenueLead {
  venue: string;
  comuna: string | null;
  instagram: string | null;
  shows: string[];
  link: string;
}

// Venues behind the misses that we don't follow at all: where the next
// sources come from. Most misses first.
export function venueLeads(r: CoverageReport): VenueLead[] {
  const leads: VenueLead[] = [];
  for (const { exhibition: e, outcome, newVenue } of r.measured) {
    if (outcome.status !== "missing" || !newVenue || !e.venue) continue;
    const known = leads.find((l) => shareName(l.venue, e.venue, e.comuna ?? l.comuna) && (l.comuna ?? e.comuna) === (e.comuna ?? l.comuna));
    if (known) {
      known.shows.push(e.title);
      known.instagram ??= e.instagram;
    } else leads.push({ venue: e.venue, comuna: e.comuna, instagram: e.instagram, shows: [e.title], link: e.link });
  }
  return leads.sort((a, b) => b.shows.length - a.shows.length);
}

interface Section {
  heading: string;
  items: Array<{ text: string; note?: string; link?: string }>;
}

function sections(r: CoverageReport): Section[] {
  const by = (status: string) => r.measured.filter((m) => m.outcome.status === status);
  const all: Section[] = [
    {
      heading: "Espacios que no seguimos (posibles fuentes nuevas)",
      items: venueLeads(r).map((l) => ({
        text: [l.venue, l.comuna].filter(Boolean).join(", ") + (l.instagram ? ` (@${l.instagram})` : ""),
        note: l.shows.join("; "),
        link: l.link,
      })),
    },
    {
      heading: "No nos llegaron",
      items: by("missing").map((m) => ({ text: line(m), link: m.exhibition.link })),
    },
    {
      heading: "Nos llegaron y se descartaron (revisar si el filtro acertó)",
      items: by("rejected").map((m) => ({
        text: line(m),
        note: m.outcome.status === "rejected" ? `${m.outcome.sourceAccount ? `@${m.outcome.sourceAccount}: ` : ""}${m.outcome.reason.slice(0, 200)}` : undefined,
        link: m.exhibition.link,
      })),
    },
    {
      heading: "Dudosas: mismo lugar y fecha, otro título",
      items: by("maybe").map((m) => ({ text: line(m), note: m.outcome.status === "maybe" ? `Tenemos: ${m.outcome.event}` : undefined, link: m.exhibition.link })),
    },
    { heading: "Las sacamos nosotros (no cuentan)", items: by("removed").map((m) => ({ text: line(m) })) },
    { heading: "Las teníamos", items: by("found").map((m) => ({ text: line(m) })) },
  ];
  return all.filter((s) => s.items.length > 0);
}

function summaryLines(r: CoverageReport): string[] {
  const found = r.measured.filter(isFound).length;
  const total = counted(r).length;
  const maybe = r.measured.filter((m) => m.outcome.status === "maybe").length;
  const lines = [
    `Teníamos ${found} de ${total} exposiciones que la prensa publicó: ${pct(found, total)}. La meta es ${Math.round(COVERAGE_GOAL * 100)}%${total > 0 ? (found / total >= COVERAGE_GOAL ? ": cumplida." : ": no cumplida.") : "."}`,
    ...(maybe > 0 ? [`Contando también las dudosas (${maybe}): ${pct(found + maybe, total)}.`] : []),
    ...ZONES.flatMap((zone) => {
      const inZone = counted(r).filter((m) => zoneOf(m.exhibition.comuna, r.adminRegionByComuna) === zone);
      const ok = inZone.filter(isFound).length;
      return inZone.length > 0 ? [`${zone}: ${ok} de ${inZone.length} (${pct(ok, inZone.length)})`] : [];
    }),
  ];
  return lines;
}

function footnotes(r: CoverageReport): string[] {
  const notes = [
    `${r.articlesRead} noticias leídas. Es una muestra chica y depende de qué cubre cada diario: sirve para ver la tendencia, no el decimal.`,
    `Costo: US$${r.costUsd.toFixed(3)}.`,
  ];
  if (r.failedPosts > 0) notes.push(`${r.failedPosts} noticias no se pudieron procesar.`);
  if (r.hostErrors.length > 0) notes.push(`Medios con problemas: ${r.hostErrors.map((h) => `${h.host} (${h.error})`).join(", ")}.`);
  return notes;
}

export function buildText(r: CoverageReport): string {
  return [
    ...summaryLines(r),
    ...sections(r).flatMap((s) => ["", `${s.heading} (${s.items.length})`, ...s.items.flatMap((i) => [`- ${i.text}`, ...(i.note ? [`  ${i.note}`] : []), ...(i.link ? [`  ${i.link}`] : [])])]),
    "",
    ...footnotes(r),
  ].join("\n");
}

export function buildHtml(r: CoverageReport): string {
  const [headline, ...zones] = summaryLines(r);
  const list = (s: Section) =>
    `<h3>${escapeHtml(s.heading)} (${s.items.length})</h3><ul>${s.items
      .map((i) => {
        // Links come from a third-party API: only plain web links are rendered.
        const link = i.link && /^https?:\/\//.test(i.link) ? ` <a href="${escapeHtml(i.link)}">noticia</a>` : "";
        return `<li>${escapeHtml(i.text)}${link}${i.note ? `<br><small>${escapeHtml(i.note)}</small>` : ""}</li>`;
      })
      .join("")}</ul>`;
  return `<div style="font-family:sans-serif;max-width:640px"><p><strong>${escapeHtml(headline)}</strong></p><ul>${zones.map((z) => `<li>${escapeHtml(z)}</li>`).join("")}</ul>${sections(r).map(list).join("")}<p><small>${footnotes(r).map(escapeHtml).join("<br>")}</small></p></div>`;
}
