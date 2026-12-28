// Persisted list of "fuentes brillantes" — sources that have already
// proven to reliably list multiple real events in one place, fetched
// directly every run regardless of what search turns up. Not scoped to
// any single comuna/city; grows by hand as more of these get found.
//
// Also excluded from regular Tavily searches (via excludeDomains) since we
// already cover them via direct fetch — avoids paying to re-discover the
// same content through search. Doesn't apply to social platforms (a
// domain like instagram.com is shared by thousands of unrelated accounts,
// excluding it would exclude everything, not just one known-good source).
//
// lastReviewedAt: manual review cadence — every 3-6 months, confirm the
// URL still works and is still worth fetching directly. Not automated;
// just a note for whoever does the periodic check.
//
// `extractor`: which registry parser (event-discovery/extractors.ts) knows
// how to pull individual events out of this source's real structure —
// config, not a new one-off function per site. Its `kind` also decides HOW
// the source gets fetched: "wordpressRestApi" -> REST call, anything else
// (an "articleList" config, or no extractor at all) -> plain HTML page
// fetch, falling back to a whole-page flatten when there's no config or it
// doesn't match. A type-only import from event-discovery/ is the one place
// this file points "up" instead of down — extractor shapes are inherently
// owned by the extraction registry, not worth duplicating here.
import type { ExtractorConfig, DateRangeConfig } from "../event-discovery/extractors.js";
import type { OpeningTimeConfig } from "./opening-time.js";
import type { DescriptionConfig } from "./description-extract.js";

export interface KnownSource {
  url: string;
  note: string;
  lastReviewedAt: string;
  extractor?: ExtractorConfig;
  additionalPages?: string[];
  // Sibling to `extractor`, not nested inside it: the opening date+time
  // lives on a DIFFERENT page than the listing markup `extractor`
  // describes (each event's own detail page, reachable only via the
  // candidate's post-curation sourceUrl) — see lib/page-fetch.ts's
  // enrichCandidates and docs/region-discovery.md. Opt-in per source since
  // the phrasing varies too much across sites for one universal regex.
  openingTimeExtractor?: OpeningTimeConfig;
  // Present only for a confirmed single fixed-venue source — its comuna
  // never varies per event, so there's nothing for Haiku to infer or
  // report: attached directly in code by discover.ts's
  // curateBrightSourceItems, same posture as sourceUrl/imageUrl already
  // being deterministic from the extractor (2026-07-24). Deliberately
  // absent for real aggregators (arteinformado.com, uchile.cl root,
  // artes.uchile.cl) whose events span many different comunas/venues —
  // resolving "MAC Quinta Normal" -> "Santiago" needs real-world venue
  // knowledge a regex can't have, so those sources keep asking Haiku.
  //
  // `address` (2026-09-05): optional real street address, used ONLY to
  // build a more accurate Google Maps directions link (see
  // useEventCardActions.ts's mapsQuery) — never shown on the site, which
  // deliberately displays just "Venue, Comuna" (docs/region-discovery.md,
  // 2026-07-24 decision). Added after two real users were sent to the
  // wrong physical location by a Maps text-search on `placeName` alone
  // (casaportugal.cl's own sub-brand "Galería Malva" and linia_gallery's
  // "LINIA Galería" both had their real address sitting unused in this
  // file's own `note` prose — now captured structurally instead).
  fixedLocation?: { location: string; placeName: string; address?: string };
  // Sibling to openingTimeExtractor, same reasoning: a real description
  // only exists on the event's own detail page for these sources (their
  // LISTING page never carries prose, confirmed 2026-07-24 by fetching
  // real pages — see docs/region-discovery.md) — recovered by
  // page-fetch.ts's enrichCandidates during the SAME detail-page fetch
  // already done for opening-time/image recovery, not a separate request.
  descriptionExtractor?: DescriptionConfig;
  // Same mechanism as descriptionExtractor (reuses DescriptionConfig — the
  // extraction shape is identical: capture raw text off the detail page,
  // strip tags, decode entities) but for a real aggregator's per-event
  // comuna, recovered deterministically instead of asked of Haiku
  // (2026-07-24). Captures whatever address/location text the detail page
  // states — often a full street address, not just a bare comuna name —
  // page-fetch.ts's enrichCandidates runs that through
  // lib/locations.ts's extractComunaName to pull out just the real,
  // canonical comuna for `location`, same short "Comuna" display
  // convention every other candidate already uses (not the full address).
  // Absent on a `fixedLocation` source — there's nothing to look up,
  // the comuna is already a constant.
  locationExtractor?: DescriptionConfig;
  // Sibling to openingTimeExtractor/descriptionExtractor: for a source
  // whose LISTING page states only an incomplete date (mssa.cl's slider,
  // confirmed 2026-07-28: "Abierta hasta el 2 de agosto 2026" — a real
  // end date, but never a start date, unlike every other articleList
  // source's dateRangeExtractor which parses a full range straight off
  // the listing block), recover the full runStartDate/runEndDate from the
  // event's own detail page instead — same DateRangeConfig shape as
  // ArticleListConfig's own dateRangeExtractor (extractDateRange is
  // generic over any HTML string, listing block or detail page), just
  // fetched pre-curation (lib/page-fetch.ts's enrichBrightSourceItemDetails)
  // rather than parsed from the block. Necessary here specifically
  // because a missing runStartDate would otherwise make
  // enforceDateCompleteness reject an otherwise-real exhibition before
  // curation ever gets to see the detail page's real dates.
  detailDateRangeExtractor?: DateRangeConfig;
  // Overrides isAggregatorSource's default inference (no fixedLocation =>
  // aggregator) for the one real case that field's own doc comment
  // anticipated but never had an example of until mac.uchile.cl
  // (2026-09-04): a genuine multi-venue source that's still each event's
  // OWN, primary, authoritative page — not a re-listing of someone else's
  // content. mac.uchile.cl itself spans two real comunas (MAC Parque
  // Forestal in Santiago, MAC Quinta Normal in its own comuna), so it
  // can't take fixedLocation, but it's the museum's own site, not an
  // aggregator — without this override, run.ts's shouldReplaceExisting
  // would wrongly treat a tie between mac.uchile.cl and some OTHER
  // aggregator re-listing the same MAC exhibition as "both aggregators,
  // keep whatever's stored," silently losing MAC's own (more likely
  // correct) version in that tie. Only relevant when neither side has a
  // confirmed opening time (isAggregatorSource is tier 2, checked only
  // after both sides tie on tier 1) — narrow, but a real gap once a
  // second multi-venue-but-primary source exists at all.
  isPrimarySource?: boolean;
}

export const KNOWN_SOURCES: KnownSource[] = [
  {
    url: "https://uchile.cl/agenda/30dias/1",
    note: 'Rolling 30-day agenda, Universidad de Chile\'s ROOT domain — aggregates exhibitions across every faculty (e.g. Arquitectura y Urbanismo\'s Galería Micromedios), not just the Facultad de Artes. Real production bug (found 2026-07-20): "Exhibición \'Alzar curva la mirada\'..." (Galería Micromedios, FAU) had sourceUrl=https://uchile.cl/agenda/exposiciones/10 — a listing page, not its own detail page — because this root domain had no dedicated entry yet, so it came in via regular per-comuna Tavily search instead of a direct fetch, and Tavily\'s plain-text extraction of a listing page drops per-event hrefs (same root cause as the arteinformado.com bug above). A dedicated extractor here fixes it the same way: each block\'s own <h4 class="mod__item-title"><a href="..."> is the correct per-event detail page, resolved against this page\'s own URL since the hrefs are relative (e.g. "/agenda/241838/exhibicion-alzar-curva-la-mirada-del-artista-francisco-belarmino").\n\n**REMOVED 2026-10-01 the companion artes.uchile.cl/agenda source** (Facultad de Artes-only subset of this same feed/CMS) — measured against its own full insertion history: 13/15 of what it ever contributed were MAC exhibitions already covered directly by mac.uchile.cl (isPrimarySource, below), and the other 2 were either covered independently by THIS source (uchile.cl root, "La veta"/MAPA) or a single genuinely unique item (Auditorio Facultad de Artes). Meanwhile it was generating real waste every run (2026-09-30 measured: 17 content rejections + a chunk of 46 same-day cross-source duplicates, mostly re-reporting mac.uchile.cl\'s own exhibitions under a different URL before Haiku ever saw they already existed). uchile.cl root already a strict superset of its scope (it includes Facultad de Artes as one of the faculties it aggregates) — nothing lost, removing the one with near-zero unique yield.',
    lastReviewedAt: "2026-07-24",
    // Real bug, found 2026-07-24: the trailing number is real pagination
    // (confirmed live — links up to page 30+), not an arbitrary suffix.
    // This was "/6" — no page 1, no justification for 6 anywhere in
    // history — likely a leftover from whatever page a manual test
    // happened to load originally. "/1" is the correct, current,
    // non-arbitrary starting page; additionalPages: page 2 closes a real
    // gap (one exhibition, "Materia sensible," only showed on page 2).
    additionalPages: ["https://uchile.cl/agenda/30dias/2"],
    extractor: {
      kind: "articleList",
      blockRegex: /<article class="mod-cal-result__item">([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h4 class="mod__item-title"><a href="([^"]+)">([^<]*)<\/a><\/h4>/,
      daysRegex: /class="mod-cal-result__item-days"[^>]*>([\s\S]*?)<\/p>/,
      placeRegex: /class="mod-cal-result__item-place[a-z]*"[^>]*>([\s\S]*?)<\/p>/,
      // Same CMS/template as artes.uchile.cl — see its own dateRangeExtractor comment.
      dateRangeExtractor: {
        pattern: /del\s+(?<startDay>\d{1,2})\/(?<startMonth>\d{1,2})\/(?<startYear>\d{4})\s+al\s+(?<endDay>\d{1,2})\/(?<endMonth>\d{1,2})\/(?<endYear>\d{4})/i,
      },
    },
    // Real markup, confirmed 2026-07-20 against
    // .../agenda/241838/exhibicion-alzar-curva-la-mirada-del-artista-francisco-belarmino:
    // the opening time is NOT in an "Inauguración:" line (there isn't one)
    // — it's phrased as an invitation, "Los esperamos este miércoles 01 de
    // julio a las 18.00h. en Galería Micromedios...". The month is spelled
    // out in full ("julio", not "jul"), so the month group only captures
    // its first 3 letters (matching extractOpeningDatetime's existing
    // 3-letter lookup) while `[a-zé]*` consumes the rest. Only hand-verified
    // against this single real page — the phrasing may vary across other
    // uchile.cl event pages, unlike arteinformado.com's 20-page sample;
    // revisit if a future enrichment run turns up a non-matching format.
    openingTimeExtractor: {
      pattern:
        /esperamos\s+este\s+\S+\s+(?<day>\d{1,2})\s+de\s+(?<month>[a-zé]{3})[a-zé]*\s+a\s+las\s+(?<hour>\d{1,2})[.:](?<minute>\d{2})\s*h?/i,
    },
    // Same CMS/template as artes.uchile.cl, confirmed 2026-07-24 against a
    // real detail page on this root domain too.
    descriptionExtractor: {
      pattern: /<div class="content__description"[^>]*>([\s\S]*?)<\/div>\s*<!--\/ description -->/,
    },
    // Same CMS/template as artes.uchile.cl — see its own locationExtractor comment.
    locationExtractor: {
      pattern: /itemprop="address">\(?([\s\S]*?)\)?<\/address>/,
    },
  },
  {
    url: "https://parquecultural.cl/wp-json/wp/v2/events_list?_fields=title,meta&per_page=20",
    note: 'WordPress REST API behind Parque Cultural Valparaíso\'s events widget (the widget itself is JS-rendered, invisible to a plain fetch — found via the browser\'s Network tab). Structured fields: title.rendered, meta.imagen_evento (image), meta.extracto_corto (free-text description, often states the real "Inauguración" date/time — meta.hora_de_inicio/hora_de_termino are just the venue\'s daily opening hours, NOT the inauguración time), meta.fecha_de_inicio/fecha_de_termino (YYYYMMDD).',
    lastReviewedAt: "2026-07-12",
    extractor: {
      kind: "wordpressRestApi",
      titleField: "title.rendered",
      linkField: "meta.link_al_evento",
      imageField: "meta.imagen_evento",
      descriptionField: "meta.extracto_corto",
      startDateField: "meta.fecha_de_inicio",
      endDateField: "meta.fecha_de_termino",
    },
    // Single physical venue, one comuna — see BrightSourceItem.locationHint
    // doc comment in extractors.ts for why this is deterministic here but
    // not for a real aggregator.
    fixedLocation: { location: "Valparaíso", placeName: "Parque Cultural de Valparaíso" },
  },
  {
    url: "https://www.mnba.gob.cl/cartelera",
    note: 'Museo Nacional de Bellas Artes\' full listing page (NOT /cartelera/proximos — that variant only shows 1 near-term addition; the plain /cartelera page has the real current lineup, 6 events at last check, 5 of them "Exposición"). Drupal site, clean semantic markup per event.',
    lastReviewedAt: "2026-07-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<article\s+class="node node--evento[^"]*">([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h2 class="destacado__title"><a href="([^"]+)">([^<]*)<\/a><\/h2>/,
      daysRegex: /field--name-field-fechas"[^>]*>([\s\S]*?)<\/div>/,
      placeRegex: /field--name-institucion"><a[^>]*>([^<]*)<\/a>/,
      // Real markup, confirmed 2026-07-24: the site's own Drupal date
      // field already embeds machine-readable ISO instants —
      // <time datetime="2025-07-10T12:00:00Z">10/Julio/2025</time> hasta
      // el <time datetime="...">31/Julio/2027</time> — no month-name
      // parsing needed at all, just read the attributes directly.
      dateRangeExtractor: {
        pattern: /<time datetime="(?<startIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>[\s\S]*?<time datetime="(?<endIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>/,
      },
    },
    fixedLocation: { location: "Santiago", placeName: "Museo Nacional de Bellas Artes" },
    // Real markup, confirmed 2026-07-24 against a live detail page —
    // listing page has no prose, only a topic/type tag and an address.
    descriptionExtractor: {
      pattern: /<div class="text-long">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://www.museoregionalaysen.gob.cl/cartelera",
    note: 'Museo Regional de Aysén (Coyhaique) — same SNPC/Drupal template as mnba.gob.cl, confirmed 2026-07-27 (identical block/title/days/place markup, verbatim-reusable regexes). /cartelera lists current exhibitions (2 at last check, both real exposiciones, spanning two on-site venues — "Bodega" and "Cocina de Peones" — hence fixedLocation.placeName stays the museum\'s own name, not the sub-venue). additionalPages: /cartelera/proximos (empty at last check, but a real separate view for upcoming-not-yet-open exhibitions — same pattern as this session\'s other paginated/multi-view sources).',
    lastReviewedAt: "2026-07-27",
    additionalPages: ["https://www.museoregionalaysen.gob.cl/cartelera/proximos"],
    extractor: {
      kind: "articleList",
      blockRegex: /<article\s+class="node node--evento[^"]*">([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h2 class="destacado__title"><a href="([^"]+)">([^<]*)<\/a><\/h2>/,
      daysRegex: /field--name-field-fechas"[^>]*>([\s\S]*?)<\/div>/,
      placeRegex: /field--name-institucion"><a[^>]*>([^<]*)<\/a>/,
      // Same CMS/template as mnba.gob.cl — see its own dateRangeExtractor
      // comment (machine-readable <time datetime="..."> pair, no month-name
      // parsing needed).
      dateRangeExtractor: {
        pattern: /<time datetime="(?<startIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>[\s\S]*?<time datetime="(?<endIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>/,
      },
    },
    fixedLocation: { location: "Coyhaique", placeName: "Museo Regional de Aysén" },
    // Real markup, confirmed 2026-07-27 against a live detail page — same
    // "text-long" container as mnba.gob.cl.
    descriptionExtractor: {
      pattern: /<div class="text-long">([\s\S]*?)<\/div>/,
    },
    // Real markup, confirmed 2026-07-27: unlike mnba.gob.cl/arteinformado.com
    // (which state "Inauguración: <day> de <month>[, <hour>]" on one line),
    // this source's day and hour sit in two SEPARATE <p> elements —
    // "Inauguración: Jueves 19 de marzo" then "Hora: 18:30 h." — adjacent
    // once tags collapse to whitespace, so one pattern spanning both still
    // works without a per-source detail-page restructure.
    openingTimeExtractor: {
      pattern: /Inauguración:\s*\S+\s+(?<day>\d{1,2})\s+de\s+(?<month>[a-zé]{3})[a-zé]*\s+Hora:\s*(?<hour>\d{1,2}):(?<minute>\d{2})/i,
    },
  },
  {
    url: "https://www.museodeancud.gob.cl/cartelera",
    note: 'Museo Regional de Ancud (Chiloé) — same SNPC/Drupal template as mnba.gob.cl and museoregionalaysen.gob.cl, confirmed 2026-07-27 (identical block/title/days/place/date markup, verbatim-reusable regexes). /cartelera lists current exhibitions (1 at last check). additionalPages: /cartelera/proximos (empty at last check, same pagination pattern as the other SNPC sources). Unlike museoregionalaysen.gob.cl, this source\'s one sampled detail page never states an inauguración hour — no openingTimeExtractor added, since one hasn\'t been confirmed against real markup (see docs/region-discovery.md\'s escalation checklist: don\'t guess a pattern, verify it).',
    lastReviewedAt: "2026-07-27",
    additionalPages: ["https://www.museodeancud.gob.cl/cartelera/proximos"],
    extractor: {
      kind: "articleList",
      blockRegex: /<article\s+class="node node--evento[^"]*">([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h2 class="destacado__title"><a href="([^"]+)">([^<]*)<\/a><\/h2>/,
      daysRegex: /field--name-field-fechas"[^>]*>([\s\S]*?)<\/div>/,
      placeRegex: /field--name-institucion"><a[^>]*>([^<]*)<\/a>/,
      // Same CMS/template as mnba.gob.cl/museoregionalaysen.gob.cl — see
      // their own dateRangeExtractor comments.
      dateRangeExtractor: {
        pattern: /<time datetime="(?<startIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>[\s\S]*?<time datetime="(?<endIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>/,
      },
    },
    fixedLocation: { location: "Ancud", placeName: "Museo Regional de Ancud" },
    // Real markup, confirmed 2026-07-27 against a live detail page — same
    // "text-long" container as the other SNPC sources.
    descriptionExtractor: {
      pattern: /<div class="text-long">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://www.molinomachmar.cl/cartelera/",
    note: 'Centro de Arte Molino Machmar (CAMM), Frutillar — events/expositions listing page. Mix of exposiciones (visual art, in scope) and performances/charlas (out of scope), which Haiku filters correctly. Real production bug (found 2026-07-16): this page is long (9 mixed-category events, ~68k chars) and the exposiciones happen to sit past the whole-page-flatten\'s 4000-char cutoff (lib/sources.ts) — without a structured extractor, all 3 real exhibitions ("Ausencia y Presencia", "Paisaje en Erupción", "Una Paloma en el Molino") were silently truncated out and never reached Haiku. Per-event title+link live in the SAME <a> tag (its title attribute is "Leer: <event title>"), letting titleLinkRegex read both from one match instead of needing separate title/link patterns.',
    lastReviewedAt: "2026-07-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<article class="page-evento[^"]*">([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<a href="([^"]+)" title="Leer: ([^"]*)" class="page-evento__enlace/,
      daysRegex: /class="evento-fecha[^"]*"[^>]*>([\s\S]*?class="evento-ano[^"]*"[^>]*>[\s\S]*?)<\/p>/,
      // Unlike every other articleList source, this LISTING page already
      // carries real description prose per event (confirmed 2026-07-24) —
      // captured directly here, no separate detail-page fetch needed.
      descriptionRegex: /class="ff-secondary fz-medium lh-high text-uppercase mb-0-last rmb-32">([\s\S]*?)<\/div>\s*<div class="page-evento__entradas">/,
      // Real markup, confirmed 2026-07-24: day+3-letter-month appear in two
      // separate <span> elements, with a single shared year in a sibling
      // element (evento-ano). A single-day event (concert/talk, not an
      // exhibition) puts an hour ("18 HRS") in the second span instead of
      // a month — resolveMonthGroup correctly fails to parse that as a
      // month, so this just yields null for those (harmless: they're
      // rejected on scope grounds anyway, never real exhibitions).
      dateRangeExtractor: {
        pattern:
          /class="evento-fecha[^"]*"[^>]*>[\s\S]*?<span>\s*(?<startDay>\d{1,2})\s+(?<startMonth>[A-ZÁÉÍÓÚ]{3})[\s\S]*?<\/span>\s*<span>\s*(?<endDay>\d{1,2})\s+(?<endMonth>[A-ZÁÉÍÓÚ]{3})[\s\S]*?<\/span>[\s\S]*?evento-ano[^"]*"[^>]*>\s*(?<year>\d{4})/,
      },
    },
    fixedLocation: { location: "Frutillar", placeName: "Centro de Arte Molino Machmar" },
  },
  {
    url: "https://www.arteinformado.com/agenda/exposiciones/exposiciones-de-arte-en-chile-cl_1",
    note: 'ARTEINFORMADO, a large Ibero-American art-events aggregator ("4226 Exposiciones en Chile", paginated —423 pages total; fetches page 1 + page 2 only, see additionalPages below, deliberately not more). Real production bug (found 2026-07-16): this domain was auto-detected as a bright source from REGULAR per-unit Tavily search hits (its listing page kept surfacing across several comuna searches) before this dedicated entry existed. Tavily\'s plain-text extraction of a listing page like this drops each event\'s own detail-page href entirely — only the single aggregator page URL survives as "the block\'s own URL" — so Haiku had no per-event link to report, and (pre-enforceSourceUrlInvariant fix) silently approved several events with sourceUrl=null instead of falling back to that block URL as instructed: "Sín-tesis", "Existen otros mundos, pero están en este", "Hallazgo, réplica, ficción", and others — manually deleted from production once found. A dedicated extractor fixes this at the root: each event block\'s own <h3><a href="..."> IS the correct per-event detail page (confirmed real, e.g. .../agenda/f/existen-otros-mundos-pero-estan-en-este-243857), giving Haiku a specific link and image per event instead of one shared page-level URL.',
    lastReviewedAt: "2026-07-17",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="col-md-2 col-sm-4 bottom30">([\s\S]*?)(?=<div class="col-md-2 col-sm-4 bottom30">|$)/g,
      titleLinkRegex: /<h3><a href="([^"]+)"[^>]*>([^<]*)<\/a><\/h3>/,
      daysRegex: /class="txt-date txt-gris">([^<]*)<\/span>/,
      placeRegex: /class="font17">([\s\S]*?)<\/div>/,
      // Real markup, confirmed 2026-07-24: "11 jul de 2026 - 11 oct de
      // 2026" — day + 3-letter Spanish month + "de" + year, both ends.
      // Real production regression, same day: with dates left to Haiku to
      // interpret, a real ~28-item batch against this source came back
      // with EVERY item's runStartDate/runEndDate null despite this exact
      // unambiguous text — a mechanical parsing task Haiku shouldn't have
      // been doing in the first place, now fully deterministic.
      dateRangeExtractor: {
        pattern:
          /(?<startDay>\d{1,2})\s+(?<startMonth>[a-zé]{3})\.?\s+de\s+(?<startYear>\d{4})\s*-\s*(?<endDay>\d{1,2})\s+(?<endMonth>[a-zé]{3})\.?\s+de\s+(?<endYear>\d{4})/i,
      },
    },
    // Real production check (2026-07-17): "Sín-tesis" (Galería NAC) was
    // missing from page 1 and only showed up on page 2. The site's sort
    // order isn't chronological/vigencia-first (page 5 already had events
    // that ended ~2 months before today) — pagination URL format is
    // "..._1/N" (a trailing /N, NOT "_N"), confirmed against the page's own
    // pagination links, not guessed.
    additionalPages: ["https://www.arteinformado.com/agenda/exposiciones/exposiciones-de-arte-en-chile-cl_1/2"],
    // Real bug (found 2026-07-19): the listing page's daysRegex above only
    // gives a date RANGE ("15 jul de 2026 - 22 ago de 2026") — every one of
    // the 10 approved arteinformado.com events in production had
    // opening_datetime = null as a result. The specific opening date+time
    // only exists on each event's own detail page, in a structured
    // "Inauguración : ..." line — confirmed against real markup, which is
    // why this pattern is matched against collapsed-whitespace text (see
    // extractOpeningDatetime), not the raw HTML directly (there's a </span>
    // and <br/> between "Inauguración" and the date).
    //
    // Real bug #2 (found 2026-07-19, hours after shipping the fix above):
    // the FIRST version of this regex only matched the "19 a 21 h." range
    // format seen on .../agenda/f/dejar-atras-245428 — but a sample of 20
    // real detail pages (both listing pages' events) showed that format is
    // the outlier (1/20). The overwhelming majority (17/20) use a plain
    // "HH:MM" time ("24 abr de 2026 / 19:00"), one uses "HH:MMh" with no
    // space before the "h" (.../agenda/f/cuerpos-velados-santiago-figueroa-245451),
    // and one has no time at all, just a date (.../agenda/f/sin-tesis-245342)
    // — that last case is a real editorial gap on arteinformado.com's own
    // page, not something to fabricate an hour for; it correctly yields
    // null (event still counts as an "expo actual", just not as an
    // "inauguración", since we genuinely don't know when it opened). The
    // time portion of this regex is one optional group so any of these
    // (range / HH:MM / HH:MMh / absent) matches without needing a separate
    // config entry.
    openingTimeExtractor: {
      pattern:
        /Inauguraci[oó]n\s*:?\s*(?<day>\d{1,2})\s+(?<month>[a-zé]{3})\.?\s+de\s+(?<year>\d{4})(?:\s*\/\s*(?<hour>\d{1,2})(?::(?<minute>\d{2}))?(?:\s*h(?:rs?)?\.?)?(?:\s*a\s*\d{1,2}\s*h(?:rs?)?\.?)?)?/i,
    },
    // Real markup, confirmed 2026-07-24 against a live detail page —
    // labeled "Descripción de la Exposición" right before it, plain text
    // (no nested tags) inside the span itself.
    descriptionExtractor: {
      pattern: /<span class="event-text">([\s\S]*?)<\/span>/,
    },
    // Real markup, confirmed 2026-07-24: the detail page carries a real
    // JSON-LD Event block with a proper schema.org PostalAddress —
    // "addressLocality" is already the exact comuna name, cleaner than
    // any of the other sources' free-text addresses (no streetAddress or
    // "Chile" suffix to strip via extractComunaName, though running it
    // through that function anyway is harmless and keeps this source
    // consistent with the other two).
    locationExtractor: {
      pattern: /"addressLocality":"([^"]+)"/,
    },
  },
  {
    url: "https://mallecoescultura.cl/eventos/categoria/exposicion/",
    note: 'Malleco es Cultura — a regional cultural-tourism portal covering 8 comunas (Angol, Collipulli, Lonquimay, Los Sauces, Purén, Renaico, Traiguén, Victoria). Runs "The Events Calendar" (Modern Tribe/StellarWP) WordPress plugin, confirmed 2026-07-27 against real markup (verified via the plugin\'s own /eventos/lista/?eventDisplay=past archive, since the live upcoming list is empty at time of writing — see below). The site\'s OTHER "exhibición"/"exposición" URLs (/categoria/exhibicion/, /etiqueta/exposicion/) are a DIFFERENT, unrelated thing — a retrospective blog archive (past tense, "FUE INAUGURADA") with no per-item date field at all; deliberately NOT used here. This is the real forward-looking calendar instead, pre-filtered server-side to the "Exposición" event category — reduces (but doesn\'t eliminate) noise from other event types, since the site cross-tags some concerts/talks with "exposicion" too; Haiku still does the real scope judgment same as any other bright source.',
    lastReviewedAt: "2026-07-27",
    // Confirmed EMPTY at time of writing ("No hay eventos programados.") —
    // added anyway per explicit instruction: a fetch that finds nothing
    // costs one HTTP GET + zero Haiku tokens (no items to curate), and the
    // moment a real exhibition gets scheduled here, it's already wired up
    // with no further work. Same reasoning already applied to
    // museoregionalaysen.gob.cl's low-traffic cadence (see
    // docs/region-discovery.md's cadence-decision note there).
    extractor: {
      kind: "articleList",
      blockRegex: /<article\s+class="tribe-events-calendar-list__event[^"]*"\s*>([\s\S]*?)<\/article>/g,
      titleLinkRegex: /tribe-events-calendar-list__event-title[^"]*"\s*>\s*<a\s+href="([^"]+)"[\s\S]*?>\s*([^<]+?)\s*<\/a>/,
      daysRegex: /tribe-events-calendar-list__event-datetime-wrapper[^"]*"\s*>([\s\S]*?)<\/div>/,
      placeRegex: /tribe-events-calendar-list__event-venue-title[^"]*"\s*>\s*([^<]+?)\s*<\/span>/,
      // Unlike most articleList sources, this LISTING page already carries
      // real description prose per event (confirmed 2026-07-27, verified
      // against the plugin's past-events archive) — same as
      // molinomachmar.cl, no separate detail-page fetch needed for this
      // field specifically (still needed for location, below).
      descriptionRegex: /tribe-events-calendar-list__event-description[^"]*"\s*>\s*<p>([\s\S]*?)<\/p>/,
      // Real markup, confirmed 2026-07-27: The Events Calendar always gives
      // exactly ONE date per event (an inauguración/presentation, not a
      // multi-week exhibition run) — no separate end date anywhere. The
      // `dayIso` shorthand (extractDateRange, extractors.ts, added
      // alongside this source) treats that single day as both
      // runStartDate and runEndDate, satisfying enforceDateCompleteness
      // honestly rather than leaving the candidate without a parseable
      // date at all.
      dateRangeExtractor: {
        pattern: /tribe-events-calendar-list__event-datetime"\s*datetime="(?<dayIso>\d{4}-\d{2}-\d{2})"/,
      },
    },
    // A real aggregator (8 comunas), not a fixedLocation — the listing
    // gives a venue NAME (placeRegex, above) but the comuna itself only
    // appears on the event's own detail page, in a clean, already-isolated
    // field: `<span class="tribe-locality">Victoria</span>` (confirmed
    // 2026-07-27) — even cleaner than the other aggregators' full street
    // addresses, no extractComunaName stripping strictly required, though
    // running it through that function anyway keeps this source
    // consistent with the others (arteinformado.com, uchile.cl).
    locationExtractor: {
      pattern: /tribe-locality">([^<]+)<\/span>/,
    },
  },
  {
    url: "https://chilecultura.gob.cl/api/v1.0/eventos/search?page=1&page_size=100&disciplines=4&status=approved",
    note: 'Agenda oficial del Ministerio de las Culturas, las Artes y el Patrimonio — agregador nacional (no un solo venue). Real REST API found by intercepting the live site\'s own network request (2026-07-27) — `disciplines=4` filters to "Artes visuales" (NOT `discipline_id`/`main_discipline`, which silently return everything unfiltered); `region` uses the site\'s own internal numbering, not official Chilean region codes, so left unset here (national scope) rather than risk a wrong id. With `page_size=100` all ~50 filtered results return on page 1 (`page_count: 1`, confirmed against the real response) — no pagination needed. Response body is `{ total_count, page_count, next, previous, results: [...] }`, NOT a bare array like parquecultural.cl (real bug found 2026-07-28 running this in production — see `resultsField` below). Real per-item shape: `name`/`url`/`image`/`description` (rich HTML), `start_date`/`end_date` (YYYY-MM-DD, unlike WordPress\'s YYYYMMDD), `commune`/`venue_name` already given per item — cleanest per-item location data of any bright source so far, no locationExtractor/detail-page fetch needed at all (see BrightSourceItem.location/placeName, extractors.ts). Real cost, computed against all 50 fetched items through the project\'s own estimateCostUsd (2026-07-27): ~$0.046/week (~$0.20/month) — negligible against the ~$5-9/mo baseline.',
    lastReviewedAt: "2026-07-27",
    extractor: {
      kind: "wordpressRestApi",
      resultsField: "results",
      titleField: "name",
      linkField: "url",
      imageField: "image",
      descriptionField: "description",
      startDateField: "start_date",
      endDateField: "end_date",
      locationField: "commune",
      placeNameField: "venue_name",
      // 2026-09-14, after Daniel asked why an official feed only reached
      // 51% approval (39/76): `disciplines=4` is a discipline tag, not an
      // event type, and every rejection was correct — talleres,
      // conferencias (all of Chilemonos, on YouTube), conciertos tagged
      // multidisciplinary, cine, convocatorias, kids' activities, and
      // "exhibitions" hosted by online platforms. Two deterministic rules,
      // measured against the source's full approved history before
      // adding (see WordpressRestConfig.excludeFilters):
      // - venue: Canal de Youtube / Virtual / Galería·Radio Suyai TV
      //   (an online platform publishing PDF artist books and digital
      //   graphics as "exhibitions", commune "Santiago") — blocks 14/37
      //   live items, zero physically-held approved events ever; the
      //   5 approved virtual ones it would have stopped are the point.
      // - title: the source's own formal naming ("Taller de…",
      //   "Programa de Formación…", "Conferencia…", "Ciclo de cine…") —
      //   10/37 recent rejections; the one approved match (Taller de
      //   Arpillera) was removed by hand as scope creep. Anchored at
      //   the start of the title on purpose: "taller" mid-sentence is a
      //   real venue name often enough elsewhere (@wall.galeriataller)
      //   that a bare keyword would be the same mistake ruled out for
      //   Instagram captions.
      excludeFilters: [
        { pattern: /youtube|virtual|online|\bradio\b|\btv\b|streaming|zoom/i, fields: ["venue_name"] },
        {
          pattern: /^\W*(taller|laboratorio|club de|programa de formaci[oó]n|curso|seminario|conferencia|charla|ciclo de cine|lunes cinematogr|d'cine|puntos de cultura)/i,
          fields: ["name"],
        },
      ],
    },
    // No fixedLocation — genuine national aggregator, real per-item
    // commune/venue_name from the API itself (locationField/placeNameField
    // above), same posture as arteinformado.com/uchile.cl but with cleaner
    // data: Haiku isn't even asked (curateBrightSourceItems's needsLocation
    // is suppressed once every item in a batch already has item.location).
  },
  {
    url: "https://www.mamchiloe.cl/category/hoy/",
    note: 'Museo de Arte Moderno de Chiloé (MAM Chiloé), Castro — single fixed venue, confirmed 2026-07-28 against the real "Información práctica" page: "Parque Municipal de Castro s/n, Chiloé". Genuinely low-cadence: MAM mounts ONE flagship "Muestra Anual" exhibition per summer season (real archive since 1989, /category/muestras_mam/), so this listing typically has 0-1 new items per YEAR — added anyway per the same zero-marginal-cost reasoning as mallecoescultura.cl/museoregionalaysen.gob.cl: one fetch costs nothing when empty, and it\'s already wired up the moment the next Muestra Anual is announced. Real markup (old-school WordPress "Kubrick"-family theme, `box-N post-NNNN` blocks, N increments per item) — confirmed against both /category/hoy/ (1 item) and /category/muestras_mam/ (5 items, full archive) — already carries the FULL post body on the listing page itself (title, real image, complete curatorial text), no separate detail-page fetch needed at all, same posture as molinomachmar.cl. `daysRegex` captures the entry\'s own opening summary line (e.g. "38ª Muestra Anual del MAM Chiloé, desde el 17 de enero al 17 de junio.") when present — no year in that specific phrase, but the post title itself always states the year (e.g. "2026 MUESTRA ANUAL 38"), which Haiku always sees too; left for Haiku to interpret rather than a dedicated regex given the volume is too low to be worth it.',
    lastReviewedAt: "2026-07-28",
    extractor: {
      kind: "articleList",
      blockRegex:
        /<div class="box-\d+ post-\d+ post type-post status-publish format-standard hentry[^"]*" id="post-\d+">([\s\S]*?)(?=<div class="box-\d+ post-\d+ post type-post status-publish format-standard hentry|<div id="footer")/,
      titleLinkRegex: /<h2 class="posttitle"><a href="([^"]+)"[^>]*>([^<]*)<\/a><\/h2>/,
      daysRegex: /<div class="entry">\s*<p><b>([^<]+)<\/b><\/p>/,
    },
    fixedLocation: { location: "Castro", placeName: "Museo de Arte Moderno de Chiloé" },
  },
  {
    url: "https://centronacionaldearte.cultura.gob.cl/categoria/programacion/exposiciones/",
    note: 'Centro Nacional de Arte Contemporáneo (CNAC), Cerrillos — official Ministerio de las Culturas institution, single fixed venue confirmed 2026-07-28 against the real "Información para el visitante" page: "Pedro Aguirre Cerda 6100, Cerrillos, Santiago, Región Metropolitana, Chile". Real, active, dedicated "Exposiciones" category (posts from 2023 through May 2026 at time of review, 4 archive pages, not stale). Listing page gives title/image/a real per-item date (`<p>miércoles 27 de mayo de 2026</p>`, absolute but the PUBLISH date, not necessarily the exhibition\'s own dates) — no prose at all on the listing, unlike MAM Chiloé, so a real `descriptionExtractor` (below) recovers the actual body text from each detail page pre-curation. That body prose states real exhibition dates, but INCONSISTENTLY phrased (sometimes a full "Del 4 de noviembre de 2023 al 5 de mayo 2024" range, sometimes relative — "El próximo 30 de mayo a las 12hrs", "este sábado 27 de septiembre se inauguró" — with no year in that specific phrase, resolvable only via the nearby publish-date context) — too inconsistent for a dedicated dateRangeExtractor regex; left for Haiku to interpret from the recovered description text (which includes the publish-date line) plus the item\'s own rawDateText, same posture as uchile.cl/mnba.gob.cl before those got deterministic dates. `titleLinkRegex` uses a lookahead to capture href from the `<a class="mas" href="...">+ Más</a>` link while the visible title text lives in a separate preceding `<span>` (not inside that same `<a>`, unlike every other articleList source so far).\n\nReal bug found building this (2026-07-28): CNAC\'s WordPress install encodes every accented character as a HEX NUMERIC HTML entity (`&#xE1;` for á, `&#x2014;` for an em dash, etc.), not a named one — `lib/description-extract.ts`\'s `decodeHtmlEntities` only had a named-entity lookup table and silently left numeric references undecoded. Fixed generically (numeric hex/decimal references resolved by codepoint, before the named-entity table), not just for CNAC — any future source using numeric entities benefits too.',
    lastReviewedAt: "2026-07-28",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="box1">([\s\S]*?)<\/div> <!-- box1 -->/,
      titleLinkRegex: /(?=<span>[^<]+<\/span>[\s\S]*?<a class="mas" href="([^"]+)">)<span>([^<]+)<\/span>/,
      daysRegex: /<p>([^<]+)<\/p>/,
    },
    fixedLocation: { location: "Cerrillos", placeName: "Centro Nacional de Arte Contemporáneo" },
    descriptionExtractor: {
      pattern: /class="info-box2">([\s\S]*?)<!-- \/Section: contenido-->/,
    },
  },
  {
    url: "https://www.mssa.cl/exposiciones/",
    note: 'Museo de la Solidaridad Salvador Allende (MSSA), Santiago — single fixed venue, evaluated 2026-07-27/28 as the ORIGINAL source for exhibitions that chilecultura.gob.cl (the national aggregator, already a known source) also re-lists; adding it matters because of the new replace-priority dedup (2026-07-28, see docs/region-discovery.md): a real case found comparing both sources for "América despierta" showed chilecultura.gob.cl carrying a stale run_end_date the museum\'s own page had already corrected — the aggregator wins no ties against MSSA\'s own page now that isAggregatorSource can tell them apart.\n\nListing page (`/exposiciones/`) is a homepage-style slider: the FIRST section ("actuales", `temporalidad-actuales` class) lists the museum\'s 2-3 currently open exhibitions; a second "Anteriores" section (`temporalidad-anteriores`) lists dozens of past, closed ones — blockRegex matches only the `actuales` class so past exhibitions are never scraped as if current. Each `actuales` block gives title/image/link plus ONLY an end date ("Abierta hasta el 2 de agosto 2026") — no start date at all on the listing, unlike every other articleList source\'s dateRangeExtractor so far. Confirmed against the real detail page instead: a clean, structured fact block (`Fecha de Inauguración: 24/04/2026`, `Fecha de inicio: 24/04/2026`, `Fecha de término: 16/08/2026`, all DD/MM/YYYY, no hour ever stated for any of the three — confirmed 2026-07-27 across both sampled exhibitions) — recovered pre-curation via the new `detailDateRangeExtractor` (lib/page-fetch.ts\'s enrichBrightSourceItemDetails), since a missing runStartDate on the listing alone would otherwise make enforceDateCompleteness reject a real, currently-open exhibition before curation ever saw the detail page. `openingTimeExtractor`\'s pattern also matches this same DD/MM/YYYY shape (numeric month, not the Spanish 3-letter abbreviation every other openingTimeExtractor config uses) — required a small generalization to lib/opening-time.ts\'s month resolution (numeric-or-abbreviation, same flexibility extractDateRange already had via resolveMonthGroup) since no other source needed it before.',
    lastReviewedAt: "2026-07-28",
    extractor: {
      kind: "articleList",
      blockRegex: /<li class="[^"]*temporalidad-actuales[^"]*">([\s\S]*?)<\/li>/g,
      titleLinkRegex: /<h2><a href="([^"]+)"[^>]*>([^<]+)/,
      daysRegex: /<div class="cat_slider"><a href="[^"]+">([^<]+)<\/a><\/div>/,
    },
    fixedLocation: { location: "Santiago", placeName: "Museo de la Solidaridad Salvador Allende" },
    openingTimeExtractor: {
      pattern: /Fecha de Inauguraci[oó]n:\s*(?<day>\d{1,2})\/(?<month>\d{1,2})\/(?<year>\d{4})/i,
    },
    detailDateRangeExtractor: {
      pattern:
        /Fecha de inicio:\s*<\/span>\s*(?<startDay>\d{1,2})\/(?<startMonth>\d{1,2})\/(?<startYear>\d{4})[\s\S]*?Fecha de t[eé]rmino:\s*<\/span>\s*(?<endDay>\d{1,2})\/(?<endMonth>\d{1,2})\/(?<endYear>\d{4})/i,
    },
  },
  {
    url: "https://www.cclm.cl/exposiciones/",
    note: 'Centro Cultural La Moneda (CCLM), Santiago — a major, prominent national institution, evaluated at the user\'s request 2026-08-08. Single fixed venue (multiple internal salas — Sala Pacífico, Sala Andes, Galería de Patrimonio, etc — but placeName stays the museum\'s own name, same posture as museoregionalaysen.gob.cl\'s multi-sala precedent, not per-sala). WordPress, real "exposicion" custom post type exists via /wp-json/wp/v2/exposicion, but its REST fields never include the exhibition\'s own run dates (only WP\'s own post date/modified) — the real dates only exist as display text on THIS listing page, so this uses the plain HTML articleList path, not wordpressRestApi, despite the REST endpoint existing.\n\nEach exhibition sits in its own "module--asymmetric" wrapper alternating left/right layout (two markup variants for the title <h3>/<a> — one with them adjacent, one split across lines — titleLinkRegex tolerates both via \\s* between tags). blockRegex captures the OUTER wrapper (not just the inner <article class="module--asymmetric__content">) specifically to bring the thumbnail into scope — it renders as a CSS background-image on a sibling <figure>, not an <img> tag, which is why extractImgTags (extractors.ts) gained generic background-image:url() detection here (a real gap, not cclm.cl-specific — any future source with the same pattern benefits).\n\nDates: a "calendar" span states a real range but with THREE different separators across real sampled items ("Agosto 05 / Octubre 11, 2026", "Junio 19 - Nov 01, 2026", "Mayo 07 a Septiembre 27, 2026") and full Spanish month names (not the 3-letter abbreviations most other sources use) — dateRangeExtractor\'s month groups only capture the first 3 letters ([a-zé]{3}[a-zé]*) so resolveMonthGroup\'s existing abbreviation table still resolves them. One sampled item ("Junio 11, 2026 / mayo, 2027") has no end day at all — genuinely too irregular to regex, correctly falls through to null/Haiku\'s own interpretation of the raw daysRegex text rather than forcing a match.\n\nDescription: no prose on the listing itself — recovered from each detail page\'s `content__excerpt` div (confirmed against 2 real detail pages), which includes the full body (opening text + "Sobre el curador" + artist list for the sampled item) — same "capture the whole prose container" posture as mnba.gob.cl/museoregionalaysen.gob.cl\'s "text-long" div. "10:15 a 18:45 horas" on the listing is the museum\'s own daily opening hours, not a per-exhibition inauguración time (same distinction as parquecultural.cl\'s meta.hora_de_inicio) — no openingTimeExtractor, since no confirmed "Inauguración: <fecha> <hora>" phrasing was found on either sampled detail page.\n\nReal bug found building this against the live page (2026-08-08): the blockRegex\'s lookahead terminator was first guessed as `<section class="section--partners">`, which never actually appears on the real page — with no real terminator, the LAST exhibition\'s block silently swallowed the rest of the page (cclm.cl\'s trailing undated "Cine en Chile"/"Viajes en papel" thematic grid, `<article class="box ...">` cards) into its own non-greedy match. Harmless on this specific page (titleLinkRegex only takes the first match per block, so the last real exhibition still extracted correctly), but a real risk on principle for any future page shape. Fixed with the actual terminator confirmed against the live HTML (`<article class="box `, the real point where the asymmetric list ends) — verified all 6 real listed exhibitions extract as 6 separate items, not 5.',
    lastReviewedAt: "2026-08-08",
    extractor: {
      kind: "articleList",
      blockRegex:
        /<div class="module--asymmetric(?: right)?"[^>]*>([\s\S]*?)(?=<div class="module--asymmetric(?: right)?"[^>]*>|<article class="box )/g,
      titleLinkRegex: /<h3 class="module--asymmetric__title">\s*<a href="([^"]+)"[^>]*>\s*([^<]*?)\s*<\/a>\s*<\/h3>/,
      daysRegex: /class="calendar">([^<]+)<\/span>/,
      // Real markup, confirmed 2026-08-08: three separators across real
      // sampled items ("/", "-", "a"), full Spanish month names (only the
      // first 3 letters captured — see resolveMonthGroup, extractors.ts).
      dateRangeExtractor: {
        pattern:
          /(?<startMonth>[a-zé]{3})[a-zé]*\s+(?<startDay>\d{1,2})\s+(?:\/|-|a)\s+(?<endMonth>[a-zé]{3})[a-zé]*\s+(?<endDay>\d{1,2}),?\s*(?<year>\d{4})/i,
      },
    },
    fixedLocation: { location: "Santiago", placeName: "Centro Cultural La Moneda" },
    descriptionExtractor: {
      pattern: /<div class="content__excerpt">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://dieecke.art/exhibiciones/",
    note: 'Die Ecke, a real contemporary-art gallery in Providencia, Santiago — evaluated at the user\'s request 2026-08-08. WordPress, real "exhibiciones" custom post type via /wp-json/wp/v2/exhibiciones, but — same shape as cclm.cl — the REST API never gives real run dates, only a coarse "year" taxonomy (fecha_exhibiciones) and WordPress\'s own post date/modified; the real per-item date range only exists as listing display text, so this uses the plain HTML articleList path.\n\n**Real, important structural finding: Die Ecke has TWO physical locations, Santiago AND Barcelona** (footer confirms both addresses) — NOT a simple single-comuna fixedLocation source without extra care. Each listing item states "Sede Santiago" or "Sede Barcelona" right after its date. A Barcelona exhibition would be genuinely out of scope (Caldearte is Chile-only, same country-scope precedent as casablancacentrocultural.com\'s Perú rejection) — rather than trust Haiku\'s own scope judgment to catch a country mismatch (this project\'s consistent posture is to make anything regex-determinable deterministic, not delegated), blockRegex itself requires "Sede Santiago" to appear via a lookahead right after the opening tag, so a Barcelona-sede block never gets captured as an item at all — confirmed against the real live page (1 real Santiago item extracted, the 1 real Barcelona item correctly excluded).\n\nListing markup is clean (WordPress + Elementor page builder, but this specific listing block isn\'t Elementor-generated soup): `<div class="col-sm-6"><a href="..." title="..."><div class="exhibicion" style="background-image:url(...)"></div><h2>Title</h2></a><p>Artist<br>DD de MES al DD de MES de YYYY<br>Sede X</p></div>` — same CSS-background-image thumbnail pattern as cclm.cl (extractImgTags\'s background-image detection, added for that source, applies here unchanged). Dates: "23 de junio al 31 de agosto de 2026" — day + "de" + full Spanish month (first 3 letters captured) + "al" + day + "de" + full month + "de" + a single shared year — clean and consistent across every sampled item, no irregular cases found (unlike cclm.cl).\n\nDescription: no prose on the listing — recovered from each detail page\'s `dieecke-overflow` div (confirmed against the one real sampled detail page), matching the REST API\'s own `content.rendered` almost exactly (confirmed by comparison) — same "capture the whole prose container" posture as every other detail-page-description source.\n\n**Real bug found building this, fixed generically, not dieecke.art-specific**: `extractors.ts`\'s own `decodeHtmlEntities` (used for titles and image URLs) only ever covered a handful of named entities (`&amp;`/`&quot;`/`&#39;`/`&lt;`/`&gt;`) — this source\'s titles use `&#8211;` (a numeric en-dash reference), which passed through undecoded. `lib/description-extract.ts` already had the fix for this exact class of bug (added 2026-07-28 for centronacionaldearte.cultura.gob.cl\'s numeric entities) but it was never backported to this sibling copy — now it has the same numeric hex/decimal resolution, benefiting every source\'s titles/image URLs, not just this one.\n\nNo openingTimeExtractor — no confirmed "Inauguración: <fecha> <hora>" phrasing found on the one sampled detail page (only general prose describing the show "inaugurating," and the gallery\'s own generic weekly opening hours, unrelated to any specific exhibition).',
    lastReviewedAt: "2026-08-08",
    extractor: {
      kind: "articleList",
      // Positive lookahead requiring "Sede Santiago" within the block —
      // see the note above: this source spans two countries, and a
      // Barcelona item must never be captured as an item at all, not just
      // hoped-away by Haiku's own scope judgment.
      blockRegex: /<div class="col-sm-6">(?=[\s\S]*?Sede Santiago)([\s\S]*?)(?=<div class="col-sm-6">|<\/div>\s*<\/div>\s*<\/div>\s*<\/div>)/g,
      titleLinkRegex: /<a href="([^"]+)"[^>]*>[\s\S]*?<h2>([^<]*)<\/h2>/,
      // The block's own <p> is "Artist<br>DateRange<br>Sede X" — the
      // SECOND segment (between the first and second <br>) is the date.
      daysRegex: /<p>[^<]*<br>([^<]+)<br>/,
      dateRangeExtractor: {
        pattern:
          /(?<startDay>\d{1,2})\s+de\s+(?<startMonth>[a-zé]{3})[a-zé]*\s+al\s+(?<endDay>\d{1,2})\s+de\s+(?<endMonth>[a-zé]{3})[a-zé]*\s+de\s+(?<year>\d{4})/i,
      },
    },
    fixedLocation: { location: "Santiago", placeName: "Die Ecke" },
    descriptionExtractor: {
      pattern: /<div class="dieecke-overflow">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://www.espacioo.com/exhibitions/",
    note: 'Espacio O, a real gallery in Santiago, Chile — evaluated at the user\'s request 2026-08-08, added anyway per their own explicit call despite the caveat below. Runs on Artlogic (a specialized art-gallery site platform — the first source on this platform, not WordPress like every other source so far).\n\n**Real caveat, not yet resolved**: at evaluation time, `/exhibitions/` had ZERO current exhibitions — the page goes straight to "Pasadas" (past), and the most recent one had already closed months before. This extractor is built and verified against the real "Pasadas" markup (4 real past items, fully confirmed), on the assumption that a "Current" section — once Espacio O has one again — renders with the same per-item card template (a reasonable inference for a templated CMS, not custom code, but genuinely UNVERIFIED — no live current example existed to check against). Revisit once this gallery has a real current show, same posture as fme.cl\'s "revisit once updated" note.\n\nMarkup: `<li ... data-width="N" data-height="N">...</li>` per item (blockRegex tolerates OTHER attributes/classes anywhere in the tag — real bug found building this: the LAST item\'s `<li>` also had `class="last"` inserted before data-width, and a rigid `<li\\s+data-width=...` pattern silently dropped it, extracting 3 items instead of 4). Title/link: `<a href="...">...<h2>Title</h2></a>`. Image: a real `<img>` with `data-src` (lazy-load, already handled by extractImgTags\'s existing data-src precedence — no new capability needed). Date: `<span class="date">DD Mes[ YYYY] - DD Mes YYYY</span>` — the START year is only stated when it differs from the end year (cross-year exhibitions state both; same-year ones state it once, at the end) — dateRangeExtractor\'s `year` group (not `endYear`) is what makes both shapes resolve correctly, same shared-year-fallback mechanism molinomachmar.cl already established. Description: real prose already in the listing (`<span class="description prose">`, truncated with "..." — same tradeoff molinomachmar.cl\'s own listing excerpt already accepts), no detail-page fetch needed. No openingTimeExtractor — no "Inauguración" phrasing found on the one sampled detail page.\n\n**Real bug found and fixed generically, not espacioo.com-specific**: this source\'s description surfaced that `collapseWhitespace` (used for every articleList field except title — daysRegex/placeRegex/descriptionRegex) never decoded HTML entities at all, unlike `title`\'s own explicit decodeHtmlEntities wrap — espacioo.com\'s real description shipped literal "&oacute;n"/"&iacute;a" text. Fixed by having collapseWhitespace decode entities itself (strip tags first, decode after — same order lib/description-extract.ts\'s own stripTagsAndCollapse already uses), and consolidated this file\'s own separate, now-redundant SPANISH_HTML_ENTITIES/htmlToPlainText (added 2026-07-28 for chilecultura.gob.cl, wordpressRestApi descriptions only) into the same decodeHtmlEntities table — one copy instead of two silently drifting ones.',
    lastReviewedAt: "2026-08-08",
    extractor: {
      kind: "articleList",
      blockRegex: /<li[^>]*data-width="\d+"[^>]*>([\s\S]*?)<\/li>/g,
      titleLinkRegex: /<a href="([^"]+)"[^>]*>[\s\S]*?<h2>([^<]*)<\/h2>/,
      daysRegex: /<span class="date">([^<]+)<\/span>/,
      descriptionRegex: /<span class="description prose">([\s\S]*?)<\/span>/,
      // The start year is only stated for a real cross-year exhibition
      // ("3 Diciembre 2025 - 31 Marzo 2026") — a same-year one states it
      // once, at the end, only ("29 Mayo - 31 Agosto 2025"). Naming the
      // trailing year "year" (not "endYear") is what makes extractDateRange
      // correctly fall back to it for BOTH the start and end date in the
      // same-year case, while a real startYear still wins when present.
      dateRangeExtractor: {
        pattern:
          /(?<startDay>\d{1,2})\s+(?<startMonth>[a-zé]{3})[a-zé]*(?:\s+(?<startYear>\d{4}))?\s+-\s+(?<endDay>\d{1,2})\s+(?<endMonth>[a-zé]{3})[a-zé]*\s+(?<year>\d{4})/i,
      },
    },
    fixedLocation: { location: "Santiago", placeName: "Espacio O" },
  },
  {
    url: "https://galeriapready.cl/exhibiciones",
    note: 'Galería Patricia Ready, Vitacura — real gallery with two rooms (Sala Ginkgo / Sala Araucaria), evaluated at the user\'s request 2026-08-10. Runs on Webflow, with the listing rendered as a "Tabs" widget: one tab per YEAR (2018-2026), but Webflow renders every tab\'s content in the raw HTML at once (not JS-loaded on click) — a single fetch of `/exhibiciones` yields all ~67 items across every year, not just the current one. Deliberately NOT bounded to just the active/current tab: no robust, maintainable regex bounding was found (the only real option was an unbounded-length lookbehind spanning the whole page, which is exactly the kind of fragile cleverness this codebase avoids elsewhere) — accepted as a one-time cost on the first run (old items get correctly rejected by Haiku for being years in the past, same as any other real-but-outdated candidate; the pre-curation excludedSourceUrls cache means subsequent weekly runs only ever see genuinely new items).\n\nMarkup: `<a href="/exhibition/slug" class="exhib-tabs-item w-inline-block">...<div class="exhib-tab-title">Title</div><div class="exhib-tab-descr">DATE</div>...</a>` — up to 3 "exhib-tab-descr" divs per item (date, then an optional status label "Próximamente"/"En curso", then an optional Sala name), but only the FIRST is captured (daysRegex matches the first non-"w-dyn-bind-empty" one) — the other two are display-only convenience labels, not load-bearing for curation. The listing\'s own date is in ENGLISH ("August 26, 2026", "July 22, 2026") — Spanish month abbreviations (ES_MONTH_ABBR, extractors.ts) don\'t apply, so no dateRangeExtractor is set here; the raw text (with its real, reliable YEAR) is left as rawDateText for Haiku to interpret, grounded by the real quote.\n\n**Real inconsistency found, the reason there\'s no openingTimeExtractor/detailDateRangeExtractor here**: the detail page\'s own rich-text write-up states a real "Inauguración: [weekday] DD de MES HH:MM hrs" / "Exposición abierta hasta: DD de MES" pair — day+month only, no year, in Spanish — that LOOKS like a clean fit for the existing openingTimeExtractor + its inferYear fallback (same mechanism uchile.cl\'s "esperamos este miércoles..." phrasing already uses). Tried it, verified against 2 real detail pages — and found the DETAIL PAGE\'S own inauguración date can flatly DISAGREE with the LISTING\'s own date field for the same exhibition ("Martín Daiber - Primavera": listing said "July 13, 2026", detail page said "Inauguración: miércoles 10 de junio 18:00 hrs" — June 10, a full month earlier). Worse, inferYear\'s 60-day-past tolerance (tuned for uchile.cl\'s rolling 30-day agenda, where an event is never more than a few weeks out) rolled a real "En curso" (currently running) exhibition\'s June opening forward to 2027 when tested against an August reference date, since by the time a multi-week-long exhibition is still running, its OWN opening can easily be 60+ days in the past — a materially different temporal profile than the rolling-agenda sources this inference was built for. Given the source\'s own two fields can disagree, and the shared year-inference heuristic doesn\'t fit this gallery\'s longer exhibition-run length, deterministically merging them risked writing a confidently-wrong date — safer to leave full date interpretation (including reconciling the listing vs. detail-page discrepancy) to Haiku, backed by the mandatory quote-grounding check, than to risk silent corruption.\n\nDescription: real curatorial write-up recovered from the detail page\'s `<div class="w-richtext">` block, cut off right before "Contacto prensa" (present on every real write-up, absent on an empty/not-yet-written one — matched WITHOUT anchoring to `<p>` immediately before it, since some pages wrap it in `<strong>` and some don\'t: anchoring broke silently on "Martín Daiber - Primavera" specifically until loosened). Real limitation, not fixed: this same richtext block also contains the artist\'s full biography/CV and contact info with no HTML boundary separating it from the exhibition\'s own description — the recovered text is real (not fabricated) but includes more than a strict "exhibition description" would.\n\nAn item whose exhibition hasn\'t been written up yet ("Próximamente", far future) has a completely EMPTY richtext block on its detail page — descriptionExtractor correctly yields nothing for those; Haiku curates on title + listing date alone.',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /(<a href="\/exhibition\/[^"]+" class="exhib-tabs-item w-inline-block">[\s\S]*?<\/a>)/g,
      titleLinkRegex: /<a href="([^"]+)"[^>]*>[\s\S]*?exhib-tab-title">([^<]*)</,
      daysRegex: /class="exhib-tab-descr">([^<]*)</,
      // Real gap found 2026-08-17, auditing a week of rejections: ~54 of
      // this run's items were artist-roster/profile entries with a
      // genuinely empty exhib-tab-descr (no date anywhere for these, not
      // even on their own detail page) — Haiku correctly rejected every
      // one ("Text contains only artist name... no date"), but that still
      // costs a real judgment call every ~90 days forever (the rejected-
      // candidate dedup window), for items that can never structurally
      // become approvable. skipIfNoDate drops them before they ever reach
      // Haiku at all.
      skipIfNoDate: true,
    },
    fixedLocation: { location: "Vitacura", placeName: "Galería Patricia Ready" },
    descriptionExtractor: {
      pattern: /class="[^"]*\bw-richtext\b[^"]*">([\s\S]*?)Contacto prensa/,
    },
  },
  {
    url: "https://www.aninatgaleria.org/2026-1",
    note: 'Aninat Galería, Vitacura — real gallery, evaluated at the user\'s request 2026-08-10. Squarespace site; the listing is a "summary block" gallery grid.\n\nMarkup: the item\'s image-link anchor conveniently carries BOTH the real title (`data-title="..."`, HTML-entity-encoded) AND the detail-page href in one tag — `<a href="/exhibiciones-2026-aux/slug" class="summary-thumbnail-container..." data-title="Artist | &quot;Show&quot;">...<img data-src="...">...</a>` — captured as the whole block so extractImgTags\' generic data-src precedence picks up the same real photo, no separate titleLinkRegex/img-tag hunting needed.\n\n**Real trap found and avoided: the listing\'s own `<time datetime="...">` is NOT the exhibition\'s date.** It looked exactly like mnba.gob.cl/mallecoescultura.cl\'s reliable `dayIso` shorthand (`<time class="summary-metadata-item summary-metadata-item--date" datetime="2026-08-05">5 de agosto de 2026</time>`) — but cross-checking against the exhibition\'s own detail page proved it\'s the Squarespace BLOG POST\'s publish timestamp, not the inauguración date: "Magdalena Correa | KOS" listed `datetime="2026-08-05"`, while its own detail page states in real prose "La inauguración se realizará el jueves 13 de agosto a las 18:30 horas" — 8 days later. Had this been trusted as `dayIso`, every exhibition on this source would have shipped a systematically wrong date. No daysRegex/dateRangeExtractor set at all — Haiku sees no listing-level date signal (deliberately; exposing the misleading timestamp risked Haiku confidently confirming the WRONG date itself, which would then skip enrichCandidates\' own openingTimeExtractor recovery entirely, since that only runs when `!c.openingTimeConfirmed`).\n\n**Also tried and reverted: openingTimeExtractor for the detail page\'s real "inaugurará ... el [weekday] DD de MES a las HH:MM horas" sentence.** The pattern itself works (verified against 2 real pages) and correctly resolves the CURRENT exhibition\'s year via inferYear. But this source\'s items run on a roughly monthly cadence, and testing an OLDER, already-closed item (a March opening, tested against an August reference date — the realistic shape of the FIRST run, which curates every item on the page at once regardless of age) showed inferYear\'s 60-day-past tolerance rolling it forward a full YEAR, to 2027 — turning a genuinely past, closed exhibition into what looks like a real upcoming one. That\'s a worse failure than galeriapready.cl\'s own inferYear finding (a real quote silently landing on the wrong year for a still-open show): here it risked fabricating an entirely fake future event on the live site. Reverted — no openingTimeExtractor at all; the real "inaugurará..." sentence still reaches Haiku via descriptionExtractor below, so the date isn\'t lost, just no longer resolved by code with a mechanism proven unsafe for this source\'s exhibition-run cadence.\n\nDescription: the detail page\'s real prose is split across MULTIPLE Squarespace text blocks interleaved with image blocks (a short title-header block first, THEN the block containing the real "inauguración..." sentence, THEN more prose) — no single clean div wraps just "the description". Captured from the first `data-sqsp-text-block-content` marker through to `BlogItem-share` (a stable end-of-article marker, confirmed present on every sampled page) instead, sweeping in every interleaved block; image tags contribute no stray text once stripped, so this is safe and gives Haiku the real inauguración sentence for grounding. Same known, unfixed limitation as galeriapready.cl: also includes the artist\'s full bio, not just the exhibition write-up.',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /(<a\s+href="(\/exhibiciones[^"]+)"\s+class="\s*summary-thumbnail-container[\s\S]*?<\/a>)/g,
      titleLinkRegex: /href="([^"]+)"[\s\S]*?data-title="([^"]*)"/,
    },
    fixedLocation: { location: "Vitacura", placeName: "Aninat Galería" },
    descriptionExtractor: {
      pattern: /data-sqsp-text-block-content>([\s\S]*?)BlogItem-share/,
    },
  },
  {
    url: "https://www.estacionmapocho.cl/?page_id=16",
    note: 'Centro Cultural Estación Mapocho, Santiago — evaluated at the user\'s request 2026-08-10. Custom WordPress theme, a dedicated "Artes Visuales" listing (not a mixed cultura category — good density: 5/6 sampled items were real exhibitions, only 1 a workshop, which Haiku\'s own scope judgment should catch on its own merits like any other real-but-out-of-scope candidate). Only page 1 of the listing\'s pagination (7 pages total) is fetched — deliberately NOT walking all 7 pages the way artes.uchile.cl\'s additionalPages does: items are already roughly chronological, and page 1 alone covers 6 months of real shows (Jan-Jun 2026 at eval time), matching this project\'s posture against pulling in a full historical archive when a source\'s own default ordering already surfaces what\'s current.\n\nListing gives a real title, image, and a coarse `MM/YYYY` date field (e.g. "03/2026", captured via daysRegex) — cross-checked against 2 real detail pages and confirmed to be a genuine editorially-set "month this exhibition happens" field (not a CMS/blog-publish-date trap like aninatgaleria.org\'s own `<time>` turned out to be): "Sueños" listed 03/2026, its detail page opens "En marzo, el Centro Cultural Estación Mapocho recibe...— Del 12 de marzo al 24 de mayo"; "Kadogo..." listed 01/2026, detail page confirms a January-into-March run ("hasta el 8 de marzo"). Left as rawDateText only (no dateRangeExtractor) — a month alone can\'t build a real day-precision ISO date without fabricating a day.\n\n**No openingTimeExtractor/detailDateRangeExtractor**: sampled 4 real detail pages, found no "Inauguración: <fecha> <hora>" phrasing on any of them (consistent with a real Tavily-discovered candidate from this same domain, curated earlier the same day via the regular per-comuna path — "Tiempo entre puntadas" — which Haiku itself noted had "inauguración el 8 de agosto sin hora exacta"). The real day-level date text DOES exist on the detail page (next to a calendar icon, `<div class="w90">`), but its phrasing is genuinely inconsistent across items — a full "Del D de MES al D de MES" range for one exhibition, just "hasta el D de MES" (no start at all) for another — the same class of cross-item inconsistency that ruled out a rigid dateRangeExtractor for galeriapready.cl and an openingTimeExtractor for aninatgaleria.org. Rather than risk a pattern that silently mishandles whichever shape it wasn\'t built against, that real day-level text is folded into descriptionExtractor below instead, so Haiku still sees and can ground a quote from it — interpretation, not extraction, handles the shape variance.\n\nDescription: captured from the calendar-icon row through the end of the real prose block (`<div class="w40">`, confirmed to hold ONLY the curatorial write-up — no nested divs, no artist-bio bleed the way galeriapready.cl/aninatgaleria.org both have). Real, harmless noise: the page duplicates this same location/date/hours block for a mobile layout variant, so the captured text repeats "Del 12 de marzo al 24 de mayo"-style fragments twice — not a bug, doesn\'t affect grounding (a real quote still matches; Haiku isn\'t confused by the same true fact stated twice).',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /(<div class="eventosPosts">[\s\S]*?<\/a>\s*<\/div>)/g,
      titleLinkRegex: /<a href="([^"]+)">[\s\S]*?<h2>([^<]*)<\/h2>/,
      daysRegex: /bi-calendar4-week[\s\S]*?w90"><p>([^<]*)<\/p>/,
    },
    fixedLocation: { location: "Santiago", placeName: "Centro Cultural Estación Mapocho" },
    descriptionExtractor: {
      pattern: /(bi-calendar4-week[\s\S]*?<div class="w40">[\s\S]*?<\/div>)/,
    },
  },
  {
    url: "https://factoriasantarosa.cl/exposiciones",
    note: 'Factoría Santa Rosa, Santiago — evaluated at the user\'s request 2026-08-10. WordPress + Elementor + JetEngine (a common combo for CMS-driven listing grids) — a genuinely clean, fully-structured source, unlike the three sources added earlier the same session (galeriapready.cl, aninatgaleria.org, estacionmapocho.cl), all of which had to leave date interpretation to Haiku after finding real inconsistencies. This one has NEITHER problem: the listing itself has zero date info at all (title/image/link only — nothing to mistake for a real date), and the detail page\'s date fields are fully structured, machine-readable, and consistent across every sampled item (4 real detail pages checked, including one — "diga-queer-con-la-lengua-afuera" — with a genuinely empty end-date field, which the extractor correctly returns null for rather than guessing).\n\nListing markup: two adjacent JetEngine widgets share the same href — `<a href="/exposiciones/slug" class="jet-listing-dynamic-image__link"><img src="..."></a>` immediately followed by `<a href="/exposiciones/slug" class="jet-listing-dynamic-link__link"><span class="jet-listing-dynamic-link__label">TITLE</span></a>` — captured as one block spanning both, same "single anchor pair, same href" shape as aninatgaleria.org\'s own listing. All 26 items live on one page (no pagination) — NOT chronologically ordered (a 2024 exhibition appeared near the top, ahead of a 2025 one), so every item gets curated on the first run; acceptable at this size (unlike galeriapready.cl\'s ~67-item, 9-tab archive).\n\n**Real, fully deterministic date recovery** (`detailDateRangeExtractor`, matching mssa.cl\'s own precedent): the detail page has explicit "Inicio"/"Termino" labels next to `<div class="jet-listing-dynamic-field__content">DD-MM-YYYY</div>` values. Deliberately does NOT anchor on the "Inicio" label text itself — the site\'s own nav menu also contains a link literally labeled "Inicio" ("Home" in Spanish), which a naive label-anchored regex matched first, on the wrong occurrence, in real testing. Anchors on two CONSECUTIVE `jet-listing-dynamic-field__content` values matching the `DD-MM-YYYY` shape instead — safe because the description field (recovered separately, see below) also uses this exact CSS class but never starts with a bare date-shaped string (it opens with a `<p>` tag), so there\'s no risk of the date pattern accidentally matching into the description or vice versa.\n\nDescription: recovered from the SAME `jet-listing-dynamic-field__content` class, disambiguated from the date fields by anchoring on the "Descripción" heading that precedes it (`<h5>...Descripción</h5>`) — real prose, cleanly bounded (closes at its own `</div></div></div>`, no bio-bleed the way galeriapready.cl/aninatgaleria.org both have).',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex:
        /(<a href="(https:\/\/factoriasantarosa\.cl\/exposiciones\/[^"]+)" class="jet-listing-dynamic-image__link">[\s\S]*?jet-listing-dynamic-link__label">[^<]*<\/span>\s*<\/a>)/g,
      titleLinkRegex: /<a href="([^"]+)"[\s\S]*?jet-listing-dynamic-link__label">([^<]*)<\/span>/,
    },
    fixedLocation: { location: "Santiago", placeName: "Factoría Santa Rosa" },
    detailDateRangeExtractor: {
      pattern:
        /jet-listing-dynamic-field__content"\s*>(?<startDay>\d{1,2})-(?<startMonth>\d{1,2})-(?<startYear>\d{4})<[\s\S]*?jet-listing-dynamic-field__content"\s*>(?<endDay>\d{1,2})-(?<endMonth>\d{1,2})-(?<endYear>\d{4})</,
    },
    descriptionExtractor: {
      pattern: /Descripción<\/h5>[\s\S]*?jet-listing-dynamic-field__content"\s*>([\s\S]*?)<\/div><\/div><\/div>/,
    },
  },
  {
    url: "https://centex.cultura.gob.cl/category/muestras-y-exposiciones/",
    note: 'Centex, Valparaíso — Ministerio de las Culturas, evaluated at the user\'s request 2026-08-10 (same WordPress theme family as centronacionaldearte.cultura.gob.cl / CNAC, added 2026-07-28 — see that entry\'s own note). Added despite a real, flagged density concern: of 12 sampled posts in this category, only ~7-8 were genuine exhibition announcements/recaps — the rest were coverage of Feria Sobreimpresiones (a graphic-arts FAIR, not an exhibition), a Feria de Artes y Oficios (crafts fair), an interview about that fair, and a recap of a school group visiting an already-covered exhibition. User confirmed "agrega" after reviewing this density finding — Haiku\'s own scope judgment is relied on to filter the fair/interview/recap noise, same posture as any other source with imperfect density.\n\nListing markup: `<a class="b2" href="...">` wraps an image plus `<div class="info"><span class="b2fecha">DATE</span>TITLE</div>` — captured as one block. No dateRangeExtractor: `b2fecha` is confirmed to be the post\'s PUBLISH date, not the exhibition\'s own date (same trap as aninatgaleria.org\'s `<time>` — cross-checked directly: "Centex inaugura exposición póstuma de Juan Castillo" listed `7 julio, 2026`/`5 julio, 2026`-style publish text while its detail page states the real opening as "sábado 11 de julio" — days later, for the same post).\n\n**No openingTimeExtractor either — a fourth same-session confirmation of the inconsistent-phrasing pattern**: the Juan Castillo detail page has a clean `*Inauguración: sábado 11 de julio, 12:00 horas` line, but a second sampled page ("ParvuArt Gallery") has an entirely different shape with no "Inauguración" label at all — `"Desde este martes 4 y hasta el domingo 9 de agosto permanecerá abierta..."`. Same class of per-item inconsistency already found for galeriapready.cl/aninatgaleria.org/estacionmapocho.cl this session — left to Haiku+grounding via descriptionExtractor instead of a regex tuned to only the first shape sampled.\n\nDescription: the real article body (`<div class="container single-content fitvids">`) is NOT safely boundable by a simple "first closing </div>" rule — real testing found genuinely nested `<div>` blocks inside the prose itself (embedded `wp-block-media-text` image-with-caption blocks mid-article), so a naive bound would cut the real content off far too early. Properly closing this div requires actual nesting-depth tracking, which a single regex can\'t do — bounded instead on the reliable `</main>` tag that closes the whole content area on every sampled page, confirmed (via the same nesting-depth check, done manually) to land at exactly the same real end-of-article point without ever sweeping into the site-wide footer/address block that sits just outside `</main>`.',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /(<a class="b2" href="([^"]+)">[\s\S]*?<\/a>)/g,
      titleLinkRegex: /href="([^"]+)"[\s\S]*?<\/span>([^<]*)<\/div>/,
    },
    fixedLocation: { location: "Valparaíso", placeName: "Centex" },
    descriptionExtractor: {
      pattern: /single-content fitvids">([\s\S]*?)<\/main>/,
    },
  },
  {
    url: "https://www.museoschile.gob.cl/cartelera/red-nacional",
    note: 'Red Nacional de Museos (Ministerio de las Culturas) — evaluated at the user\'s request 2026-08-10. A national aggregator spanning many individual SNPC/Drupal-platform museum sites (the SAME underlying CMS/template already known from mnba.gob.cl, museoregionalaysen.gob.cl, museodeancud.gob.cl) — but this specific "Red Nacional" view mixes disciplines: natural history, zoology, anthropology, and general archives alongside actual visual-art exhibitions, since it aggregates ALL museums in the national network, not just art ones.\n\n**Real, deterministic scope filter, not left to Haiku**: each item carries its own genuine, structured `field--name-field-tematica` tag ("Ciencia", "Zoología", "Antropología", "Ciencias Naturales", "Archivos", "Artes visuales", "Exposición" — 7 distinct values sampled, 4 of 10 sampled items "Artes visuales"/"Exposición"). blockRegex requires the tematica to be "Artes visuales" or the generic "Exposición" via a positive lookahead (same technique as dieecke.art\'s country-scope filter) — a real "Micromundos, ciencia y arte en tus manos" (tagged "Ciencia") and "Mariposas y Polillas, Colores en Movimiento" (tagged "Zoología") were both correctly excluded before ever reaching Haiku, rather than trusting its own scope judgment to catch obviously-out-of-discipline content downstream.\n\n**Real bug found and fixed building this filter**: the first version\'s lookahead, `(?=[\\s\\S]*?field--name-field-tematica">...)`, scans forward UNBOUNDED — it found a match if "Artes visuales"/"Exposición" appeared ANYWHERE later in the entire remaining document, including inside a completely different, LATER item\'s own block, not just the current one. Against the real page this barely filtered anything (an early Ciencia/Zoología item still passed as long as some later item in the feed happened to be real art). Fixed by bounding the lookahead to stop at the next `<div class="views-row">` — `(?=(?:(?!<div class="views-row">)[\\s\\S])*?field--name-field-tematica">...)` — so it only matches tematica text belonging to the CURRENT item.\n\n**Real, fully deterministic date range** — the cleanest of any source added this session: `<time>DD/MesCompleto/YYYY</time> hasta el <time>DD/MesCompleto/YYYY</time>`, full Spanish month names (first 3 letters resolve via the existing ES_MONTH_ABBR table), always both start and end present, consistent across every sampled item — no inconsistent-phrasing problem here at all, unlike galeriapready.cl/aninatgaleria.org/estacionmapocho.cl/centex.cultura.gob.cl earlier the same session.\n\nNo `fixedLocation` — a genuine multi-institution, multi-comuna aggregator (Valparaíso, Santiago, ...), same posture as arteinformado.com/chilecultura.gob.cl. Each item does carry a real per-item address (`field--name-field-direccion`, e.g. "Condell 1546, Valparaíso, Chile."), captured via `placeRegex` as real, grounded text for Haiku\'s own comuna judgment — not fabricated, just not deterministically parsed into a canonical comuna here.\n\n**Known overlap, not a bug**: Museo Nacional de Bellas Artes items (e.g. "Roberto Matta. Abrir la mirada") appear both here AND via the existing dedicated mnba.gob.cl source — same real sourceUrl on both, so the existing cross-run dedup (title/sourceUrl/location-date matching, run.ts) collapses them into one row, no duplicate risk. The real incremental value of this source is the OTHER institutions it surfaces that don\'t have their own dedicated entry yet (confirmed here: Biblioteca Nacional).\n\nNo descriptionExtractor: the listing itself already gives title + full real date range + real address, a reasonably strong basis for curation on its own; a shared detail-page description container wasn\'t found consistently across the different institutions\' own sites in the time spent looking (unlike mnba.gob.cl\'s own dedicated entry, whose one single site\'s `text-long` container is already confirmed).\n\nOnly the first page (`?page=0`, Drupal\'s standard zero-indexed pager) is fetched — 10 items on the sampled page, no additionalPages configured, matching this project\'s posture against unbounded pagination when the first page already surfaces genuinely current content.',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex:
        /<div class="views-row">(?=(?:(?!<div class="views-row">)[\s\S])*?field--name-field-tematica">(?:Artes visuales|Exposición)<)([\s\S]*?)(?=<div class="views-row">|$)/g,
      titleLinkRegex: /<h2 class="destacado__title"><a href="([^"]+)">([^<]*)<\/a><\/h2>/,
      placeRegex: /field--name-field-direccion">\s*([^<]*?)\s*<\/div>/,
      dateRangeExtractor: {
        pattern:
          /<time>(?<startDay>\d{1,2})\/(?<startMonth>[a-zé]{3})[a-zé]*\/(?<startYear>\d{4})<\/time>\s*hasta el\s*<time>(?<endDay>\d{1,2})\/(?<endMonth>[a-zé]{3})[a-zé]*\/(?<endYear>\d{4})<\/time>/i,
      },
    },
  },
  {
    url: "https://fundaciongasco.cl/estado/actual/",
    note: 'Sala GASCO Arte Contemporáneo, Santiago Centro (metro Plaza de Armas) — evaluated at the user\'s request 2026-08-10. WordPress with a real dedicated "exposicion" custom post type, and a real "Temporada Actual" (current season) archive view — small (3 items at eval time) but fully in-scope, no density/discipline filtering needed at all (unlike museoschile.gob.cl\'s Red Nacional or centex.cultura.gob.cl earlier the same session).\n\nListing gives real title/artist/image plus only a coarse "Mon YYYY" date (e.g. "Mar 2026") — left as rawDateText, not structurally parsed (a bare month+year can\'t build a real day without fabricating one, same reasoning as estacionmapocho.cl\'s own MM/YYYY field).\n\n**Real, fully deterministic date recovery** (`detailDateRangeExtractor`, matching mssa.cl/factoriasantarosa.cl\'s own precedent): the detail page has an explicit `<li><span class="key">Fecha:</span> <span class="value">DD/MM/YYYY - DD/MM/YYYY</span></li>` spec line — clean DD/MM/YYYY range, confirmed consistent across all 3 sampled items (Tierra Velada, Jean Petitpas, Pintar en fragmentos), no per-item phrasing variance found this time.\n\nDescription: `<div class="col-right">` on the detail page holds only the real curatorial write-up (confirmed no nested divs, same "first closing </div>" safety as mnba.gob.cl\'s own descriptionExtractor).',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="expo-item ">([\s\S]*?)<\/div>\s*<\/div>/g,
      titleLinkRegex: /<h2><a href="([^"]+)"[^>]*>([^<]*)<\/a><\/h2>/,
      daysRegex: /class="date">([^<]*)<\/p>/,
    },
    fixedLocation: { location: "Santiago", placeName: "Sala GASCO Arte Contemporáneo" },
    detailDateRangeExtractor: {
      pattern:
        /Fecha:<\/span>\s*<span class="value">(?<startDay>\d{1,2})\/(?<startMonth>\d{1,2})\/(?<startYear>\d{4})\s*-\s*(?<endDay>\d{1,2})\/(?<endMonth>\d{1,2})\/(?<endYear>\d{4})/,
    },
    descriptionExtractor: {
      pattern: /<div class="col-right">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://aldeaencuentro.cl/category/catalogos-gae/",
    note: 'GAE — Galería Aldea del Encuentro, La Reina, Santiago (Corporación Aldea del Encuentro) — evaluated at the user\'s request 2026-08-10. Real, dedicated "Catálogos GAE" category — good density, 10/10 sampled posts were genuine, distinct visual-art exhibitions with substantial curatorial write-ups.\n\n**No date extractor at all — searched extensively, found none to trust**: the listing\'s own post date ("Julio 28, 2026" style) is a WordPress publish date with no cross-validation either way (unlike aninatgaleria.org, where a real contradiction was found and proved the field wrong — here there was simply no explicit exhibition date ANYWHERE to compare it against). Also checked the site\'s "Próximas actividades" (upcoming activities) category, hoping for real day-precision dates: it DOES have clean, deterministic emoji-labeled fields ("📅 15 de agosto 🕚 11:00 a 13:00 hrs 📍 Galería GAE") — but that category is a general activities feed (festivals, tournaments, convocatorias, one-off workshops), not exhibition run-dates; the one art-adjacent item found there was a 2-hour companion workshop to an exhibition, not the exhibition\'s own opening/closing dates. No page on the site states an exhibition\'s actual run dates. Left entirely to Haiku, grounded by the real, substantial curatorial description recovered from the detail page.\n\nDescription: `<div class="post-body-inner">` on the detail page — real bug found while building this: the bare string "post-body-inner" also appears as a CSS selector in the page\'s own `<style>` block in `<head>`, so a naive `html.find("post-body-inner")` (or an unanchored regex) matches the WRONG, earlier occurrence. Anchored on the actual `class="post-body-inner"` attribute usage instead — confirmed this closes cleanly at its own first `</div>` with no nested divs (once anchored correctly; the earlier false match made it LOOK like there were nested divs sweeping all the way to the site footer, when the real content div was actually clean).\n\n**Real bug found and fixed generically, not aldeaencuentro.cl-specific**: `extractImgTags` (extractors.ts) only ever checked `data-src` for a lazy-loaded image URL — this site\'s theme (Sneeit) uses `data-s` instead (`src=""`, no `data-src`, real URL only in `data-s`). Added as a second precedence tier, benefiting any future source using this same convention.\n\n**Second real bug found and fixed generically, not aldeaencuentro.cl-specific**: `isJunkImage` (discover.ts) rejected a real, correctly-recovered exhibition image — `Baner-catalogo.jpg` — because its old plain substring check for "logo" matched inside "catalogo" (a common Spanish word, "catálogo"). Affected potentially any source whose real image filenames happen to contain a Spanish word with "logo" embedded. Fixed with a `\\blogo\\b` word-boundary check instead of `.includes("logo")` — still catches real logo files (`site-logo.png`, `logo.svg`), no longer false-positives on `catalogo`/`catálogo`.',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /<a[^>]*class="thumbnail item-thumbnail"[^>]*>([\s\S]*?)<div class="clear">/g,
      titleLinkRegex: /<h3 class="item-title"><a href="([^"]+)"[^>]*>([^<]*)<\/a><\/h3>/,
    },
    fixedLocation: { location: "La Reina", placeName: "GAE - Galería Aldea del Encuentro" },
    descriptionExtractor: {
      pattern: /<div class="post-body-inner">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://isabelcroxattogaleria.com/artists-exhibitions/",
    note: 'Isabel Croxatto Galería, Santiago — evaluated at the user\'s request 2026-08-10. Artlogic (same platform as espacioo.com), but a much more active gallery — 87 items total, unlike espacioo.com\'s 4.\n\n**Real scope problem found, and asked the user how to handle it before building**: this listing represents the gallery\'s ARTISTS wherever their work shows, not just the gallery\'s own space — international venues genuinely appear ("PROXYCO Gallery | New York", "La Embajada | Madrid", "ZAZ Corner | Times Square, New York"), alongside pure online/virtual shows ("Virtual Exhibition", "Online Exclusive") and items whose "subtitle" field isn\'t even a venue at all (curator/writer credits: "Curator | Leonardo Casas", "Text | César Gabler"). No single reliable per-item field distinguishes Chile-physical from international/virtual — unlike Die Ecke\'s clean "Sede Santiago" marker, there\'s no consistent country/format label to filter on with a simple positive-match regex.\n\n**Real, deterministic scope filter found on a second look, when the user asked "can this be filtered before Haiku sees it?"**: the page is organized into three named sections via real container IDs — `id="exhibitions-grid-current"`, `id="exhibitions-grid-past"`, `id="exhibitions-grid-online"` (headed by visible "CURRENT"/"PAST"/"ONLINE" labels) — same sectioning convention as mssa.cl\'s own "actuales"/"anteriores" split. Scoping to CURRENT only solves BOTH problems at once: it excludes all historical noise (85 of 87 items) AND, since the "CURRENT" section is specifically what the gallery is now promoting as its own live programming, in practice excludes the international/virtual/online residue found in the broader list (both sampled CURRENT items were real, current, plausibly-Chile shows). The remaining, small residual risk (a CURRENT item happening to be international) is left to Haiku\'s own country-scope check, same backstop every other non-fixedLocation aggregator source already relies on.\n\n**Real regex technique, not the same as a per-item positive lookahead**: unlike blockRegex tricks used elsewhere this session that filter based on a marker WITHIN each item\'s own block (dieecke.art\'s "Sede Santiago", museoschile.gob.cl\'s tematica), here CURRENT/PAST/ONLINE is a single GLOBAL section boundary that appears once, separating every item that follows it — a per-item bounded lookahead (checking only the gap between an item\'s own anchor and its own `<h2>`) doesn\'t see that boundary at all for items physically AFTER it, since the boundary sits before their own anchor tag starts, not inside their own block. First attempt (bounded lookahead, museoschile-style) matched 60 items instead of 2 — completely failed to exclude PAST. Fixed with an unbounded negative LOOKBEHIND instead — `(?<!exhibitions-grid-past[\\s\\S]*)` before the block — asserting no PAST-section marker has appeared ANYWHERE earlier in the whole document, which is exactly what "still inside the CURRENT section" means. Confirmed fast in practice (~10ms against the full ~440KB page) despite being unbounded-length, unlike the earlier concern that ruled this same technique out for galeriapready.cl\'s tab-boundary problem — worth trying again there sometime, it may have been dismissed too quickly.\n\nNo dateRangeExtractor: dates are in ENGLISH ("24 April - 23 August 2026"), same reason as galeriapready.cl — left as rawDateText. No fixedLocation — a genuine mixed-venue source even within CURRENT (own space + partner venues); real per-item subtitle text captured via placeRegex when present. No detail-page description fetch — the listing\'s own truncated excerpt (`span.description.prose`) is accepted as sufficient, same posture as espacioo.com.',
    lastReviewedAt: "2026-08-10",
    extractor: {
      kind: "articleList",
      blockRegex: /(?<!exhibitions-grid-past[\s\S]*)(<a href="\/exhibitions\/[^"]+"[^>]*>[\s\S]*?<\/a>)/g,
      titleLinkRegex: /<a href="([^"]+)"[^>]*>[\s\S]*?<h2>([^<]*)<\/h2>/,
      placeRegex: /<span class="subtitle">([^<]*)<\/span>/,
      daysRegex: /<span class="date">([^<]*)<\/span>/,
      descriptionRegex: /<span class="description prose">([\s\S]*?)<\/span>/,
    },
  },
  {
    url: "https://noticias.udec.cl/wp-json/wp/v2/posts?categories=12&per_page=20&_embed=1",
    note:
      'Universidad de Concepción — portal de noticias institucional, categoría "Cultura" (id 12) — evaluada a pedido del usuario 2026-08-13. Plain wp/v2/posts, no un feed curado de eventos (a diferencia de parquecultural.cl/chilecultura.gob.cl): mezcla teatro, orquesta/coral, cine, literatura, deportes y noticias institucionales con las exposiciones de arte visual reales — densidad cruda medida contra un año completo de posts (200 reales, 2026-08-13): solo ~17% son exposiciones dentro de alcance.\n\n**Prefiltro determinístico de keywords (includeFilter), propuesto por el usuario y verificado contra los mismos 200 posts reales**: "exposición"/"exposiciones" y "arte" (palabra completa) capturan 42/200 con precisión altísima (~93% de los que matchean "exposición" son exposiciones reales; "arte" solo tiene más ruido pero rescata hallazgos genuinos que "exposición" sola se pierde, ej. "Un lugar habitual", arte textil, que nunca dice "exposición"). Se agregó "expone/exponen" y "exhib*" para cerrar un hueco real encontrado en la misma verificación (una exposición real, "Lorena Villablanca expone en Cecal UdeC…", no matcheaba ninguna de las otras 3 formas) — con las 4 formas combinadas: 48/200 (24% del volumen crudo), tasa de falso-negativo medida de ~1 en 30. No es una decisión de alcance en sí misma — Haiku sigue juzgando todo lo que pasa el filtro con el mismo criterio de siempre; el filtro solo reduce el volumen antes de llegar a Haiku, ver extractors.ts\'s WordpressRestConfig.includeFilter.\n\nSin fixedLocation — agregador real entre 3 sedes (Concepción/Casa del Arte, Campus Chillán/Cecal, Campus Los Ángeles), cada una en su propia comuna; Haiku infiere la ubicación del texto igual que arteinformado.com/uchile.cl. Contenido real bien escrito, con fecha de inauguración explícita en prosa cuando existe (ej. "que será inaugurada este jueves 13 de agosto") — sin fecha estructurada (no hay meta fields de evento en este WordPress genérico), dejado a rawDateText como la mayoría de fuentes. Imagen vía `_embed=1` + `_embedded.wp:featuredmedia.0.source_url` (WordPress\'s built-in embedded-media expansion, no fetch de detalle aparte).\n\n`per_page=20`: ~4 posts/semana promedio medido en el mismo año de datos, 20 da ~5x margen sobre la cadencia semanal del pipeline.\n\n**Real hueco encontrado en la primera corrida real (2026-08-13)**: esta fuente reporta seguido una inauguración como historia ya pasada, sin decir cuándo exactamente abrió, pero SÍ confirma una fecha de cierre real en la prosa (ej. "permanece abierta hasta el 23 de septiembre") — enforceDateCompleteness rechazaba esto porque un cierre sin apertura no cumple ninguna de sus dos formas aceptadas. Resuelto con `publishedDateField: "date"` + discover.ts\'s fillRunStartFromPublishedDate: cuando falta runStartDate pero hay runEndDate real, usa la fecha de PUBLICACIÓN del post como inicio aproximado — dato real ya conocido, no una fecha inventada.',
    lastReviewedAt: "2026-08-13",
    extractor: {
      kind: "wordpressRestApi",
      titleField: "title.rendered",
      linkField: "link",
      imageField: "_embedded.wp:featuredmedia.0.source_url",
      descriptionField: "content.rendered",
      publishedDateField: "date",
      includeFilter: {
        pattern: /\bexposici[oó]n(es)?\b|\barte\b|\bexpon(e|en|ga)\b|\bexhib/i,
        fields: ["title.rendered", "content.rendered"],
      },
    },
  },
  {
    url: "https://www.uoh.cl/wp-json/wp/v2/posts?categories=241&per_page=10&_embed=1",
    note:
      'Universidad de O\'Higgins — noticias, categoría "Vinculación" (id 241) — encontrada 2026-12-19 en la 3ª ronda de regiones. Tiene sala de exposiciones propia en el Campus Rancagua y ninguna de sus muestras de 2026 estaba en la base. Su Instagram (@la_uoh) no sirve: admisión y deportes.\n\nMismo caso que noticias.udec.cl: feed de noticias, no de eventos, así que lleva includeFilter. Medido contra los 55 posts de la categoría (mayo-diciembre 2026): pasan 12, entre ellos las 7 exposiciones distintas; el resto son conciertos de la orquesta, cine y cursos. El filtro mira título y bajada (excerpt), NO el cuerpo: content.rendered arrastra al final un bloque de noticias relacionadas, y con él pasaban 23 de 55.\n\nSin fixedLocation: también inaugura fuera de Rancagua (Pichilemu, octubre 2026). El texto suele decir la sede y la fecha de cierre. Sin fecha estructurada.\n\nper_page=10: ~2 posts por semana, o sea ~5 semanas de margen, y el sitio es lento (23 s medidos con 20 y _embed).',
    lastReviewedAt: "2026-12-19",
    extractor: {
      kind: "wordpressRestApi",
      titleField: "title.rendered",
      linkField: "link",
      imageField: "_embedded.wp:featuredmedia.0.source_url",
      descriptionField: "content.rendered",
      descriptionRegex: /\[vc_column_text[^\]]*\]([\s\S]*?)\[vc_section/,
      publishedDateField: "date",
      includeFilter: {
        pattern: /\bexposici[oó]n(es)?\b|\bexpon(e|en|ga)\b|\bexhib|\bmuestra\b|\bartes? visual/i,
        fields: ["title.rendered", "excerpt.rendered"],
      },
    },
  },
  {
    url: "https://teatrodellago.cl/wp-json/tribe/events/v1/events?categories=exposicion&start_date=2026-01-01&per_page=50",
    note:
      "Teatro del Lago, Frutillar — encontrada 2026-12-20 en la medición de cobertura (\"Encuentro de la luz\", Mario Carreño, no estaba en la base). Agenda del plugin The Events Calendar, que se puede pedir solo por la categoría \"exposicion\": 3 muestras en 2026, sin los conciertos que llenan su Instagram (@teatrodellago, descartado). Fechas estructuradas. start_date fijo: sin él la respuesta salió vacía.",
    lastReviewedAt: "2026-12-20",
    extractor: {
      kind: "wordpressRestApi",
      resultsField: "events",
      titleField: "title",
      linkField: "url",
      imageField: "image.url",
      descriptionField: "description",
      startDateField: "start_date",
      endDateField: "end_date",
    },
    fixedLocation: { location: "Frutillar", placeName: "Teatro del Lago" },
  },
  {
    url: "https://culturapuertomontt.cl/wp-json/wp/v2/posts?categories=40&per_page=20&_embed=1",
    note:
      'Corporación Cultural de Puerto Montt — noticias (categoría 40), encontrada 2026-12-20 en la medición de cobertura. Es la voz de la Casa del Arte Diego Rivera (4 salas), la Casa Pauly y el MUPA: no teníamos ninguna muestra de esos espacios. El sitio era Wix y estaba descartado; ahora es WordPress con API abierta.\n\nFeed de noticias, así que lleva includeFilter sobre título y bajada (como uoh.cl). Medido contra las 83 noticias desde marzo de 2026: pasan 12, entre ellas todos los ciclos de exposiciones; mirando también el cuerpo pasaban 31, casi todo teatro, cine e institucional. Una noticia suele anunciar varias muestras a la vez (cuatro en diciembre).\n\nNo se usa su tipo "exposicion" de la API: no trae fechas y el ciclo de diciembre no está cargado ahí. Tampoco su Instagram (@casadelartediegorivera, 6.700 posts, casi todo cartelera de teatro). Sin fixedLocation: son varios recintos y el texto dice cuál.',
    lastReviewedAt: "2026-12-20",
    extractor: {
      kind: "wordpressRestApi",
      titleField: "title.rendered",
      linkField: "link",
      imageField: "_embedded.wp:featuredmedia.0.source_url",
      descriptionField: "content.rendered",
      publishedDateField: "date",
      includeFilter: {
        pattern: /\bexposici[oó]n(es)?\b|\bexpon(e|en|ga)\b|\bexhib|\bmuestra\b|\bartes? visual/i,
        fields: ["title.rendered", "excerpt.rendered"],
      },
    },
  },
  {
    url: "https://www.espaciomatta.cl/web/wp-json/tribe/events/v1/events?per_page=50",
    note:
      'Centro Cultural Espacio Matta (Corporación Cultural de La Granja), encontrada 2026-12-28 por el grafo de coautores (@culturalagranja, en un post de Casa Mecenas). La Granja no tenía fuente propia. Es la API pública del plugin The Events Calendar; sin start_date devuelve desde hoy, incluidas las muestras en curso.\n\nLa cartelera es casi toda teatro, música y danza, por eso el includeFilter sobre título y descripción: medido contra las 194 actividades desde diciembre de 2025, pasan 4 y las 4 son exposiciones. "Muestra" queda fuera a propósito: sumaba conciertos y danza, ninguna exposición más. Pocas al año, pero dos inauguraciones de fin de 2026 no estaban en la base ("Ella" de Felipe Bunster y "El desarrollo de La Luz").\n\nLas inauguraciones vienen como actividad de un solo día con hora, a veces sin descripción: de ahí singleDayIsOpening. Su Instagram (4.700 posts, talleres y espectáculos) no se sigue como fuente, la web alcanza.',
    lastReviewedAt: "2026-12-28",
    extractor: {
      kind: "wordpressRestApi",
      resultsField: "events",
      titleField: "title",
      linkField: "url",
      imageField: "image.url",
      descriptionField: "description",
      startDateField: "start_date",
      endDateField: "end_date",
      singleDayIsOpening: true,
      includeFilter: {
        pattern: /\bexposici[oó]n(es)?\b|\bexpon(e|en|ga)\b|\bartes? visual/i,
        fields: ["title", "description"],
      },
    },
    fixedLocation: { location: "La Granja", placeName: "Espacio Matta", address: "Av. Santa Rosa 9014, La Granja" },
  },
  {
    url: "https://culturaimo.muniovalle.cl/wp-json/wp/v2/posts?categories=52&per_page=20&_embed=1",
    note:
      'Corporación Cultural Municipal de Ovalle — noticias (categoría 52), encontrada 2026-12-20 en la medición de cobertura ("Liminal", no estaba en la base). Anuncia cada muestra de la Galería Homero Martínez Salas y de la Ventana Visual del Teatro Municipal, casi siempre con día y hora de inauguración: 11 desde marzo de 2026, ninguna en la base.\n\nFeed de noticias con includeFilter sobre título y bajada: pasan 13 de 73; el resto es teatro, música y cine. Sin fixedLocation: dos salas, el texto dice cuál. Su Instagram (@ovalle_cultura) no se sigue, la web alcanza.',
    lastReviewedAt: "2026-12-20",
    extractor: {
      kind: "wordpressRestApi",
      titleField: "title.rendered",
      linkField: "link",
      imageField: "_embedded.wp:featuredmedia.0.source_url",
      descriptionField: "content.rendered",
      publishedDateField: "date",
      includeFilter: {
        pattern: /\bexposici[oó]n(es)?\b|\bexpon(e|en|ga)\b|\bexhib|\bmuestra\b|\bartes? visual/i,
        fields: ["title.rendered", "excerpt.rendered"],
      },
    },
  },
  {
    url: "https://www.mhnv.gob.cl/cartelera",
    note:
      "Museo de Historia Natural de Valparaíso (MHNV) — encontrada 2026-08-25 " +
      "tras un evento real perdido (\"A través del espejo\", Ervin Echeverría " +
      "Iturra) que solo aparecía en su Instagram (no tracked). Mismo " +
      "SNPC/Drupal template que mnba.gob.cl/museoregionalaysen.gob.cl/" +
      "museodeancud.gob.cl — pero, igual que museoschile.gob.cl (Red " +
      "Nacional), MHNV mezcla disciplinas: es primariamente un museo de " +
      "historia natural (Ciencia, Zoología, Ciencias Naturales, " +
      "Arqueología, Historia/charlas), con exposiciones reales de arte " +
      "visual real solo ocasionalmente (tematica \"Pintura\"/\"Artes " +
      "gráficas\" confirmadas en vivo). Mismo filtro determinístico por " +
      "field--name-field-tematica que museoschile.gob.cl, con la misma " +
      "técnica de lookahead acotado a `</article>` (no `views-row`, " +
      "límite de bloque distinto en esta plantilla) para evitar el mismo " +
      "bug de escaneo sin límite ya encontrado y corregido ahí.",
    lastReviewedAt: "2026-08-25",
    additionalPages: ["https://www.mhnv.gob.cl/cartelera/proximos"],
    extractor: {
      kind: "articleList",
      blockRegex:
        /<article\s+class="node node--evento[^"]*">(?=(?:(?!<\/article>)[\s\S])*?field--name-field-tematica"[^>]*>(?:Pintura|Escultura|Fotografía|Artes gráficas|Artes visuales)<)([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h2 class="destacado__title"><a href="([^"]+)">([^<]*)<\/a><\/h2>/,
      placeRegex: /field--name-institucion"><a[^>]*>([^<]*)<\/a>/,
      // Mismo campo de fecha ISO que mnba.gob.cl/museoregionalaysen.gob.cl/
      // museodeancud.gob.cl — ver su propio comentario.
      dateRangeExtractor: {
        pattern: /<time datetime="(?<startIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>[\s\S]*?<time datetime="(?<endIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>/,
      },
    },
    fixedLocation: { location: "Valparaíso", placeName: "Museo de Historia Natural de Valparaíso" },
    // Mismo contenedor "text-long" que el resto de la familia SNPC/Drupal —
    // confirmado 2026-08-25 contra la página de detalle real de "A través
    // del espejo".
    descriptionExtractor: {
      pattern: /<div class="text-long">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://www.mgmistral.gob.cl/cartelera",
    note:
      'Museo Gabriela Mistral de Vicuña — encontrado 2026-08-30 buscando comunas sin cobertura (Vicuña). Mismo template SNPC/Drupal que mnba.gob.cl/museoregionalaysen.gob.cl/museodeancud.gob.cl/mhnv.gob.cl, confirmado contra el HTML real (2 bloques node--evento, mismo markup de título/fecha/institución). Museo dedicado a la poeta Gabriela Mistral — su cartelera real está dominada por exposiciones bibliográficas/históricas (tematica "Historia"/"Exposición" genérica), no artes visuales, así que se reutiliza el MISMO filtro determinístico por field--name-field-tematica que mhnv.gob.cl (Pintura/Escultura/Fotografía/Artes gráficas/Artes visuales) — ambos items reales muestreados quedan correctamente filtrados antes de llegar a Haiku (ninguno es arte visual), pero el museo tiene una "Sala Laura Rodig" propia que sí podría alojar una muestra visual real en el futuro; costo marginal ~0 cuando está vacío, misma razón ya usada para museoregionalaysen.gob.cl/MAM Chiloé. Sin openingTimeExtractor — no se confirmó la frase "Inauguración: ..." en la página de detalle muestreada.',
    lastReviewedAt: "2026-08-30",
    extractor: {
      kind: "articleList",
      blockRegex:
        /<article\s+class="node node--evento[^"]*">(?=(?:(?!<\/article>)[\s\S])*?field--name-field-tematica"[^>]*>(?:Pintura|Escultura|Fotografía|Artes gráficas|Artes visuales)<)([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h2 class="destacado__title"><a href="([^"]+)">([^<]*)<\/a><\/h2>/,
      placeRegex: /field--name-institucion"><a[^>]*>([^<]*)<\/a>/,
      dateRangeExtractor: {
        pattern: /<time datetime="(?<startIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>[\s\S]*?<time datetime="(?<endIso>\d{4}-\d{2}-\d{2})[^"]*"[^>]*>/,
      },
    },
    fixedLocation: { location: "Vicuña", placeName: "Museo Gabriela Mistral de Vicuña" },
    descriptionExtractor: {
      pattern: /<div class="text-long">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://casaportugal.cl",
    note:
      'Casa Portugal — casa taller, galería (Galería Malva) y centro de eventos culturales, Barrio Matta sur, Santiago Centro (comuna confirmada en texto: "Portugal 1431, Santiago de Chile — Metro Ñuble"). Agregada 2026-09-04 tras un comentario de Camila señalando que su cuenta de Instagram (@casaportugal_, ya en instagram-accounts.ts desde 2026-08-15) publica una "cartelera" mensual tipo afiche — varios eventos distintos como texto superpuesto sobre imágenes de un carrusel — que el pipeline de IG nunca puede leer (no hay OCR/visión en ningún punto de ese pipeline, y Apify solo trae la portada, nunca las demás fotos del carrusel). En vez de resolver eso, se encontró que casaportugal.cl expone el mismo contenido en HTML de texto plano, wp-block WordPress genérico (tema "enroute"): mucho más simple y determinístico que construir un pipeline de visión.\n\nSu home tiene una sección "Próximos eventos" con tarjetas repetidas: una etiqueta de categoría en mayúsculas (EXPOSICIÓN/TALLERES/etc.), título en `<h3 class="wp-block-heading has-small-font-size">`, rango de fechas en texto plano `DD.MM.YYYY – DD.MM.YYYY` (entidad `&#8211;` para el guion), descripción, y un link "SABER MÁS" a la página de detalle — confirmado 10/10 contra el HTML real de la home (2 tarjetas visibles al momento de evaluar: 1 EXPOSICIÓN, 1 TALLERES).\n\n**Filtro de disciplina sin código extra**: a diferencia de museoschile.gob.cl/mhnv.gob.cl (que sí necesitan un filtro determinístico por tematica), acá basta con anclar `blockRegex` al literal "EXPOSICIÓN</p>" — las tarjetas de TALLERES nunca calzan con ese ancla, así que ni siquiera llegan a Haiku (que de todos modos las rechazaría por ART_SCOPE_POLICY, pero esto ahorra el llamado).\n\n**titleLinkRegex con lookahead, caso nuevo no visto en otras fuentes**: acá el título (`<h3>`) y el link ("SABER MÁS", en OTRO `<h3><a>` más abajo en la tarjeta) NO comparten el mismo tag, a diferencia de todas las demás fuentes articleList (donde el link envuelve el título). Como el destructuring `[, href, rawTitle] = titleMatch` exige que el grupo 1 sea el href y el grupo 2 el título, pero el href aparece DESPUÉS del título en el HTML real, se usa un lookahead no-consumidor al inicio del regex para capturar el href por adelantado sin mover el puntero de coincidencia, dejando que el título se capture normalmente después — confirmado con Node contra el bloque real antes de escribir esto en el config.\n\n**Fecha de inauguración real, no solo el rango**: la página de detalle de cada evento tiene una sección "eventos de la muestra" con `<p class="is-event-date">Sábado 22 de agosto 18:00</p>` seguido de `<h3 class="is-event-venue">inauguración</h3>` — de las marcas más limpias vistas hasta ahora (clases CSS literalmente llamadas "is-event-date"/"is-event-venue"). `openingTimeExtractor` ancla el patrón exigiendo que "inauguración" aparezca inmediatamente después de la hora, para no confundirse con otras tarjetas de la misma sección (ej. "CONVERSATORIO CON JAVIERA TAPIA", un evento satélite con su propia fecha) — mismo tipo de riesgo ya documentado en aldeaencuentro.cl. El mes viene como palabra completa ("agosto"), no la abreviatura de 3 letras que `resolveMonth` espera — el regex solo captura las primeras 3 letras del grupo `month` y deja el resto sin capturar. Sin año en el texto: cae en `inferYear`, cuyo margen de 60 días (PAST_TOLERANCE_DAYS) ya cubre el caso real encontrado (evaluado 2026-09-04, con la inauguración ya pasada el 22-08 — sigue resolviendo al año correcto, no rueda a 2027 como el bug real encontrado en aninatgaleria.org).\n\nSolo 1 exposición confirmada en producción hasta ahora vía IG (2026-08-17, "Exposición de miniaturas" — la misma "Todas las horas del día" de Evelyn Erlij que esta fuente web también captura, coincide). Volumen bajo (espacio abrió 2025, ~5 exposiciones/año declaradas en su propia web) pero real — mismo criterio ya usado para espacioo.com.',
    lastReviewedAt: "2026-09-04",
    extractor: {
      kind: "articleList",
      blockRegex: /EXPOSICIÓN<\/p>([\s\S]*?SABER MÁS<\/a><\/h3>)/g,
      titleLinkRegex:
        /(?=[\s\S]*?<a href="([^"]+)"[^>]*>SABER MÁS)<h3 class="wp-block-heading has-small-font-size">([^<]*)<\/h3>/,
      daysRegex: /<p class="wp-block-paragraph">([\d.]+\s*&#8211;\s*[\d.]+)<\/p>/,
      descriptionRegex: /<p class="wp-block-paragraph" style="font-style:normal;font-weight:200">([^<]*)<\/p>/,
      dateRangeExtractor: {
        pattern:
          /(?<startDay>\d{1,2})\.(?<startMonth>\d{1,2})\.(?<startYear>\d{4})\s*&#8211;\s*(?<endDay>\d{1,2})\.(?<endMonth>\d{1,2})\.(?<endYear>\d{4})/,
      },
    },
    fixedLocation: { location: "Santiago", placeName: "Casa Portugal", address: "Portugal 1431, Santiago" },
    openingTimeExtractor: {
      pattern: /(?<day>\d{1,2}) de (?<month>[a-záéíóúñ]{3})[a-záéíóúñ]*\s+(?<hour>\d{1,2}):(?<minute>\d{2})\s*inauguraci[oó]n/i,
    },
  },
  {
    url: "https://mac.uchile.cl/periodo/actuales/",
    note:
      'MAC — Museo de Arte Contemporáneo de la Universidad de Chile, dos sedes reales: MAC Parque Forestal (Ismael Valdés Vergara 506, comuna Santiago) y MAC Quinta Normal (Av. Matucana 464, comuna Quinta Normal — una comuna real y distinta, aunque el propio sitio a veces dice "Santiago" en prosa suelta). Agregada 2026-09-04 tras un segundo comentario de Camila (@museo_mac en Instagram, 168 mil seguidores, no cubierta hasta ahora ni por IG ni por web) — misma sesión que casaportugal.cl.\n\nEsta página (`/periodo/actuales/`, la sección "Exposiciones" real del sitio, no la home) es un custom post type WordPress dedicado ("type-exposiciones") con densidad excelente: 14/14 exposiciones muestreadas parsearon limpio (título, artista, sede+sala, rango de fechas) — confirmado contra el HTML real, no una muestra parcial. Cada tarjeta trae `<p class="fecha mb-0">26 Septiembre, 2026 - 24 Enero, 2027</p>` (día + mes completo en español + año, ambos lados) y `<p class="sede-sala">MAC Quinta Normal - 4</p>` (sede + sala/n° de sala).\n\n**Sin fixedLocation, a propósito** (caso ya anticipado en el comentario de este mismo archivo sobre `fixedLocation`, que usa literalmente "MAC Quinta Normal" como ejemplo de venue que necesita conocimiento real, no solo regex): las dos sedes son comunas distintas, así que se deja el texto de `sede-sala` como `placeRegex` para que Haiku (que sabe que Quinta Normal es una comuna real de la Región Metropolitana) resuelva cada evento por separado, mismo patrón que artes.uchile.cl/uchile.cl root.\n\n**Bug real encontrado y corregido de forma genérica, no específico de esta fuente**: `isAggregatorSource` (más abajo en este archivo) infería siempre "sin fixedLocation = agregador", correcto para arteinformado.com/uchile.cl root/etc. (agregadores reales de contenido ajeno) pero incorrecto para mac.uchile.cl — es multi-sede pero es la página PROPIA y autoritativa del museo, no un re-listado. El propio comentario de esa función ya decía "revisit this function if one ever gets added" para exactamente este caso, que nunca había ocurrido hasta ahora. Se agregó `isPrimarySource` (KnownSource) para que `shouldReplaceExisting` (run.ts) no trate un empate entre mac.uchile.cl y un agregador real que re-lista la misma exposición como "ambos agregadores, dejar lo que hay" — mac.uchile.cl gana esa desambiguación, como corresponde a la fuente propia del museo.\n\n**Fecha de inauguración real, no solo el rango**: la página de detalle de cada exposición trae `<p class="info-adicional mb-5"><strong>Inauguración: viernes 25 de septiembre</strong></p>` — confirmado contra "Sistema Público de Fluidos". Sin año ni hora en esta frase (a diferencia de casaportugal.cl, que sí trae hora) — `openingTimeExtractor` solo confirma día+mes, `timeConfirmed` queda false, el año se infiere vía `inferYear` (mismo margen de 60 días ya usado en otras fuentes, sin riesgo aquí porque el crawl corre cerca de la fecha real).\n\nDescripción real y sustancial en `<div class="entry-content mt-0">` de la página de detalle — confirmado sin divs anidados antes del cierre (mismo chequeo ya aplicado a mssa.cl/aldeaencuentro.cl). Imagen: `<img>` directo con `src` real, sin lazy-load ni workaround.\n\nAl menos 1 exposición de la muestra (post-13905, "Bestiarios Rudimentarios", cerró 09-08-2026) ya está fuera de vigencia pese a estar en `/periodo/actuales/` — el propio sitio no se actualiza al instante; queda correctamente descartada por la regla general de "run ya terminó antes del mes actual" (docs/overview.md), no necesita filtro extra acá.',
    lastReviewedAt: "2026-09-04",
    extractor: {
      kind: "articleList",
      blockRegex: /<article class="col-6 col-lg-4 mb-5" id="post-\d+"[^>]*>([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h3 class="entry-title title-exposicion mb-0"><a href="([^"]+)"[^>]*>([^<]*)<\/a><\/h3>/,
      placeRegex: /<p class="sede-sala">([^<]*)<\/p>/,
      daysRegex: /<p class="fecha mb-0">([^<]*)<\/p>/,
      dateRangeExtractor: {
        pattern:
          /(?<startDay>\d{1,2})\s+(?<startMonth>[A-Za-zÁÉÍÓÚáéíóú]{3})[A-Za-zÁÉÍÓÚáéíóú]*,\s*(?<startYear>\d{4})\s*-\s*(?<endDay>\d{1,2})\s+(?<endMonth>[A-Za-zÁÉÍÓÚáéíóú]{3})[A-Za-zÁÉÍÓÚáéíóú]*,\s*(?<endYear>\d{4})/,
      },
    },
    isPrimarySource: true,
    descriptionExtractor: {
      pattern: /<div class="entry-content mt-0">([\s\S]*?)<\/div>/,
    },
    openingTimeExtractor: {
      pattern: /[Ii]nauguraci[oó]n:\s*(?:\w+\s+)?(?<day>\d{1,2}) de (?<month>[a-záéíóúñ]{3})[a-záéíóúñ]*/,
    },
  },
  {
    url: "https://www.arteallimite.com/museo/",
    note:
      'Museo Arte al Límite, Panquehue (Región de Valparaíso) — agregada 2026-09-16 en vez de su cuenta de Instagram (@arteallimite, 96,3 mil seguidores), evaluada primero y descartada por ruido: es la cuenta de una REVISTA de arte contemporáneo internacional (Arte al Límite), no solo del museo — de 36 posts muestreados en 7 semanas, solo 2 exposiciones reales distintas generaron ~31 posts (uno por cada uno de los ~35 artistas de una muestra colectiva, republicación intensa del mismo evento), más ~5 posts de puro contenido de revista (portadas, entrevistas a artistas internacionales sin evento chileno, convocatorias en México) sin relación con un evento chileno fechado.\n\nEsta página web, en cambio, es exactamente "cuál es la exposición actual del museo": Essential Grid (plugin WordPress) renderizado server-side (NO requiere headless — confirmado con curl plano), con una sección "Exposición Actual" (1 ítem) y "Exposiciones Pasadas" (más abajo en la misma página, mismo markup) — cada `<li data-skin="exposiciones-futuras">` es una exposición real, una por vez, sin la repetición por artista de Instagram. El directorio "Artistas de la exposición" (`data-skin="artistas-de-la-exposicion"`) es un catálogo de la colección permanente, no un listado de eventos — blockRegex excluye esos bloques exigiendo `data-skin="exposiciones-futuras"` explícito.\n\nFecha de la tarjeta (`eg-exposiciones-futuras-element-3`) inconsistente entre ítems ("Septiembre - Marzo 2027", "Marzo - Septiembre" sin año, "Octubre 2025 - Marzo 2026") — mismo problema de fraseo irregular ya visto en aninatgaleria.org/estacionmapocho.cl, sin dateRangeExtractor a propósito, dejado como rawDateText para Haiku. La página de detalle sí trae una frase real y limpia (confirmada contra "Alquimia Textil"): "La inauguración se llevará a cabo el 5 de septiembre, a las 17:30 horas... Puede ser visitada hasta el 6 de marzo de 2027" — usada para `openingTimeExtractor` (día+mes+hora; sin año en esa frase, cae en `inferYear`) pero NO para un detailDateRangeExtractor: el año del inicio nunca se declara ahí (solo el del cierre), y compartir el año de cierre como fallback habría fabricado 2027 para una fecha de inicio real de 2026 — el mismo tipo de riesgo de año ya documentado en aninatgaleria.org, así que se deja el rango completo a la interpretación de Haiku sobre la descripción completa.\n\nDescripción real y sustancial en `<div class="content-inner">` (dentro de `post-content`) — confirmado sin divs anidados antes del cierre.\n\nRegexes verificados 2026-09-16 con Node contra HTML real (curl plano, sin JS): 3/3 exposiciones de la página (actual + 2 pasadas) parsean título+link+fecha correctamente; descripción y openingTimeExtractor confirmados contra el detalle de "Alquimia Textil".',
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<li[^>]*data-skin="exposiciones-futuras"[^>]*>([\s\S]*?)<\/li>/g,
      titleLinkRegex: /<a class="eg-invisiblebutton" href="([^"]+)"[^>]*>([^<]*)<\/a>/,
      daysRegex: /eg-exposiciones-futuras-element-3">([^<]*)<\/div>/,
    },
    fixedLocation: { location: "Panquehue", placeName: "Museo Arte al Límite", address: "Lo Blanco, Parcela 43, Haras Lonco, Panquehue, Región de Valparaíso" },
    descriptionExtractor: {
      pattern: /<div class="content-inner">([\s\S]*?)<\/div>\s*<\/div>\s*<!--\/post-content-->/,
    },
    openingTimeExtractor: {
      pattern: /inauguraci[oó]n se llevar[aá] a cabo el (?<day>\d{1,2}) de (?<month>[a-zé]{3})[a-zé]*,?\s*a las (?<hour>\d{1,2}):(?<minute>\d{2})/i,
    },
  },
  {
    url: "https://www.espaciolacochera.cl/exposiciones",
    note:
      "Espacio La Cochera, Barrio Yungay, Santiago — evaluada 2026-09-16 como parte del repaso de reemplazo web-vs-Instagram, y agregada EN VEZ DE su cuenta de Instagram (@espaciolacochera, removida de instagram-accounts.ts el mismo día — no volver a agregarla mientras esta web siga funcionando). Highlights de esa IG eran la señal más fuerte de todo el repaso — \"Expos_2026\" a \"Expos_2022\", uno por año. Confirmado con curl plano que SÍ es server-rendered (a diferencia de otros sitios Wix ya rechazados como redmuseosaysen.cl/culturapuertomontt.cl, que son SPA puro) — el HTML trae las ~15 exposiciones reales (título, artista, rango de fechas, descripción) directamente en la respuesta.\n\n**Sin extractor articleList, a propósito**: Wix (\"Rich Text\" de su editor) envuelve cada exposición en un árbol de componentes con IDs únicos por elemento (comp-lfimyx0k, comp-mr0u8rcx, ...) sin ninguna clase o wrapper repetible que marque de forma confiable dónde empieza/termina cada tarjeta — muy distinto de los templates WordPress (mnba.gob.cl, cclm.cl, etc.) donde blockRegex ancla en una clase consistente. Peor aún: el propio editor de Wix a veces fragmenta una palabra a mitad camino entre dos <span> con estilos distintos (confirmado: \"...6 de\" cierra un span y \"e diciembre\" abre el siguiente — collapseWhitespace's tag-a-espacio dejaría \"d e diciembre\", no \"de diciembre\"). Escribir un blockRegex contra esa estructura sería frágil y probablemente se rompería con la próxima edición del sitio.\n\n**Decisión**: se deja sin `extractor` — cae en el whole-page-flatten genérico (sources.ts, corte a 4000 caracteres). Verificado que esto es seguro para este caso específico: la página ordena las exposiciones de más reciente a más antigua (la primera del HTML es la vigente/futura, \"9 de mayo al 6 de junio 2026\" al momento de esta revisión), así que la exposición actual siempre cae dentro del corte de 4000 caracteres aunque las más antiguas del archivo se trunquen — mismo principio que confirmó el bug de molinomachmar.cl (real riesgo solo cuando lo relevante queda DESPUÉS del corte, no antes).",
    lastReviewedAt: "2026-09-16",
    fixedLocation: { location: "Santiago", placeName: "Espacio La Cochera" },
  },
  {
    url: "https://www.galeriahifas.cl/",
    note:
      "Galería Hifas, Barrio Yungay, Santiago — evaluada 2026-09-16, segunda candidata \"fuerte\" del repaso web-vs-Instagram, agregada EN VEZ DE su cuenta de Instagram (@hifas.galeria, removida de instagram-accounts.ts el mismo día — no volver a agregarla mientras esta web siga funcionando; el highlight propio \"Expo Actual\" fue la señal original). La más limpia de todo el repaso: Webflow + Finsweet CMS slider (`fs-collection-item`), server-rendered (confirmado con curl plano), markup repetible y consistente por ítem — título (`<h3 class=\"blanco\">`), artista (\"De ARTISTA\"), rango de fechas DD/M/YYYY en ambos lados, imagen de fondo vía CSS `background-image`, y link a la página de detalle propia (`/exposiciones/<slug>/`). 11/11 exposiciones de la portada parsean título+fecha+link correctamente — verificado con Node contra el HTML real, sin ningún caso irregular (a diferencia de aninatgaleria.org/arteallimite.com/espaciolacochera.cl, las tres fuentes anteriores con fraseo de fecha inconsistente).\n\nSin `artist` como campo propio en BrightSourceItem — se deja que Haiku lo extraiga de la descripción, que en la página de detalle trae una frase \"Por ARTISTA\" limpia seguida de su biografía, no hace falta ensuciar el título con el nombre.\n\nDescripción y hora de inauguración reales y limpias en la página de detalle (confirmado contra \"Cartografía del Fuego\"): \"Galería Hifas te invita a la inauguración de 'TÍTULO', de ARTISTA, este próximo 1 de agosto a las 19:00 horas\" — mismo texto sirve para `descriptionExtractor` (primer bloque `w-richtext` tras el nombre del artista, hay que saltar un `</div>` extra que cierra el grid del nombre) y para `openingTimeExtractor` (sin año en la frase, cae en `inferYear`).",
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<div role="listitem" class="fs-collection-item w-dyn-item">([\s\S]*?)<\/a><\/div><\/div>/g,
      titleLinkRegex: /href="([^"]+)"[^>]*>[\s\S]*?<h3 class="blanco">([^<]*)<\/h3>/,
      dateRangeExtractor: {
        pattern:
          /grid"><h5 class="blanco light">(?<startDay>\d{1,2})\/(?<startMonth>\d{1,2})\/(?<startYear>\d{4})<\/h5>[\s\S]*?<h5[^>]*>[^<]*<\/h5><h5 class="blanco light">(?<endDay>\d{1,2})\/(?<endMonth>\d{1,2})\/(?<endYear>\d{4})<\/h5>/,
      },
    },
    fixedLocation: { location: "Santiago", placeName: "Galería Hifas", address: "Libertad 304, Barrio Yungay, Santiago" },
    descriptionExtractor: {
      pattern: /<h5 class="black capital">[^<]*<\/h5><\/div><div class="texto-rico-negro w-richtext"[^>]*>([\s\S]*?)<\/div>/,
    },
    openingTimeExtractor: {
      pattern: /este pr[oó]ximo (?<day>\d{1,2}) de (?<month>[a-zé]{3})[a-zé]* a las (?<hour>\d{1,2}):(?<minute>\d{2})/i,
    },
  },
  {
    url: "https://galeriametropolitana.org/expos/",
    note:
      "Galería Metropolitana, Félix Mendelssohn 2941, Pedro Aguirre Cerda, Santiago — evaluada 2026-09-16 como parte de la Fase 2 del repaso web-vs-Instagram (candidata \"buena\", su IG @galeriametropolitana está en instagram-accounts.ts, no removida — sigue aportando lo que la web no cubre: la web solo trae mes+año, la IG a veces trae fecha de inauguración exacta). Espacio autónomo fundado en 1998 por Ana María Saavedra y Luis Alarcón, más de 400 exposiciones organizadas — la fuente con el archivo histórico más largo evaluado en todo este repaso (68 ítems en una sola página, de abril 2026 hasta 2005).\n\nWordPress simple, markup limpio y repetible (`<div class=\"foto newlist\">`, sin necesidad de headless). 68/68 ítems parsean título+link+fecha correctamente — verificado con Node contra el HTML real.\n\n**Sin dateRangeExtractor**: tanto el listado como la página de detalle solo dan mes+año (\"abril 2026\"), nunca un día — no hay nada estructurado que extraer sin inventar un día, mismo principio que fundaciongasco.cl/estacionmapocho.cl. Se deja como rawDateText para que Haiku lo interprete junto con la fecha de publicación del post como ancla.\n\n**Nota de contenido real, no un problema técnico**: algunas exposiciones tratan temas políticos explícitos con postura crítica declarada (ej. \"Síndrome de Estocolmo III\", sobre el líder de ultraderecha sueca Jimmie Åkesson, revisando críticamente sus \"operaciones de lavado de imagen\") — exactamente el tipo de caso que el eje 3 (extrema derecha) de la política de curación cubre: postura crítica explícita = INCLUIR, no es motivo de exclusión ni de duda técnica, solo señalando que esta fuente sí toca contenido sensible con cierta frecuencia dado su statement curatorial (\"reconexión entre el mundo popular y el mundo docto\").\n\nDescripción real en `<div class=\"entry-content\">` de la página de detalle (WordPress estándar), confirmado sin divs anidados antes del cierre.",
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="foto newlist">([\s\S]*?)<\/a>\s*<\/div>/g,
      titleLinkRegex: /<a href="([^"]+)"[^>]*title="([^"]+)"/,
      daysRegex: /<p class="date">([^<]*)<\/p>/,
    },
    fixedLocation: { location: "Pedro Aguirre Cerda", placeName: "Galería Metropolitana", address: "Félix Mendelssohn 2941, Pedro Aguirre Cerda, Santiago" },
    descriptionExtractor: {
      pattern: /<div class="entry-content">([\s\S]*?)<\/div>/,
    },
  },
  {
    url: "https://galeria1712.com/exposiciones/",
    note:
      "Galería 1712, Garibaldi 1712, Ñuñoa, Santiago — evaluada 2026-09-16, Fase 2 del repaso web-vs-Instagram. Muy activa, cadencia mensual real desde 2023, exposición actual confirmada al momento de la revisión (\"Cancelación de la deuda\", José Rojas Dresdner, del 29 de agosto al 26 de septiembre de 2026).\n\n**Sin extractor articleList, a propósito**: la exposición actual/destacada usa un markup distinto (banner) al de la grilla regular de exposiciones pasadas — un blockRegex anclado en la clase repetible de la grilla (`t-entry-title`) o bien no capturaba la actual, o (probado) terminaba fusionando bloques por el markup distinto, produciendo desalineces en cascada para los ítems siguientes. No vale la pena pelear con eso: la página COMPLETA (24 exposiciones, todo el archivo desde 2023) entra en apenas ~1965 caracteres del whole-page-flatten genérico (sources.ts, corte a 4000) — muy por debajo del corte, sin ningún riesgo de truncamiento ni siquiera para el archivo histórico completo, a diferencia de espaciolacochera.cl (donde solo la exposición vigente estaba garantizada). Se deja sin `extractor`.",
    lastReviewedAt: "2026-09-16",
    fixedLocation: { location: "Ñuñoa", placeName: "Galería 1712", address: "Garibaldi 1712, Ñuñoa, Santiago" },
  },
  {
    url: "https://collectio-collectio.com/blogs/exposiciones",
    note:
      "Collectio, Eduardo Marquina 3992, Vitacura, Santiago — evaluada 2026-09-16, Fase 2 del repaso web-vs-Instagram. Tienda Shopify de venta de obras (mismo tipo de plataforma que galerialasala.com/uprint.cl, ambas rechazadas por no tener sección de exposiciones), pero ESTA sí tiene un blog dedicado real (`/blogs/exposiciones`) con 8 exposiciones reales confirmadas, incluida al menos una con fecha y hora de inauguración explícitas en prosa (\"el sábado 9 de mayo... a las 12:00 hrs en Eduardo Marquina 3992, Vitacura\").\n\nMarkup limpio y repetible (`<a href=\"...\" class=\"blog-post-card__title h4\">`) — 8/8 ítems parsean título+link correctamente, verificado con Node.\n\nSin fecha estructurada en el listado — cada exposición trae su fecha en prosa dentro de la página de detalle (`<div class=\"prose\">`), sin año explícito (\"9 de mayo\", se infiere el año actual/próximo) — mismo tipo de fraseo que otras fuentes de esta sesión, dejado como descripción completa para que Haiku lo interprete; `openingTimeExtractor` sí captura día+mes+hora de forma determinística cuando la frase \"DD de MES a las HH:MM\" aparece.",
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /(<a href="[^"]+" class="blog-post-card__title h4">[^<]*<\/a>)/g,
      titleLinkRegex: /<a href="([^"]+)" class="blog-post-card__title h4">([^<]*)<\/a>/,
    },
    fixedLocation: { location: "Vitacura", placeName: "Collectio", address: "Eduardo Marquina 3992, Vitacura, Santiago" },
    descriptionExtractor: {
      pattern: /<div class="prose[^"]*"[^>]*>([\s\S]*?)<\/div>/,
    },
    openingTimeExtractor: {
      pattern: /(?<day>\d{1,2}) de (?<month>[a-zé]{3})[a-zé]* a las (?<hour>\d{1,2}):(?<minute>\d{2})/i,
    },
  },
  {
    url: "https://www.m100.cl/programacion/artes-visuales",
    note:
      "Matucana 100, Av. Matucana #100, Estación Central, Santiago — evaluada 2026-09-16, Fase 2 del repaso web-vs-Instagram (candidata de nivel \"verificar antes de confiar\"). Gran centro cultural institucional, sección dedicada de Artes Visuales separada de cine/música/teatro/danza/circo.\n\n**Reemplaza a la cuenta de IG @matucana100 (removida de instagram-accounts.ts en este mismo cambio)**: esa cuenta había sido evaluada el 2026-08-28 y se prefirió sobre la web porque la página general \"Esta semana en M100\" depende de un widget EventON que no renderiza en HTML plano — pero esta URL (`/programacion/artes-visuales`) es una página completamente distinta, dedicada solo a artes visuales, server-rendered sin widgets. La IG cubría TODO el centro (teatro/danza/cine/música/talleres) con solo ~1/12 posts siendo una exposición real; esta página resuelve exactamente ese ruido.\n\nMarkup limpio y repetible (`<article class=\"post-card\">`), pero el listado mezcla la exposición vigente real con \"Recorridos Virtuales\" de exposiciones ya cerradas (tours digitales, sin fecha física) — estos últimos no traen fecha `DD/MM al DD/MM` en su `<span class=\"m100-fecha-desde\">` (dicen \"Digital\" o nada), así que `daysRegex` exige explícitamente ese patrón y `skipIfNoDate` descarta automáticamente todo lo demás. Verificado con Node contra el HTML real: de 7 bloques en la página, solo 1 (la exposición físicamente vigente, \"Malditas\") pasa el filtro.\n\nSin año en la fecha del listado (\"27/08 al 11/10\") — mismo patrón que otras fuentes de esta sesión, sin dateRangeExtractor, rawDateText para que Haiku lo interprete. Descripción completa (no solo el fragmento cortado del listado) en la página de detalle, ancla estable `<div class=\"m100-entry__barra-izquierda\"><p>` — sin frase de inauguración con hora en la página de detalle, no se agrega openingTimeExtractor.",
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<article class="post-card">([\s\S]*?)<\/article>/g,
      titleLinkRegex: /<h2 class="post-card__title"><a href="([^"]+)"[^>]*>([^<]*)<\/a>/,
      daysRegex: /<span class="m100-fecha-desde">[^<]*?(\d{1,2}\/\d{1,2}\s*al\s*\d{1,2}\/\d{1,2})<\/span>/,
      skipIfNoDate: true,
    },
    fixedLocation: { location: "Estación Central", placeName: "Matucana 100", address: "Av. Matucana #100, Estación Central, Santiago" },
    descriptionExtractor: {
      pattern: /m100-entry__barra-izquierda">\s*<p>([\s\S]*?)<\/p>/,
    },
  },
  {
    url: "https://www.d21virtual.cl/category/exposiciones/comunicados-d21/",
    note:
      "D21 Proyectos de Arte, Nueva de Lyon 19, dpto. 21, Providencia, Santiago — evaluada 2026-09-16, Fase 2 del repaso web-vs-Instagram (candidata \"necesita mirada directa\"). Espacio independiente fundado 2009, financiamiento FONDART, cadencia mensual real desde 2024 hasta hoy (12 comunicados en el archivo, verificado con Node contra el HTML real).\n\nWordPress con el tema tagDiv Newspaper (`td-block-span4`, `td-excerpt`) — la página de la categoría general \"Exposiciones\" mezcla 3 tipos de post por cada muestra (Comunicado + Galería de fotos + 360°), pero la subcategoría `/category/exposiciones/comunicados-d21/` trae solo el post con el texto real (\"A partir del DD de MES hasta DD de MES...\") — 12/12 bloques parsean título+link, 10/12 con fecha (los 2 restantes sin `daysRegex` no se descartan, solo quedan con rawDateText vacío, Haiku decide igual que en cualquier fuente sin fecha).\n\n**No reemplaza a la cuenta de IG @d21proyectosdearte (instagram-accounts.ts) — sigue activa, a propósito**: su nota ya documentaba que sus posts siempre traen hora exacta de inauguración (ej. \"jueves 20 de agosto, 19:00 hrs\" para esta misma exposición, \"Afecto Extraterrestre\") — confirmado que la web NO trae esa hora en ningún lado de la página de detalle (el único \"19:00\" que aparece es el horario general de atención de la galería, 11:00 a 19:00 hrs, no la inauguración). Mismo principio que galeriametropolitana.org/galeria1712.com/collectio-collectio.com: la web complementa, no reemplaza, cuando pierde una señal real que la IG sí tiene.\n\nSin año explícito en la mayoría de las fechas (\"20 de agosto hasta el 24 de septiembre\"), salvo un par de casos sueltos que sí lo incluyen — inconsistente, así que sin dateRangeExtractor, rawDateText completo para que Haiku decida. Descripción completa (primer párrafo real, no el excerpt cortado del listado) en la página de detalle, ancla estable `<!-- content --><p class=\"wp-block-paragraph\">`.",
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="td-block-span4">([\s\S]*?)<\/div> <!-- \.\/td-block-span4 -->/g,
      titleLinkRegex: /<h3 class="entry-title td-module-title"><a href="([^"]+)"[^>]*>([^<]*)<\/a>/,
      daysRegex: /<div class="td-excerpt">\s*(A partir del[^<]*)<\/div>/,
    },
    fixedLocation: { location: "Providencia", placeName: "D21", address: "Nueva de Lyon 19, dpto. 21, Providencia, Santiago" },
    descriptionExtractor: {
      pattern: /<!-- content -->\s*<p class="wp-block-paragraph">([\s\S]*?)<\/p>/,
    },
  },
  {
    url: "https://www.ilposto.cl/exposiciones/",
    note:
      "Il Posto, centro de investigación y archivo de arte — dos salas reales en direcciones distintas: Sala de Exhibición (Espoz 3150 piso -1 of 080, Vitacura) y Sala de Archivos (José Miguel de la Barra 480, of.201, Santiago Centro) — evaluada 2026-09-16, Fase 2 del repaso web-vs-Instagram (candidata \"necesita mirada directa\"). Archivo histórico completo desde 2023 con fechas mes+año siempre presentes.\n\n**Reemplaza a la cuenta de IG @ilposto.cl (removida de instagram-accounts.ts en este mismo cambio)**: su propia nota (2026-08-14) ya medía un rendimiento bajo — de 6 posts muestreados, solo 1 era una inauguración real (\"Del objeto al misterio\", Juan Pablo Langlois, la MISMA exposición que hoy está vigente en la web), el resto convocatorias/lanzamiento de libro/presentación de becarios. La web da exactamente las 2 exposiciones vigentes con markup limpio, sin ese ruido, y sin perder ninguna señal (no se encontró frase de hora de inauguración en ningún lado, ni en la web ni documentada en la nota de la IG).\n\nMarkup limpio y repetible (`<div class=\"col s12 l6 card\">` — la sección \"Exposiciones pasadas\" usa un markup totalmente distinto, no capturado, pero no hace falta: solo interesan las 2 activas). 2/2 ítems parsean título+link+descripción+fecha+sala, verificado con Node contra el HTML real y con un fetch real contra el sitio.\n\n**Sin fixedLocation, a propósito** (mismo motivo que la nota original de la IG): dos salas en dos comunas distintas — `placeRegex` captura la etiqueta de sala (\"Sala de Exhibición Vitacura\" / \"Sala de Archivos\") como locationHint para que Haiku infiera, igual que agac.cl/mapamuseo.\n\n**Sin dateRangeExtractor**: el formato de fecha varía entre exposiciones (\"agosto ⎯ 2026 / enero ⎯ 2027\" para una que cruza el año, \"mayo ⎯ octubre 2026\" para una que no) y nunca da día, solo mes — nada estructurado que extraer sin inventar un día. rawDateText completo para que Haiku interprete. Descripción completa ya viene en el propio bloque del listado (`<p>` tras el `<h4>`), sin necesidad de fetch a la página de detalle.",
    lastReviewedAt: "2026-09-16",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="col s12 l6 card">([\s\S]*?)(?=<div class="col s12 l6 card">|<div class="filter">)/g,
      titleLinkRegex: /<h4><a class="black-text" href="([^"]+)"[^>]*>([^<]*)<\/a>/,
      daysRegex: /right-align capitalize[^>]*>\s*(?:<br\/>)?<p>([\s\S]*?)<\/p>/,
      descriptionRegex: /<\/h4>\s*<p>([^<]*)<\/p>/,
      placeRegex: /location_on<\/span>\s*([^<]*)<\/span>/,
    },
  },
  {
    url: "https://rancaguacultura.cl/event-directory/list/",
    note:
      'Rancagua Cultura (Corporación de la Cultura y las Artes de la I. Municipalidad de Rancagua) — encontrada 2026-09-17 vía el grafo de coautores de Instagram (docs/region-discovery.md "The collab graph as a discovery channel"): `centrocultural.oriente` y `centroculturalbaquedano` co-postearon con cuentas registradas; ambas resultaron ser sedes de esta misma corporación, así que se agrega la corporación completa en vez de las cuentas IG sueltas — cubre de una vez Casa de la Cultura, Espacio Cultural La Merced, Centro Cultural Oriente y Centro Cultural y Teatro Baquedano (más Teatro Regional Lucho Gatica, mayoritariamente música/teatro).\n\n"The Events Calendar" (Modern Tribe/StellarWP), mismo plugin que mallecoescultura.cl, confirmado con Node contra el HTML real de `/event-directory/list/` (12/12 bloques parsean título+link+fecha+sala). Sin filtro de categoría "exposición" disponible (a diferencia de Malleco): las categorías `tribe_events_cat-*` son POR SEDE, no por disciplina, así que el feed mezcla ópera, talleres, conciertos y homenajes con las exposiciones reales — densidad medida sobre los 11 eventos próximos visibles al evaluar: 3 exposiciones genuinas (expo fotográfica Fundación Sewell, "El nombre de mis calles", muestra permanente) + 1 presentación de libro, resto no-visual — mismo orden de densidad que centex.cultura.gob.cl (7-8/12), aceptado con el mismo tradeoff; Haiku hace el juicio de alcance real como en cualquier otra fuente.\n\n**Sin dateRangeExtractor a nivel de listado**: el `<time datetime="...">` de la tarjeta solo da la fecha de INICIO en ISO; la fecha de término solo existe como texto libre (`tribe-event-date-end`), y el año aparece de forma inconsistente (a veces "8 septiembre- 10:00", a veces "1 enero, 2026- 10:30") — mismo patrón de fraseo inconsistente ya visto varias veces en esta fuente de datos (aninatgaleria.org/centex/d21virtual.cl), así que no se intenta parsear del listado.\n\n**En su lugar, `detailDateRangeExtractor` contra un JSON-LD real por evento** (confirmado con Node contra 2 páginas de detalle reales): cada página de evento trae `<script type="application/ld+json">{"@type":"Event",...,"startDate":"2026-09-08T10:00:00-03:00","endDate":"2026-09-30T17:30:00-03:00","location":{"name":"Espacio Cultural La Merced","address":{"streetAddress":"Estado 339","addressRegion":"Rancagua","addressCountry":"Chile"}}}</script>` — fechas ISO limpias, capturadas ANTES de la curación (page-fetch.ts\'s enrichBrightSourceItemDetails corre para todo item con structuredStartDate null, no solo los aprobados), igual que mssa.cl. Nunca se usó el título/nombre de ese JSON-LD para nada: WordPress lo emite con `\\uXXXX` para cada tilde/ñ (confirmado: "ARTESAN\\u00cdA", "A\\u00d1OS") — inútil como texto para Haiku sin decodificar, así que título/link/sala se toman del HTML normal del listado (UTF-8 real, sin escapar), y el JSON-LD se usa solo para los dos campos numéricos (fechas) donde el escapeo no importa.\n\n`locationExtractor` reutiliza el mismo JSON-LD en la página de detalle (`"addressRegion":"([^"]+)"` → "Rancagua" siempre, mismo patrón que `"addressLocality"` en la fuente de arriba) para fijar la comuna de forma determinística en vez de dejársela a Haiku — la sede (placeName) sí varía por evento y se pasa como locationHint vía `placeRegex` (texto limpio del listado, ej. "Espacio Cultural La Merced"), mismo patrón que mallecoescultura.cl (agregador real, sin fixedLocation porque la sede varía, aunque acá la comuna en sí es siempre la misma).\n\nSin descriptionExtractor: las 2 páginas de detalle muestreadas no tienen prosa real, solo la imagen de WhatsApp reinsertada — el título ya es suficientemente descriptivo en este formato (ej. "EXPOSICIÓN «EL NOMBRE DE MIS CALLES», DE BANCA FRISIUS – ENTRADA LIBERADA – ESPACIO CULTURAL LA MERCED").',
    lastReviewedAt: "2026-09-17",
    extractor: {
      kind: "articleList",
      blockRegex: /<article\s+class="tribe-events-calendar-list__event[^"]*"\s*>([\s\S]*?)<\/article>/g,
      titleLinkRegex:
        /tribe-events-calendar-list__event-title[^"]*"\s*>\s*<a\s+href="([^"]+)"[\s\S]*?>\s*([^<]+?)\s*<\/a>/,
      daysRegex: /tribe-events-calendar-list__event-datetime-wrapper[^"]*"\s*>([\s\S]*?)<\/div>/,
      placeRegex: /tribe-events-calendar-list__event-venue-title[^"]*"\s*>\s*([^<]+?)\s*<\/span>/,
    },
    detailDateRangeExtractor: {
      pattern: /"startDate":"(?<startIso>\d{4}-\d{2}-\d{2})T[\s\S]*?"endDate":"(?<endIso>\d{4}-\d{2}-\d{2})T/,
    },
    locationExtractor: {
      pattern: /"addressRegion":"([^"]+)"/,
    },
  },
  {
    url: "https://www.safa.cl/programa/agenda.json",
    note:
      "SAFA — Santiago Festival de las Artes (safa.cl), primera edición 6-11 oct 2026: 150+ espacios, 800+ actividades en Santiago, Providencia, Vitacura, Las Condes, Lo Barnechea y Ñuñoa. Agregador de otros espacios, NO un espacio propio (sin fixedLocation; comuna y venue por actividad). Agregado 2026-10-11, DESPUÉS de la edición, tras perder la inauguración de Taller Infante (aviso de Camila): casi todo SAFA no estaba en la base. La página /programa/agenda se arma en el cliente desde dos JSON públicos (robots.txt abierto, fetch plano alcanza, sin headless): este /programa/agenda.json (programa completo + tipos por actividad) y /programa/eventos/detalle?ids=... (descripción, foto, espacio, dirección, comuna y horas reales por día; 40 ids por llamada). Filtra por tipo ANTES de Haiku: solo Exposición e Inauguración (127 de 243 actividades en la edición 2026); las 116 descartadas eran visitas mediadas, talleres, charlas, conversatorios, música, cine y encuentros/taller abierto — fuera de alcance por la regla del formato. LÍMITE CONOCIDO: ninguna de las 102 descripciones de Exposición declara el rango real de la muestra, así que runStart/runEnd son el primer/último día en que SAFA la lista abierta (la ventana del festival), no necesariamente su cierre real; una muestra que sigue después de SAFA figurará terminada el 11-oct si esta es la única fuente (las fuentes del propio espacio, fixedLocation, ganan los empates — esta cuenta como agregadora). Una actividad Inauguración con hora de inicio real (≠00:00) da openingDatetime determinístico (el primer día listado); la Exposición y la Inauguración del mismo espacio con título idéntico se fusionan en un ítem (14 de 26 en 2026). Sin página pública por actividad (el click solo abre un modal): sourceUrl = ficha pública del espacio + ?evento=<id>&edicion=<año> (única por actividad: rejected_candidates se indexa por source_url; el año evita colisión si la próxima edición reutiliza ids). Actividades con dirección_confidencial se saltan. Emails de contacto en descripciones se borran. Fuera de edición el endpoint puede quedar vacío o con la edición pasada: los ítems con fecha pasada se descartan gratis antes de Haiku (isObviouslyExpiredByDate), así que fetch semanal sin costo hasta que publiquen la siguiente — revisar el URL y los tipos cuando anuncien la edición 2027.",
    lastReviewedAt: "2026-10-11",
    extractor: {
      kind: "safaAgendaApi",
      detailUrl: "https://www.safa.cl/programa/eventos/detalle",
      venuePageBaseUrl: "https://www.safa.cl/programa/espacio",
      includeTipos: ["Exposición", "Inauguración"],
    },
  },
  {
    url: "https://gam.cl/es/que-hacer-en-gam/artesvisuales/",
    note:
      "Centro Cultural Gabriela Mistral (GAM), Av. Libertador Bernardo O'Higgins 227, Santiago — evaluada 2026-10-12 con la lista de espacios de SAFA (grupo de espacios ya en venues sin fuente propia); implementada por pedido de Daniel el mismo día. Centro cultural multidisciplinario, pero su sección \"Artes Visuales y Mediales\" es una página HTML renderizada en servidor (sin API ni JS) con un bloque por muestra (`box-cat`): título, rango de fechas y enlace a su ficha (/artesvisuales/<slug>/); el fetch normal alcanza. Al evaluar traía 6: La Veta (25 Jun al 25 Oct 2026), COCÚN (14 al 25 Oct), Del León a la Bestia, 100 años de animación en Chile (19 al 31 Oct, Ma a Sá 10 a 18 h), Exposición Salvataje (20 Oct al 30 Dic), SUBREALISTAS (27 al 31 Oct, con un concierto el 30) y Mundo Pepo (12 Nov al 27 Dic); ninguna de las 5 próximas estaba en events (GAM tenía 6 eventos por Instagram de terceros, arteinformado y chilecultura). La sección mezcla artes visuales con medios, animación y música: Haiku juzga el alcance (COCÚN, la animación y SUBREALISTAS pueden quedar fuera). Formatos de fecha vistos: \"D al D Mon YYYY\" y \"D Mon al D Mon YYYY\" (mes y año de inicio omitidos cuando coinciden con los del fin; extractDateRange los hereda, incluido el cruce de año nuevo), con el horario a continuación en el mismo bloque. La listing no trae prosa: la descripción se recupera de la ficha de cada muestra (`div.description`) antes de curar. Sin openingTimeExtractor: las fichas mencionan la inauguración solo a veces y con frases distintas (ej. \"se inaugurará el jueves 25 de junio a las 19 horas\"). La imagen del listado es una miniatura recortada (`fill-450x397`) puesta como background-image. fixedLocation Santiago.",
    lastReviewedAt: "2026-10-12",
    extractor: {
      kind: "articleList",
      blockRegex: /<div class="box-cat side-box-stickers">([\s\S]*?)<div class="overlay"><\/div>/g,
      titleLinkRegex: /<a href="([^"]+)"[^>]*>[\s\S]*?<div class="title[^"]*">\s*<p>([\s\S]*?)<\/p>/,
      daysRegex: /<div class="date[^"]*">([\s\S]*?)<\/div>/,
      dateRangeExtractor: {
        pattern: /(?<startDay>\d{1,2})(?:\s+(?<startMonth>[A-Za-z]{3})[a-z]*)?(?:\s+(?<startYear>\d{4}))?\s+al\s+(?<endDay>\d{1,2})\s+(?<endMonth>[A-Za-z]{3})[a-z]*\s+(?<endYear>\d{4})/,
      },
    },
    descriptionExtractor: {
      pattern: /<div class="description[^"]*">([\s\S]*?)<\/div>/,
    },
    fixedLocation: { location: "Santiago", placeName: "Centro Cultural Gabriela Mistral (GAM)", address: "Av. Libertador Bernardo O'Higgins 227, Santiago" },
  },
];

export function knownSourceDomain(url: string): string {
  return new URL(url).hostname;
}

// Used by lib/page-fetch.ts's enrichCandidates to decide, per candidate,
// whether its sourceUrl's domain is opted in to opening-time enrichment.
export function findOpeningTimeConfig(sourceUrl: string): OpeningTimeConfig | null {
  let domain: string;
  try {
    domain = knownSourceDomain(sourceUrl);
  } catch {
    return null; // unparseable URL — not our problem here
  }
  return KNOWN_SOURCES.find((s) => s.openingTimeExtractor && knownSourceDomain(s.url) === domain)?.openingTimeExtractor ?? null;
}

// Used by lib/page-fetch.ts's enrichCandidates to decide, per candidate,
// whether its sourceUrl's domain is opted in to description recovery.
export function findDescriptionConfig(sourceUrl: string): DescriptionConfig | null {
  let domain: string;
  try {
    domain = knownSourceDomain(sourceUrl);
  } catch {
    return null;
  }
  return KNOWN_SOURCES.find((s) => s.descriptionExtractor && knownSourceDomain(s.url) === domain)?.descriptionExtractor ?? null;
}

// Used by lib/page-fetch.ts's enrichCandidates to decide, per candidate,
// whether its sourceUrl's domain is opted in to deterministic comuna
// recovery (real aggregator sources only — see locationExtractor's own
// doc comment on KnownSource).
export function findLocationConfig(sourceUrl: string): DescriptionConfig | null {
  let domain: string;
  try {
    domain = knownSourceDomain(sourceUrl);
  } catch {
    return null;
  }
  return KNOWN_SOURCES.find((s) => s.locationExtractor && knownSourceDomain(s.url) === domain)?.locationExtractor ?? null;
}

// Used by lib/page-fetch.ts's enrichBrightSourceItemDetails to decide,
// per item, whether its sourceUrl's domain is opted in to pre-curation
// runStartDate/runEndDate recovery from the detail page.
export function findDetailDateRangeConfig(sourceUrl: string): DateRangeConfig | null {
  let domain: string;
  try {
    domain = knownSourceDomain(sourceUrl);
  } catch {
    return null;
  }
  return KNOWN_SOURCES.find((s) => s.detailDateRangeExtractor && knownSourceDomain(s.url) === domain)?.detailDateRangeExtractor ?? null;
}

// Used by run.ts's duplicate-replacement logic (2026-07-28): when a new
// candidate and an already-stored event turn out to be the same real
// exhibition (per the location+date/title dedup fingerprint) and neither
// has a confirmed opening date+time to break the tie, the venue's own
// site should win over an aggregator that merely re-lists it — a real
// case (MSSA vs. chilecultura.gob.cl) showed the national aggregator can
// carry a stale run_end_date the museum's own page has already corrected.
// Reuses `fixedLocation`'s absence as the aggregator signal rather than a
// new dedicated field — every KNOWN_SOURCES entry without one today
// (artes.uchile.cl, uchile.cl root, arteinformado.com, mallecoescultura.cl,
// chilecultura.gob.cl) is already documented as a genuine multi-venue
// aggregator, and every one WITH `fixedLocation` is a single venue's own
// site. The one case this signal alone can't tell apart — a real
// multi-venue "original" source (e.g. a gallery network posting its own
// events across several sedes, no fixedLocation but still the primary
// source) — showed up for the first time 2026-09-04 (mac.uchile.cl, two
// real comunas, own authoritative page): `isPrimarySource` overrides the
// inference for exactly that case. A sourceUrl that doesn't match any
// known source at all (e.g. a Tavily-discovered social media post) is
// treated as NOT an aggregator — it's a primary post, not a re-listing.
export function isAggregatorSource(sourceUrl: string): boolean {
  let domain: string;
  try {
    domain = knownSourceDomain(sourceUrl);
  } catch {
    return false;
  }
  const match = KNOWN_SOURCES.find((s) => knownSourceDomain(s.url) === domain);
  return match !== undefined && !match.fixedLocation && !match.isPrimarySource;
}
