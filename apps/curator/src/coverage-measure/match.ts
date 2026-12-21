import { coreTitleKey, isLikelySameTitle, isTitleSubsetOfOther, normalizeLocation, shareName } from "@caldearte/event-matching";
import type { PressExhibition } from "./extract.js";

export interface OurEvent {
  title: string;
  placeName: string | null;
  comuna: string | null;
  // Title, artist and description together, for the artist-name check.
  text: string;
  date: string | null; // opening or run start, YYYY-MM-DD
  removed: boolean; // taken down by hand
}

export interface OurRejection {
  title: string;
  comuna: string | null;
  reason: string;
  sourceAccount: string | null;
}

export type Outcome =
  | { status: "found"; event: string }
  // We had it and took it down on purpose: left out of the percentage.
  | { status: "removed"; event: string }
  | { status: "rejected"; reason: string; sourceAccount: string | null }
  // Same venue, close date, different title: a person decides.
  | { status: "maybe"; event: string }
  | { status: "missing" };

export interface Measured {
  exhibition: PressExhibition;
  outcome: Outcome;
  // The venue has never given us an event and isn't a registered source:
  // a lead for a new one.
  newVenue: boolean;
}

export interface KnownVenue {
  name: string;
  comuna: string | null;
}

export function isNewVenue(ex: PressExhibition, venues: KnownVenue[], registeredAccounts: ReadonlySet<string>): boolean {
  if (!ex.venue) return false;
  if (ex.instagram && registeredAccounts.has(ex.instagram.toLowerCase())) return false;
  // "GGG, Galería Garbo Goliardo" or "Galería La Sala" against galerialasala.
  const compact = (s: string) => plain(s).replace(/[^a-z0-9]/g, "");
  const names = ex.venue.split(/[,()]/).map(compact).filter((n) => n.length >= 8);
  if ([...registeredAccounts].some((account) => names.some((n) => compact(account).includes(n)))) return false;
  return !venues.some((v) => !comunasConflict(ex.comuna, v.comuna) && shareName(ex.venue, v.name, ex.comuna ?? v.comuna));
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const sameComuna = (a: string | null, b: string | null) => Boolean(a && b) && normalizeLocation(a) === normalizeLocation(b);

// Both sides name a comuna and they differ. "Regional", "Municipal" and the
// like make venues of different cities look alike: the December 2026 trial
// matched a show in Antofagasta's Biblioteca Regional to one in Ancud's
// Museo Regional.
const comunasConflict = (a: string | null, b: string | null) => Boolean(a && b) && !sameComuna(a, b);

function sameTitle(a: string, b: string): boolean {
  const key = coreTitleKey(a);
  return (key !== "" && key === coreTitleKey(b)) || isLikelySameTitle(a, b);
}

function namesArtist(artists: string[], text: string): boolean {
  const haystack = plain(text);
  // A lone first name or alias ("Bororo") is too weak on its own.
  return artists.some((a) => a.trim().includes(" ") && haystack.includes(plain(a.trim())));
}

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

// Same words in the title is not enough against thousands of rejections
// from the whole country: the first real run (November 2026) matched a
// painting show in Quillota to a play in Rancagua. Either the comuna agrees
// too, or the full title is identical and long enough to be distinctive.
function sameRejection(ex: PressExhibition, r: OurRejection): boolean {
  const key = coreTitleKey(ex.title);
  if (key.split(" ").length >= 3 && key === coreTitleKey(r.title)) return !r.comuna || !ex.comuna || sameComuna(ex.comuna, r.comuna);
  return sameComuna(ex.comuna, r.comuna) && sameTitle(ex.title, r.title);
}

export function matchExhibition(ex: PressExhibition, events: OurEvent[], rejections: OurRejection[]): Outcome {
  const here = events.filter((e) => !comunasConflict(ex.comuna, e.comuna));
  const venue = (e: OurEvent) => shareName(ex.venue, e.placeName, ex.comuna ?? e.comuna);
  const near = (e: OurEvent) => venue(e) || sameComuna(ex.comuna, e.comuna);
  const exactKey = coreTitleKey(ex.title);
  // Title before artist: an artist can be named in the description of a
  // different show at the same venue.
  const find = (pool: OurEvent[]) =>
    pool.find((e) => near(e) && sameTitle(ex.title, e.title)) ??
    pool.find((e) => venue(e) && isTitleSubsetOfOther(ex.title, e.title, ex.venue)) ??
    pool.find((e) => near(e) && namesArtist(ex.artists, e.text) && e.date !== null && daysApart(e.date, ex.openingDate) <= 30);
  // Press and our data disagree on the comuna now and then (Santiago vs
  // Providencia): the same venue with the identical title still counts.
  const findAnywhere = (pool: OurEvent[]) => pool.find((e) => exactKey !== "" && coreTitleKey(e.title) === exactKey && venue(e));

  const found = find(here.filter((e) => !e.removed)) ?? findAnywhere(events.filter((e) => !e.removed));
  if (found) return { status: "found", event: found.title };
  const removed = find(here.filter((e) => e.removed)) ?? findAnywhere(events.filter((e) => e.removed));
  if (removed) return { status: "removed", event: removed.title };

  // Doubtful before rejected: a show we do have under another name also
  // leaves a "[DUPLICADO]" rejection behind (El Prado in Plaza Victoria,
  // December 2026). A shared title word earns a wider date window.
  const within = (days: number) => (e: OurEvent) =>
    !e.removed && e.date !== null && venue(e) && sameComuna(ex.comuna, e.comuna) && daysApart(e.date, ex.openingDate) <= days;
  const maybe = events.filter(within(20)).find((e) => shareName(ex.title, e.title, ex.comuna)) ?? events.find(within(5));
  if (maybe) return { status: "maybe", event: maybe.title };

  const rejected = rejections.find((r) => sameRejection(ex, r));
  return rejected ? { status: "rejected", reason: rejected.reason, sourceAccount: rejected.sourceAccount } : { status: "missing" };
}

// Police and military venues are out by docs/curation-policy.md, so not
// having their shows is a decision, not a gap in coverage.
const EXCLUDED_VENUE = /carabineros|militar|ej[eé]rcito|polic[ií]a|\bpdi\b|fuerza a[eé]rea|\barmada\b|\bnaval\b|regimiento/i;

// Several outlets cover the same opening, and one opening can hold several
// shows; only repeats of one show are merged (same title, a shorter form of
// it at the same venue, or the same artist there).
export function dedupeExhibitions(list: PressExhibition[]): PressExhibition[] {
  const kept: PressExhibition[] = [];
  for (const ex of list) {
    if (ex.venue && EXCLUDED_VENUE.test(ex.venue)) continue;
    const twin = kept.find(
      (k) =>
        daysApart(k.openingDate, ex.openingDate) <= 21 &&
        (sameTitle(k.title, ex.title) ||
          (shareName(k.venue, ex.venue, k.comuna ?? ex.comuna) && isTitleSubsetOfOther(k.title, ex.title, k.venue)) || ((shareName(k.venue, ex.venue, k.comuna ?? ex.comuna) || sameComuna(k.comuna, ex.comuna)) && namesArtist(ex.artists, [k.title, ...k.artists].join(" ")))),
    );
    if (!twin) kept.push({ ...ex });
    else {
      twin.venue ??= ex.venue;
      twin.comuna ??= ex.comuna;
      twin.instagram ??= ex.instagram;
    }
  }
  return kept;
}

export type Zone = "Santiago (RM)" | "Valparaíso" | "Resto de Chile" | "Sin comuna";

export function zoneOf(comuna: string | null, adminRegionByComuna: Map<string, string>): Zone {
  const region = comuna ? adminRegionByComuna.get(normalizeLocation(comuna)) : undefined;
  if (!region) return "Sin comuna";
  if (/metropolitana/i.test(region)) return "Santiago (RM)";
  return /valpara/i.test(region) ? "Valparaíso" : "Resto de Chile";
}
