import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyKnownExclusionsFilter,
  applyLocationFilter,
  buildBrightSourceBlock,
  buildBrightSourceSystemPrompt,
  buildQueries,
  currentMonthLabel,
  curateBrightSourceItems,
  describeUnparseableResponse,
  enforceDateCompleteness,
  fillRunStartFromPublishedDate,
  shareOpeningAcrossSiblings,
  enforceGroundedQuotes,
  enforceLocationMatchesQuote,
  looksLikeConvocatoria,
  rejectConvocatorias,
  enforceSourceUrlInvariant,
  filterImageCandidates,
  filterKnownExclusions,
  firstOfMonthIso,
  isCurrentOrUpcoming,
  isJunkImage,
  logBareDomainSourceUrls,
  normalizeTitle,
  nullifyAggregatorSourceUrls,
  nullifyOpeningDatetimeForKnownSources,
  searchUnit,
  curate,
  type EventCandidate,
  type MessagesClient,
  type RawResult,
} from "./discover.js";
import type { BrightSourceItem } from "./extractors.js";
import type { FetchLike } from "../lib/tavily.js";

// Used as the `block` param for every curate(...) integration test below —
// real content, not a placeholder, since enforceGroundedQuotes now checks
// dateQuote/locationQuote/runStartDateQuote/runEndDateQuote against it.
const TEST_BLOCK =
  "### Muestra X\nhttps://example.cl/expo\nInauguración: 26 de julio a las 12:30 en Providencia, Santiago, Chile. Abierta desde el 5 de julio hasta el 31 de julio.";

const baseCandidate: EventCandidate = {
  title: "Muestra X",
  eventType: "exposicion",
  description: null,
  artist: null,
  runStartDate: "2026-07-05",
  runEndDate: "2026-07-31", // complete pair by default — see enforceDateCompleteness
  openingDatetime: null,
  openingTimeConfirmed: true,
  mediumType: "tradicional",
  sensitivityTags: [],
  curationReasoning: "ok",
  imageUrl: null,
  status: "approved",
  location: "Providencia, Santiago, Chile",
  placeName: null,
  sourceUrl: "https://example.cl/expo",
  dateQuote: null,
  locationQuote: "Providencia, Santiago, Chile",
  runStartDateQuote: "5 de julio", // grounded in TEST_BLOCK — see comment above
  runEndDateQuote: "31 de julio",
};

test("buildQueries produces the 3 validated templates with the month label, appending ', Chile' to disambiguate comuna-name collisions (e.g. La Reina / Reina Sofía)", () => {
  const queries = buildQueries("Providencia", new Date("2026-07-12T12:00:00Z"));
  assert.equal(queries.length, 3);
  assert.equal(queries[0], "inauguracion arte Providencia, Chile julio 2026");
  assert.equal(queries[1], "exposicion arte Providencia, Chile julio 2026");
  assert.equal(queries[2], "intervencion artistica Providencia, Chile julio 2026");
});

test("firstOfMonthIso and currentMonthLabel agree on the month", () => {
  const now = new Date(2026, 11, 31); // Dec 31, local time — no UTC drift
  assert.equal(firstOfMonthIso(now), "2026-12-01");
  assert.equal(currentMonthLabel(now), "diciembre 2026");
});

test("filterImageCandidates drops junk, requires a description, caps at 4", () => {
  const images = [
    { url: "https://x.cl/logo.png", description: "real desc" }, // junk by filename
    { url: "https://x.cl/a.svg", description: "real desc" }, // svg
    { url: "https://x.cl/obra1.jpg", description: null }, // no description
    { url: "https://x.cl/obra2.jpg", description: "afiche de la expo" },
    { url: "https://x.cl/obra3.jpg", description: "d3" },
    { url: "https://x.cl/obra4.jpg", description: "d4" },
    { url: "https://x.cl/obra5.jpg", description: "d5" },
    { url: "https://x.cl/obra6.jpg", description: "d6" }, // over the cap
  ];
  const kept = filterImageCandidates(images);
  assert.equal(kept.length, 4);
  assert.equal(kept[0].url, "https://x.cl/obra2.jpg");
});

// Real bug found 2026-08-10 building the aldeaencuentro.cl bright source:
// a genuine exhibition image named "Baner-catalogo.jpg" was silently
// dropped as junk, because isJunkImage's old plain substring check found
// "logo" inside "catalogo" (a real, common Spanish word — "catálogo").
// \blogo\b fixes this while still catching real logo files.
test("isJunkImage requires 'logo' as its own word, not just any substring — 'catalogo'/'catálogo' (a real Spanish word) must not false-positive", () => {
  assert.equal(isJunkImage("https://x.cl/wp-content/uploads/2026/03/Baner-catalogo.jpg"), false);
  assert.equal(isJunkImage("https://x.cl/Catálogo-Digital-Exposicion.png"), false);
  assert.equal(isJunkImage("https://x.cl/site-logo.png"), true, "a real logo file must still be caught");
  assert.equal(isJunkImage("https://x.cl/logo.svg"), true);
  assert.equal(isJunkImage("https://x.cl/header-logo-2026.jpg"), true);
});

test("applyLocationFilter rejects approved candidates outside Chile, including the Recoleta/Buenos Aires collision", () => {
  const filtered = applyLocationFilter([
    { ...baseCandidate, location: "Centro Cultural Recoleta, Buenos Aires, Argentina" },
    { ...baseCandidate, title: "Otra", location: "Recoleta, Santiago, Chile" },
    { ...baseCandidate, title: "Sin lugar", location: "un lugar cualquiera" },
    { ...baseCandidate, title: "Ya rechazada", status: "rejected", location: "Lima" },
  ]);

  assert.equal(filtered[0].status, "rejected");
  assert.match(filtered[0].curationReasoning, /FILTRO DE CÓDIGO/);
  assert.equal(filtered[1].status, "approved");
  assert.equal(filtered[2].status, "rejected");
  // Already-rejected candidates pass through untouched.
  assert.doesNotMatch(filtered[3].curationReasoning, /FILTRO DE CÓDIGO/);
});

test("applyLocationFilter does not false-positive on a Chilean place that contains a foreign country's name", () => {
  // Real production bug (first live run): "Parque Ecuador" is a real,
  // well-known park in Concepción, Chile — a naive substring check against
  // "ecuador" rejected it. The override only fires on an exact trailing
  // "..., <country>" segment now, not anywhere in the string.
  const filtered = applyLocationFilter([
    { ...baseCandidate, location: "Concepción, Parque Ecuador" },
  ]);
  assert.equal(filtered[0].status, "approved");
});

test("enforceGroundedQuotes keeps a candidate whose dateQuote and locationQuote both appear literally in the block", () => {
  const block = "### Muestra X\nInauguración: 4 de junio, 19 hrs. Providencia, Santiago, Chile.";
  const filtered = enforceGroundedQuotes(
    [{ ...baseCandidate, openingDatetime: "2026-06-04T19:00:00.000Z", dateQuote: "4 de junio, 19 hrs" }],
    block,
  );
  assert.equal(filtered[0].status, "approved");
  assert.ok(filtered[0].openingDatetime);
});

// Reproduces the real case found 2026-07-22: "Inauguración de arte
// visual" (Curacautín) was curated with "Inauguración: 09 de julio del
// 2026 a las 19:00 horas" cited as confirmed — a phrase that never
// appeared anywhere in the real source text, which was actually about a
// different exhibition closing (not opening) in a different city.
test("enforceGroundedQuotes nulls openingDatetime (keeps the candidate) when dateQuote doesn't appear in the block — fabricated date, real production case", () => {
  const block = "### Muestra X\nLa exposición estará en Espacio Cultural La Merced hasta el tres de julio. Providencia, Santiago, Chile.";
  const filtered = enforceGroundedQuotes(
    [
      {
        ...baseCandidate,
        openingDatetime: "2026-07-09T23:00:00.000Z",
        dateQuote: "Inauguración: 09 de julio del 2026 a las 19:00 horas",
      },
    ],
    block,
  );
  assert.equal(filtered[0].status, "approved", "rest of the candidate survives — it may still be a valid expo");
  assert.equal(filtered[0].openingDatetime, null);
  assert.equal(filtered[0].openingTimeConfirmed, false);
});

test("enforceGroundedQuotes nulls openingDatetime when dateQuote is missing entirely", () => {
  const filtered = enforceGroundedQuotes([{ ...baseCandidate, openingDatetime: "2026-07-09T23:00:00.000Z", dateQuote: null }], TEST_BLOCK);
  assert.equal(filtered[0].openingDatetime, null);
});

// Real production case (2026-07-23): an exhibition that had actually
// already closed on 2026-05-22 was stored with runEndDate 2026-07-24 —
// dateQuote/enforceGroundedQuotes only ever covered openingDatetime, so a
// fabricated run-date range slipped through with no grounding check at
// all until now.
test("enforceGroundedQuotes nulls runEndDate (keeps the candidate) when runEndDateQuote doesn't appear in the block — fabricated end date, real production case", () => {
  const block = "### Muestra X\nLa muestra está abierta desde el 5 de julio. Providencia, Santiago, Chile.";
  const filtered = enforceGroundedQuotes(
    [{ ...baseCandidate, runStartDateQuote: "5 de julio", runEndDateQuote: "24 de julio" }],
    block,
  );
  assert.equal(filtered[0].status, "approved", "rest of the candidate survives — a real exhibition without a known end date");
  assert.equal(filtered[0].runStartDate, "2026-07-05");
  assert.equal(filtered[0].runEndDate, null);
});

// Real production case (2026-07-23): a real start date of 2026-05-07 was
// stored as 2026-07-01 — the reverse of the runEndDate case above, same
// missing guardrail.
test("enforceGroundedQuotes nulls runStartDate when runStartDateQuote doesn't appear in the block, independently of runEndDate", () => {
  const block = "### Muestra X\nLa muestra cierra el 31 de julio. Providencia, Santiago, Chile.";
  const filtered = enforceGroundedQuotes(
    [{ ...baseCandidate, runStartDateQuote: "12 de julio", runEndDateQuote: "31 de julio" }],
    block,
  );
  assert.equal(filtered[0].status, "approved");
  assert.equal(filtered[0].runStartDate, null);
  assert.equal(filtered[0].runEndDate, "2026-07-31");
});

test("enforceGroundedQuotes nulls both run dates when both quotes are missing, but leaves an already-confirmed openingDatetime untouched", () => {
  const filtered = enforceGroundedQuotes(
    [
      {
        ...baseCandidate,
        openingDatetime: "2026-07-26T16:30:00.000Z",
        dateQuote: "26 de julio a las 12:30",
        runStartDateQuote: null,
        runEndDateQuote: null,
      },
    ],
    TEST_BLOCK,
  );
  assert.equal(filtered[0].status, "approved");
  assert.equal(filtered[0].runStartDate, null);
  assert.equal(filtered[0].runEndDate, null);
  assert.ok(filtered[0].openingDatetime, "openingDatetime is grounded independently and survives");
});

// Reproduces the real case found 2026-07-22: "Intervención artística de
// Víctor García Cuevas" was curated with a Chilean comuna as its
// location — the real post was about an exhibition in Jaén, Spain, which
// the source text never disputes being outside Chile because it never
// claims Chile at all.
test("enforceGroundedQuotes rejects the whole candidate when locationQuote doesn't appear in the block — fabricated location, real production case", () => {
  const block = "### Intervención\nEl próximo sábado vuelvo a habitar el refugio antiaéreo de la Guerra Civil de Jaén.";
  const filtered = enforceGroundedQuotes([{ ...baseCandidate, location: "Corral, Los Ríos, Chile", locationQuote: "Corral, Los Ríos, Chile" }], block);
  assert.equal(filtered[0].status, "rejected");
});

test("enforceGroundedQuotes rejects the whole candidate when locationQuote is missing entirely", () => {
  const filtered = enforceGroundedQuotes([{ ...baseCandidate, locationQuote: null }], TEST_BLOCK);
  assert.equal(filtered[0].status, "rejected");
});

test("enforceGroundedQuotes leaves already-rejected candidates untouched", () => {
  const filtered = enforceGroundedQuotes([{ ...baseCandidate, status: "rejected", locationQuote: null }], TEST_BLOCK);
  assert.equal(filtered[0].status, "rejected");
});

test("enforceGroundedQuotes normalizes whitespace/case — doesn't false-reject on trivial formatting differences", () => {
  const block = "### Muestra X\n  Providencia,   SANTIAGO,\nChile  ";
  const filtered = enforceGroundedQuotes([{ ...baseCandidate, locationQuote: "Providencia, Santiago, Chile" }], block);
  assert.equal(filtered[0].status, "approved");
});

// Real production gap, found 2026-07-22 (first run after this filter
// shipped): checking a quote against the WHOLE block let Haiku cite real
// text from a DIFFERENT result in the same batch and misattribute it to
// an unrelated candidate. Two confirmed cases: "Instalación País: Chile
// 2026" (a plain photo post, no date at all) got a fabricated Cerrillos
// venue/date; "Expo Noah Bliazi" got an inauguración quote that was real
// text from an unrelated Puente Alto workshops post. This reproduces that
// exact shape: two results in one block, a candidate citing the OTHER
// result's real text as if it were its own.
test("enforceGroundedQuotes checks a candidate's quotes only against its OWN result section — a quote that's real but belongs to a different result doesn't count", () => {
  const block = [
    "## Resultados",
    "",
    "### Instalación País: Chile 2026\nhttps://www.instagram.com/p/DWz9QRfkfhr\nUna de las fotos de la selección de Chile. Urban Installations, 1993-2026.",
    "### Otra exposición\nhttps://example.cl/otra-expo\nInauguración: 9 de julio en Cerrillos, Santiago.",
  ].join("\n\n");

  const filtered = enforceGroundedQuotes(
    [
      {
        ...baseCandidate,
        sourceUrl: "https://www.instagram.com/p/DWz9QRfkfhr", // its OWN section has no date/venue at all
        openingDatetime: "2026-07-09T00:00:00.000Z",
        dateQuote: "9 de julio", // real text, but from the OTHER result
        locationQuote: "Cerrillos, Santiago", // real text, but from the OTHER result
      },
    ],
    block,
  );

  assert.equal(filtered[0].status, "rejected", "the location quote isn't in this candidate's own section, even though it's real text elsewhere in the block");
});

test("enforceGroundedQuotes still grounds correctly when quotes genuinely belong to the candidate's own section, in a multi-result block", () => {
  const block = [
    "## Resultados",
    "",
    "### Instalación País: Chile 2026\nhttps://www.instagram.com/p/DWz9QRfkfhr\nUna de las fotos de la selección de Chile. Urban Installations, 1993-2026.",
    "### Otra exposición\nhttps://example.cl/otra-expo\nInauguración: 9 de julio en Cerrillos, Santiago.",
  ].join("\n\n");

  const filtered = enforceGroundedQuotes(
    [{ ...baseCandidate, sourceUrl: "https://example.cl/otra-expo", openingDatetime: "2026-07-09T00:00:00.000Z", dateQuote: "9 de julio", locationQuote: "Cerrillos, Santiago" }],
    block,
  );

  assert.equal(filtered[0].status, "approved");
  assert.ok(filtered[0].openingDatetime);
});

test("enforceGroundedQuotes falls back to checking the whole block when a candidate's sourceUrl doesn't match any result section (e.g. an aggregator URL)", () => {
  const block = "### Muestra X\nhttps://example.cl/expo\nInauguración: 26 de julio a las 12:30 en Providencia, Santiago, Chile.";
  const filtered = enforceGroundedQuotes(
    [{ ...baseCandidate, sourceUrl: "https://agenda.cl/listado-general", locationQuote: "Providencia, Santiago, Chile" }],
    block,
  );
  assert.equal(filtered[0].status, "approved");
});

// Real production case (2026-07-23): the same event (a "Casa Cultural
// Yanulaque" post, real venue in Arica) surfaced under two different
// comuna searches in one run. enforceGroundedQuotes alone let it through
// both times — locationQuote can legitimately cite just a venue/account
// name (see buildSystemPrompt), so a candidate can pass grounding while
// `location` still claims a comuna that quote never actually supports.
test("enforceLocationMatchesQuote keeps a candidate whose location text appears in its own locationQuote", () => {
  const filtered = enforceLocationMatchesQuote([
    { ...baseCandidate, location: "Providencia, Santiago, Chile", locationQuote: "el evento se realiza en Providencia" },
  ]);
  assert.equal(filtered[0].status, "approved");
});

test("enforceLocationMatchesQuote rejects when the comuna in location never appears in locationQuote — real production case", () => {
  const filtered = enforceLocationMatchesQuote([
    { ...baseCandidate, location: "Antofagasta", locationQuote: "Casa Cultural Yanulaque presenta Confluencias" },
  ]);
  assert.equal(filtered[0].status, "rejected");
  assert.match(filtered[0].curationReasoning, /FILTRO DE CÓDIGO/);
});

test("enforceLocationMatchesQuote allows a comuna grounded only via an account/venue name that embeds it, per the prompt's own allowance", () => {
  const filtered = enforceLocationMatchesQuote([
    { ...baseCandidate, location: "Quilpué", locationQuote: "@culturaquilpue" },
  ]);
  assert.equal(filtered[0].status, "approved");
});

test("enforceLocationMatchesQuote leaves already-rejected candidates untouched", () => {
  const filtered = enforceLocationMatchesQuote([
    { ...baseCandidate, status: "rejected", location: "Antofagasta", locationQuote: null },
  ]);
  assert.equal(filtered[0].status, "rejected");
});

test("enforceLocationMatchesQuote is accent/case/whitespace-insensitive", () => {
  const filtered = enforceLocationMatchesQuote([
    { ...baseCandidate, location: "Ñuñoa, Santiago", locationQuote: "el mural está en   NUNOA,   junto a la plaza" },
  ]);
  assert.equal(filtered[0].status, "approved");
});

// Real production crash (2026-07-23, arteinformado.com): `location` is
// typed as always-a-string, but Haiku violated that at runtime — same
// class of bug as the 2026-07-22 location:null crash this filter chains
// after (applyLocationFilter/isChileanLocation already guard against it;
// this newer filter, added the same day as that fix, didn't). Crashed the
// entire bright-sources pass with "Cannot read properties of null
// (reading 'replace')" rather than rejecting the one bad candidate.
test("enforceLocationMatchesQuote rejects rather than throws when location itself is null, despite the declared type", () => {
  const filtered = enforceLocationMatchesQuote([
    { ...baseCandidate, location: null as unknown as string, locationQuote: "algo" },
  ]);
  assert.equal(filtered[0].status, "rejected");
});

// Real production case: a prompt-only fix (adding this exact real post as
// a negative example, PR #104) proved unreliable — the SAME post was
// approved again on the very next run. This deterministic check exists
// because a free-text example is a suggestion, not a hard rule.
test("looksLikeConvocatoria detects a real convocatoria post", () => {
  const text = "🎨 ¡Últimos días para postular a Confluencias! EXPOSICIÓN COLECTIVA 2026🖼️ Postular es fácil: completa el formulario, envía tu portafolio y participa con hasta 3 obras.";
  assert.equal(looksLikeConvocatoria(text), true);
});

test("looksLikeConvocatoria does not flag a real exhibition that only mentions a PAST convocatoria retrospectively", () => {
  const text = "Obra seleccionada en la convocatoria 2025 del Ministerio de las Culturas, ahora en exhibición hasta el 30 de julio.";
  assert.equal(looksLikeConvocatoria(text), false);
});

test("looksLikeConvocatoria requires a companion term, not just the word 'postular' alone", () => {
  assert.equal(looksLikeConvocatoria("Los artistas postularon el año pasado y hoy inauguran su muestra."), false);
});

test("rejectConvocatorias rejects an approved candidate whose own section contains convocatoria language", () => {
  const block = [
    "### Confluencias II\nhttps://www.instagram.com/reel/DYbCzycO4P4\n¡Últimos días para postular a Confluencias! Postular es fácil: completa el formulario, envía tu portafolio.",
  ].join("\n\n");
  const filtered = rejectConvocatorias(
    [{ ...baseCandidate, sourceUrl: "https://www.instagram.com/reel/DYbCzycO4P4" }],
    block,
  );
  assert.equal(filtered[0].status, "rejected");
});

test("rejectConvocatorias only checks a candidate's OWN section, same cross-contamination guard as enforceGroundedQuotes", () => {
  const block = [
    "### Confluencias II\nhttps://www.instagram.com/reel/DYbCzycO4P4\n¡Últimos días para postular a Confluencias! Postular es fácil: completa el formulario, envía tu portafolio.",
    "### Otra exposición\nhttps://example.cl/otra-expo\nExposición inaugurada, visitas hasta el 30 de julio.",
  ].join("\n\n");
  const filtered = rejectConvocatorias([{ ...baseCandidate, sourceUrl: "https://example.cl/otra-expo" }], block);
  assert.equal(filtered[0].status, "approved");
});

test("rejectConvocatorias leaves already-rejected candidates untouched", () => {
  const block = "### X\nhttps://x.cl/y\nPostular es fácil: completa el formulario, envía tu portafolio.";
  const filtered = rejectConvocatorias([{ ...baseCandidate, status: "rejected", sourceUrl: "https://x.cl/y" }], block);
  assert.equal(filtered[0].status, "rejected");
});

test("nullifyAggregatorSourceUrls nulls sourceUrl when 2+ approved candidates share it (a listing page, not an event page), but leaves a uniquely-sourced one alone", () => {
  const listing = "https://agenda.cl/listado";
  const candidates = [
    { ...baseCandidate, title: "Uno", sourceUrl: listing },
    { ...baseCandidate, title: "Dos", sourceUrl: listing },
    { ...baseCandidate, title: "Tres", sourceUrl: "https://sitio.cl/evento-tres" },
  ];
  const result = nullifyAggregatorSourceUrls(candidates);
  assert.equal(result[0].sourceUrl, null);
  assert.equal(result[1].sourceUrl, null);
  assert.equal(result[2].sourceUrl, "https://sitio.cl/evento-tres");
});

test("nullifyAggregatorSourceUrls ignores rejected candidates and null sourceUrls when counting", () => {
  const shared = "https://agenda.cl/listado";
  const candidates = [
    { ...baseCandidate, title: "Aprobada", sourceUrl: shared },
    { ...baseCandidate, title: "Rechazada", status: "rejected" as const, sourceUrl: shared },
    { ...baseCandidate, title: "Sin URL", sourceUrl: null },
  ];
  const result = nullifyAggregatorSourceUrls(candidates);
  // Only one APPROVED candidate actually has this URL — not shared, stays.
  assert.equal(result[0].sourceUrl, shared);
  assert.equal(result[1].sourceUrl, shared, "rejected candidates pass through untouched");
  assert.equal(result[2].sourceUrl, null);
});

test("nullifyAggregatorSourceUrls does NOT null a sourceUrl shared by candidates reporting the SAME title — real bug (2026-08-10): a rolling 30-day agenda (artes.uchile.cl) lists one real exhibition once per open day, each block correctly resolving the identical per-event detail page; nulling it made enforceSourceUrlInvariant reject every real exhibition on that source, every run", () => {
  const detailPage = "https://artes.uchile.cl/agenda/241838/materia-sensible";
  const candidates = [
    { ...baseCandidate, title: "Materia sensible", sourceUrl: detailPage },
    { ...baseCandidate, title: "Materia sensible", sourceUrl: detailPage },
    { ...baseCandidate, title: "MATERIA SENSIBLE", sourceUrl: detailPage }, // repeat listing, different casing — still the same event
  ];
  const result = nullifyAggregatorSourceUrls(candidates);
  assert.equal(result[0].sourceUrl, detailPage);
  assert.equal(result[1].sourceUrl, detailPage);
  assert.equal(result[2].sourceUrl, detailPage);
});

test("enforceSourceUrlInvariant forces approved events without sourceUrl to rejected (Haiku prompt violation)", () => {
  const candidates = [
    { ...baseCandidate, title: "Aprobado con URL", status: "approved" as const, sourceUrl: "https://x.cl" },
    { ...baseCandidate, title: "Aprobado sin URL (invariante violado)", status: "approved" as const, sourceUrl: null },
    { ...baseCandidate, title: "Rechazado sin URL (ok)", status: "rejected" as const, sourceUrl: null },
  ];
  const result = enforceSourceUrlInvariant(candidates);
  assert.equal(result[0].status, "approved", "approved with sourceUrl passes through");
  assert.equal(result[1].status, "rejected", "approved without sourceUrl is forced to rejected");
  assert.match(result[1].curationReasoning, /invariante/);
  assert.equal(result[2].status, "rejected", "rejected without sourceUrl is unchanged");
});

test("logBareDomainSourceUrls logs a warning for an approved candidate whose sourceUrl is a bare domain root, but does NOT change its status — real audit finding (2026-07-20): 2 approved events had sourceUrl pointing only to a homepage, not the actual event page; a hard rejection risks false-rejecting a small comuna's genuinely single-page site", () => {
  const candidates = [
    { ...baseCandidate, title: "Bare root", status: "approved" as const, sourceUrl: "https://culturacopiapo.cl" },
    { ...baseCandidate, title: "Bare root with trailing slash", status: "approved" as const, sourceUrl: "https://museoregionalaysen.gob.cl/" },
    { ...baseCandidate, title: "Specific page", status: "approved" as const, sourceUrl: "https://example.cl/agenda/mi-expo" },
  ];
  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (msg: string) => logs.push(msg);
  try {
    const result = logBareDomainSourceUrls(candidates);
    assert.deepEqual(result, candidates, "candidates and their status are never modified");
    assert.equal(logs.length, 2);
    assert.match(logs[0], /Bare root".*culturacopiapo\.cl/);
    assert.match(logs[1], /Bare root with trailing slash/);
  } finally {
    console.log = originalLog;
  }
});

test("logBareDomainSourceUrls ignores rejected candidates and candidates with no sourceUrl or an unparseable one", () => {
  const candidates = [
    { ...baseCandidate, status: "rejected" as const, sourceUrl: "https://bare-root-but-rejected.cl" },
    { ...baseCandidate, status: "approved" as const, sourceUrl: null },
    { ...baseCandidate, status: "approved" as const, sourceUrl: "not a url" },
  ];
  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (msg: string) => logs.push(msg);
  try {
    logBareDomainSourceUrls(candidates);
    assert.equal(logs.length, 0);
  } finally {
    console.log = originalLog;
  }
});

test("nullifyOpeningDatetimeForKnownSources nulls a fabricated openingDatetime for mavi.uc.cl and uc.cl/agenda sources — real bugs, found 2026-07-20: two MAVI-sourced events got the identical fabricated hour, a third had a visita-mediada time stored as an inauguración", () => {
  const candidates = [
    { ...baseCandidate, title: "Bare MAVI domain", sourceUrl: "https://mavi.uc.cl", openingDatetime: "2026-07-22T19:00:00.000Z" },
    { ...baseCandidate, title: "UC agenda detail page", sourceUrl: "https://www.uc.cl/agenda/actividad/mavi-uc-conmemora-su-25-aniversario", openingDatetime: "2026-07-25T20:00:00.000Z" },
  ];
  const result = nullifyOpeningDatetimeForKnownSources(candidates);
  assert.equal(result[0].openingDatetime, null);
  assert.match(result[0].curationReasoning, /FILTRO DE CÓDIGO/);
  assert.equal(result[1].openingDatetime, null);
});

test("nullifyOpeningDatetimeForKnownSources leaves other domains, null openingDatetime, and null sourceUrl untouched", () => {
  const candidates = [
    { ...baseCandidate, title: "Different domain", sourceUrl: "https://example.cl/expo", openingDatetime: "2026-07-22T19:00:00.000Z" },
    { ...baseCandidate, title: "No date to begin with", sourceUrl: "https://mavi.uc.cl", openingDatetime: null },
    { ...baseCandidate, title: "No sourceUrl", sourceUrl: null, openingDatetime: "2026-07-22T19:00:00.000Z" },
  ];
  const result = nullifyOpeningDatetimeForKnownSources(candidates);
  assert.equal(result[0].openingDatetime, "2026-07-22T19:00:00.000Z");
  assert.equal(result[1].openingDatetime, null);
  assert.equal(result[2].openingDatetime, "2026-07-22T19:00:00.000Z");
});

test("nullifyOpeningDatetimeForKnownSources doesn't treat the general uc.cl domain outside /agenda as a known no-inauguración source", () => {
  const candidates = [{ ...baseCandidate, sourceUrl: "https://www.uc.cl/noticias/algo-completamente-distinto", openingDatetime: "2026-07-22T19:00:00.000Z" }];
  const result = nullifyOpeningDatetimeForKnownSources(candidates);
  assert.equal(result[0].openingDatetime, "2026-07-22T19:00:00.000Z");
});

test("filterKnownExclusions drops a raw search result whose own title matches a known out-of-scope event, before it ever reaches Haiku", () => {
  const results: RawResult[] = [
    { title: "Festival Santiago a Mil - XXXIII edición vuelve con todo", url: "https://x.cl/1", content: "c", score: 0.9, images: [] },
    { title: "Exposición Colectiva Sala FEM 2026", url: "https://x.cl/2", content: "c", score: 0.9, images: [] },
  ];
  const filtered = filterKnownExclusions(results);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].url, "https://x.cl/2");
});

test("filterKnownExclusions also drops results from known low-quality-extraction domains, regardless of title", () => {
  const results: RawResult[] = [
    {
      title: "Guía de arte y cultura: semana del 17 al 24 de julio de 2026",
      url: "https://www.infobae.com/cultura/agenda-cultura/2026/07/17/guia-de-arte-y-cultura-semana-del-17-al-24-de-julio-de-2026",
      content: "c",
      score: 0.9,
      images: [],
    },
    { title: "Exposición Colectiva Sala FEM 2026", url: "https://x.cl/2", content: "c", score: 0.9, images: [] },
  ];
  const filtered = filterKnownExclusions(results);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].url, "https://x.cl/2");
});

test("applyKnownExclusionsFilter forces a matching approved candidate to rejected with a reasoning note, but leaves rejected/unrelated candidates untouched", () => {
  const candidates = [
    { ...baseCandidate, title: "Festival Santiago a Mil - XXXIII edición", status: "approved" as const },
    { ...baseCandidate, title: "Festival Santiago a Mil ya rechazado", status: "rejected" as const },
    { ...baseCandidate, title: "Muestra sin relación", status: "approved" as const },
  ];
  const result = applyKnownExclusionsFilter(candidates);
  assert.equal(result[0].status, "rejected");
  assert.match(result[0].curationReasoning, /FILTRO DE CÓDIGO/);
  assert.doesNotMatch(result[1].curationReasoning, /FILTRO DE CÓDIGO/, "already-rejected candidates pass through untouched");
  assert.equal(result[2].status, "approved");
});

// Tightened from month-level to day-level 2026-07-22 (see
// docs/region-discovery.md) — manual review found genuinely long-over
// events (closed 11+ days earlier) still surviving because the old rule
// only cared whether the searched MONTH was still current.
test("isCurrentOrUpcoming applies the day-level rule", () => {
  const now = new Date(Date.UTC(2026, 6, 12)); // July 12, 2026
  // Ends later today → still current.
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: "2026-07-01", runEndDate: "2026-07-12" }, now), true);
  // Ended yesterday, same month → stale under the new day-level rule (was "true" under the old month-level rule).
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: "2026-07-01", runEndDate: "2026-07-11" }, now), false);
  // Ended in a previous month → stale.
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: "2026-05-01", runEndDate: "2026-06-28" }, now), false);
  // Opens next month → valid (future event found incidentally).
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: "2026-08-09", runEndDate: null }, now), true);
  // Only an opening datetime, later today → valid.
  assert.equal(
    isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, openingDatetime: "2026-07-12T19:00:00-04:00" }, now),
    true,
  );
  // No date at all → unusable.
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: null }, now), false);
});

// Real miss found 2026-08-13 (a casachagual.cl Instagram post, "Reliquia"):
// Haiku approved it correctly (confirmed opening date+time, no run range
// at all — common for informal/self-organized spaces that never state how
// long a show stays up), but it was silently dropped here since the old
// rule only counted the exact opening day as current. Daniel's explicit
// call: a 7-day grace window after the opening, applied globally (this
// filter is shared by every bright source).
test("isCurrentOrUpcoming: an opening-only candidate (no run range at all) stays current for 7 days after the opening", () => {
  const now = new Date(Date.UTC(2026, 7, 13)); // August 13, 2026

  // Opened today → current.
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: "2026-08-13T19:00:00-04:00" }, now), true);
  // Opened 6 days ago → still within the 7-day grace window.
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: "2026-08-07T19:00:00-04:00" }, now), true);
  // Opened exactly 7 days ago → still current (grace window boundary is inclusive).
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: "2026-08-06T19:00:00-04:00" }, now), true);
  // Opened 8 days ago → past the grace window, expired.
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: "2026-08-05T19:00:00-04:00" }, now), false);
  // Opens in the future → still valid (unaffected by the grace window, same as before).
  assert.equal(isCurrentOrUpcoming({ ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: "2026-08-20T19:00:00-04:00" }, now), true);
});

test("isCurrentOrUpcoming: the grace window only applies when there's genuinely no run range — a real runEndDate is never overridden by it", () => {
  const now = new Date(Date.UTC(2026, 7, 13)); // August 13, 2026
  // Opened 8 days ago (past the grace window) but has an explicit
  // runEndDate today — the real end date wins, not the opening-only rule.
  assert.equal(
    isCurrentOrUpcoming({ ...baseCandidate, openingDatetime: "2026-08-05T19:00:00-04:00", runStartDate: "2026-08-05", runEndDate: "2026-08-13" }, now),
    true,
  );
});

test("enforceDateCompleteness keeps an approved candidate with a confirmed openingDatetime, even with no run dates at all", () => {
  const filtered = enforceDateCompleteness([
    { ...baseCandidate, openingDatetime: "2026-07-12T19:00:00.000Z", runStartDate: null, runEndDate: null },
  ]);
  assert.equal(filtered[0].status, "approved");
});

test("enforceDateCompleteness keeps an approved candidate with a complete runStartDate+runEndDate pair, even with no opening", () => {
  const filtered = enforceDateCompleteness([
    { ...baseCandidate, openingDatetime: null, runStartDate: "2026-07-01", runEndDate: "2026-07-31" },
  ]);
  assert.equal(filtered[0].status, "approved");
});

// Real production case, found 2026-07-22: "Salón de Julio 2026" was
// approved with reasoning admitting "sin fecha específica confirmada de
// apertura" and no run dates either — nothing to place it on a calendar.
test("enforceDateCompleteness rejects an approved candidate with no openingDatetime and an incomplete or missing run-date pair", () => {
  const noDatesAtAll = enforceDateCompleteness([{ ...baseCandidate, openingDatetime: null, runStartDate: null, runEndDate: null }]);
  assert.equal(noDatesAtAll[0].status, "rejected");

  const onlyStart = enforceDateCompleteness([{ ...baseCandidate, openingDatetime: null, runStartDate: "2026-07-01", runEndDate: null }]);
  assert.equal(onlyStart[0].status, "rejected");

  const onlyEnd = enforceDateCompleteness([{ ...baseCandidate, openingDatetime: null, runStartDate: null, runEndDate: "2026-07-31" }]);
  assert.equal(onlyEnd[0].status, "rejected");
});

test("enforceDateCompleteness leaves already-rejected candidates untouched", () => {
  const filtered = enforceDateCompleteness([
    { ...baseCandidate, status: "rejected", openingDatetime: null, runStartDate: null, runEndDate: null },
  ]);
  assert.equal(filtered[0].status, "rejected");
});

// --- fillRunStartFromPublishedDate: real gap found 2026-08-13 (noticias.udec.cl) ---

const itemWithPublishedDate: BrightSourceItem = {
  title: "Muestra brillante",
  sourceUrl: "https://fuente.cl/expo-1",
  imageUrl: null,
  description: null,
  locationHint: null,
  rawDateText: "",
  structuredStartDate: null,
  structuredEndDate: null,
  location: null,
  placeName: null,
  publishedDate: "2026-07-27",
};

test("fillRunStartFromPublishedDate backfills a missing runStartDate from the source's own publish date, when a real runEndDate exists", () => {
  const candidate = { ...baseCandidate, runStartDate: null, runEndDate: "2026-09-23", openingDatetime: null };
  const [result] = fillRunStartFromPublishedDate([candidate], [itemWithPublishedDate]);
  assert.equal(result.runStartDate, "2026-07-27");
  assert.match(result.curationReasoning, /fecha de publicación de la fuente/);
});

test("fillRunStartFromPublishedDate never overrides a runStartDate Haiku already found in the text", () => {
  const candidate = { ...baseCandidate, runStartDate: "2026-08-01", runEndDate: "2026-09-23", openingDatetime: null };
  const [result] = fillRunStartFromPublishedDate([candidate], [itemWithPublishedDate]);
  assert.equal(result.runStartDate, "2026-08-01");
});

test("fillRunStartFromPublishedDate does nothing when there's a confirmed openingDatetime instead — that's a different, already-valid shape", () => {
  const candidate = { ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: "2026-08-13T19:00:00-04:00" };
  const [result] = fillRunStartFromPublishedDate([candidate], [itemWithPublishedDate]);
  assert.equal(result.runStartDate, null);
});

test("fillRunStartFromPublishedDate does nothing when there's no runEndDate at all — nothing to anchor a start against", () => {
  const candidate = { ...baseCandidate, runStartDate: null, runEndDate: null, openingDatetime: null };
  const [result] = fillRunStartFromPublishedDate([candidate], [itemWithPublishedDate]);
  assert.equal(result.runStartDate, null);
});

test("fillRunStartFromPublishedDate does nothing when the item has no publishedDate (every non-udec.cl source today)", () => {
  const candidate = { ...baseCandidate, runStartDate: null, runEndDate: "2026-09-23", openingDatetime: null };
  const [result] = fillRunStartFromPublishedDate([candidate], [{ ...itemWithPublishedDate, publishedDate: null }]);
  assert.equal(result.runStartDate, null);
});

test("fillRunStartFromPublishedDate refuses an inconsistent signal — a publishedDate AFTER the runEndDate is left alone, not used", () => {
  const candidate = { ...baseCandidate, runStartDate: null, runEndDate: "2026-07-01", openingDatetime: null };
  const [result] = fillRunStartFromPublishedDate([candidate], [{ ...itemWithPublishedDate, publishedDate: "2026-07-27" }]);
  assert.equal(result.runStartDate, null);
});

test("fillRunStartFromPublishedDate leaves already-rejected candidates untouched", () => {
  const candidate = { ...baseCandidate, status: "rejected" as const, runStartDate: null, runEndDate: "2026-09-23" };
  const [result] = fillRunStartFromPublishedDate([candidate], [itemWithPublishedDate]);
  assert.equal(result.runStartDate, null);
  assert.equal(result.status, "rejected");
});

test("normalizeTitle strips accents, quotes, and collapses whitespace", () => {
  assert.equal(normalizeTitle('Exposición "Poética de las aguas"'), "exposicion poetica de las aguas");
  assert.equal(normalizeTitle("  Poética   de las AGUAS "), "poetica de las aguas");
});

test("normalizeTitle collapses the title/subtitle separator (real bug: hyphen vs colon for the same event)", () => {
  const withHyphen = normalizeTitle("Una metáfora verde - arte, activismo y solidaridad");
  const withColon = normalizeTitle("Una metáfora verde: arte, activismo y solidaridad");
  assert.equal(withHyphen, withColon);
  assert.equal(withHyphen, "una metafora verde arte, activismo y solidaridad");
});

function stubTavilyFetch(responsesByQuery: Record<string, unknown>): FetchLike {
  return async (_url, init) => {
    const body = JSON.parse(init?.body ?? "{}") as { query: string };
    const payload = responsesByQuery[body.query] ?? { results: [] };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
      json: async () => payload,
    };
  };
}

test("searchUnit filters by score and dedups by URL across the 3 queries", async () => {
  const now = new Date(2026, 6, 12);
  const result = { url: "https://a.cl/1", title: "A", content: "c", score: 0.9, images: [] };
  const fetchStub = stubTavilyFetch({
    "inauguracion arte U, Chile julio 2026": { results: [result, { ...result, url: "https://low.cl", score: 0.05 }], usage: { credits: 2 } },
    "exposicion arte U, Chile julio 2026": { results: [result], usage: { credits: 2 } }, // same URL again
    "intervencion artistica U, Chile julio 2026": { results: [{ ...result, url: "https://b.cl/2" }], usage: { credits: 2 } },
  });

  const { results, credits } = await searchUnit("key", "U", now, [], fetchStub);

  assert.equal(credits, 6);
  assert.deepEqual(
    results.map((r) => r.url),
    ["https://a.cl/1", "https://b.cl/2"],
  );
});

test("curate parses the fenced JSON block and applies the location backstop", async () => {
  const candidates = [
    { ...baseCandidate, location: "Valparaíso, Chile", locationQuote: "Valparaíso, Chile" },
    { ...baseCandidate, title: "Foránea", location: "Madrid, España", locationQuote: "Madrid, España" },
  ];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 100, output_tokens: 50 },
      }),
    },
  };

  const { candidates: parsed, usage } = await curate(
    client,
    "system",
    "Evento en Valparaíso, Chile, del 5 de julio al 31 de julio. Otro evento en Madrid, España, del 5 de julio al 31 de julio.",
  );

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].status, "approved");
  assert.equal(parsed[1].status, "rejected");
  assert.equal(usage.inputTokens, 100);
  assert.equal(usage.outputTokens, 50);
});

// Real production bug (2026-07-23): enforceLocationMatchesQuote's own
// rule (comuna in `location` must be a substring of `locationQuote`)
// exists to catch Haiku defaulting to the COMUNA BEING SEARCHED — a
// per-comuna Tavily concept that doesn't apply to bright sources, which
// have no "searched comuna" at all. Applying it anyway rejected nearly
// every real arteinformado.com candidate in production (Haiku correctly
// inferring a well-known venue's comuna from general knowledge, without
// the page ever spelling the comuna out in citable text).
test("curate skips enforceLocationMatchesQuote when isBrightSource is set — a comuna inferred from a well-known venue, not literally cited, still approves", async () => {
  const candidates = [
    { ...baseCandidate, location: "Santiago", locationQuote: "MAC - Espacio Quinta Normal", placeName: "MAC - Espacio Quinta Normal" },
  ];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };

  const { candidates: parsed } = await curate(
    client,
    "system",
    "Exposición en MAC - Espacio Quinta Normal desde el 5 de julio hasta el 31 de julio.",
    { isBrightSource: true },
  );

  assert.equal(parsed[0].status, "approved");
});

// Real production bug (2026-07-23): parquecultural.cl's dates come from
// structured JSON fields (meta.fecha_de_inicio/fecha_de_termino),
// already-correct before Haiku ever sees them — not guessed from prose.
// Requiring a literal runStartDateQuote/runEndDateQuote citation anyway
// rejected nearly every real candidate from that source in production.
test("curate skips runStartDateQuote/runEndDateQuote grounding when isBrightSource is set", async () => {
  const candidates = [
    {
      ...baseCandidate,
      location: "Santiago",
      locationQuote: "Santiago",
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      runStartDateQuote: null,
      runEndDateQuote: null,
    },
  ];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };

  const { candidates: parsed } = await curate(client, "system", "Exposición en Santiago.", { isBrightSource: true });

  assert.equal(parsed[0].status, "approved");
  assert.equal(parsed[0].runStartDate, "2026-07-05", "not nulled despite no citable quote");
  assert.equal(parsed[0].runEndDate, "2026-07-31", "not nulled despite no citable quote");
});

test("curate converts Haiku's plain Chile-local openingDatetime to a real UTC instant (real bug, found 2026-07-20: was written through unconverted)", async () => {
  const candidates = [{ ...baseCandidate, openingDatetime: "2026-07-26T12:30", dateQuote: "26 de julio a las 12:30" }];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };

  const { candidates: parsed } = await curate(client, "system", TEST_BLOCK);

  // 12:30 Chile (winter, UTC-4) = 16:30 UTC.
  assert.equal(parsed[0].openingDatetime, "2026-07-26T16:30:00.000Z");
});

test("curate preserves openingTimeConfirmed: false from Haiku's own output (date confirmed, no hour) — real bug, found 2026-07-21: 7 production events with an inauguración confirmed in Haiku's own curationReasoning still lost the date entirely because only the hour was missing", async () => {
  const candidates = [
    { ...baseCandidate, openingDatetime: "2026-07-15T00:00", openingTimeConfirmed: false, dateQuote: "el 15 de julio" },
  ];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };

  const { candidates: parsed } = await curate(
    client,
    "system",
    "Inauguración confirmada el 15 de julio, sin hora precisada. Providencia, Santiago, Chile.",
  );

  assert.ok(parsed[0].openingDatetime, "date is kept, not discarded, just because the hour is unconfirmed");
  assert.equal(parsed[0].openingTimeConfirmed, false);
});

test("curate defaults openingTimeConfirmed to true when Haiku's output omits it or sends a non-boolean — malformed output degrades safely rather than throwing", async () => {
  const { openingTimeConfirmed: _omit, ...withoutField } = baseCandidate;
  const candidates = [{ ...withoutField, openingDatetime: "2026-07-15T19:00", dateQuote: "el 15 de julio a las 19:00" }];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };

  const { candidates: parsed } = await curate(
    client,
    "system",
    "Inauguración el 15 de julio a las 19:00. Providencia, Santiago, Chile.",
  );

  assert.equal(parsed[0].openingTimeConfirmed, true);
});

test("curate nulls out a malformed openingDatetime rather than storing a wrong instant", async () => {
  const candidates = [{ ...baseCandidate, openingDatetime: "26 de julio, 12:30" }];
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify(candidates) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
    },
  };

  const { candidates: parsed } = await curate(client, "system", TEST_BLOCK);

  assert.equal(parsed[0].openingDatetime, null);
});

// Real production crash (2026-07-23): a truncated/malformed Haiku
// response used to throw uncaught out of curate() — fine for a single
// comuna (the per-unit loop already isolates that), but fatal for the
// bright-sources pass, which has no such wrapper and combines every due
// source into one call. Degrades to zero candidates instead, but still
// returns the real usage — the API call happened and cost real money
// regardless of whether the output was usable.
test("curate degrades to zero candidates (not a throw) when no JSON block is present, but still returns real usage", async () => {
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "no json here" }],
        usage: { input_tokens: 123, output_tokens: 45 },
      }),
    },
  };

  const { candidates, usage } = await curate(client, "s", "b");
  assert.deepEqual(candidates, []);
  assert.equal(usage.inputTokens, 123);
  assert.equal(usage.outputTokens, 45);
});

test("curate uses Haiku's own eventType when it returns a valid one — added 2026-08-29 (visita_guiada vs. inauguracion vs. exposicion, see packages/curation-policy/src/policy.ts's EVENT_TYPE_POLICY)", async () => {
  const candidate = { ...baseCandidate, eventType: "visita_guiada", openingDatetime: "2026-08-29T12:00" };
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify([candidate]) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    },
  };
  const { candidates } = await curate(client, "s", "b");
  assert.equal(candidates[0].eventType, "visita_guiada");
});

test("curate falls back to inferring eventType from openingDatetime when Haiku's row omits it or sends an invalid value — preserves the pre-eventType behavior instead of throwing on a malformed/missing field", async () => {
  const withOpening = { ...baseCandidate, openingDatetime: "2026-08-29T12:00" };
  delete (withOpening as { eventType?: unknown }).eventType;
  const withoutOpening = { ...baseCandidate, eventType: "not_a_real_type" };
  const client: MessagesClient = {
    messages: {
      create: async () => ({
        content: [{ type: "text", text: "```json\n" + JSON.stringify([withOpening, withoutOpening]) + "\n```" }],
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    },
  };
  const { candidates } = await curate(client, "s", "b");
  assert.equal(candidates[0].eventType, "inauguracion");
  assert.equal(candidates[1].eventType, "exposicion");
});

// --- curateBrightSourceItems: deterministic fields, curatorial-only Haiku ---
// (2026-07-24, see docs/region-discovery.md) — a source with a real
// extractor already gives an exact title/sourceUrl/imageUrl (and often
// dates) per event; Haiku only judges scope/curation, never re-extracts
// what the code already has. No grounding-quote fields exist on this path
// at all — there's nothing for Haiku to fabricate location/date/sourceUrl
// FROM, since none of those ever come from Haiku here.

const baseBrightItem: BrightSourceItem = {
  title: "Muestra brillante",
  sourceUrl: "https://fuente.cl/expo-1",
  imageUrl: "https://fuente.cl/img.jpg",
  description: "Una muestra real de arte visual.",
  locationHint: null,
  rawDateText: "Del 5 al 31 de julio",
  structuredStartDate: null,
  structuredEndDate: null,
  location: null,
  placeName: null,
};

function stubBrightClient(rows: unknown[], captureSystemPrompt?: { value: string }): MessagesClient {
  return {
    messages: {
      create: async (params: { system: Array<{ text: string }> }) => {
        if (captureSystemPrompt) captureSystemPrompt.value = params.system[0].text;
        return {
          content: [{ type: "text", text: "```json\n" + JSON.stringify(rows) + "\n```" }],
          usage: { input_tokens: 10, output_tokens: 5 },
        };
      },
    },
  };
}

test("buildBrightSourceBlock numbers each item and never includes sourceUrl/imageUrl — nothing for Haiku to transcribe", () => {
  const block = buildBrightSourceBlock([baseBrightItem, { ...baseBrightItem, title: "Otra muestra" }]);
  assert.match(block, /^\[0\] "Muestra brillante"/);
  assert.match(block, /\[1\] "Otra muestra"/);
  assert.doesNotMatch(block, /fuente\.cl/, "sourceUrl/imageUrl must never appear in Haiku's input");
});

test("buildBrightSourceBlock tells Haiku dates are already confirmed when structuredStartDate/EndDate are present, instead of showing rawDateText", () => {
  const block = buildBrightSourceBlock([{ ...baseBrightItem, structuredStartDate: "2026-07-05", structuredEndDate: "2026-07-31" }]);
  assert.match(block, /Fechas de exhibición ya confirmadas: 2026-07-05 a 2026-07-31/);
  assert.doesNotMatch(block, /Del 5 al 31 de julio/);
});

// Real false negative found in the 2026-08-25 audit: "Criaturas de Tierra"
// (Museo de Artes Decorativas) had a real, unambiguous closing date in its
// raw Instagram caption ("abierta hasta el 30 de abril del 2027"), and
// Haiku's own curationReasoning said so explicitly — but it still left
// runEndDate null, and enforceDateCompleteness rejected the whole
// candidate for it. The likely cause: Haiku's confident phrasing ("no
// requiere parsing adicional") echoed the instruction meant for a
// DIFFERENT case — items whose dateLine already says "Fechas de
// exhibición ya confirmadas" — and it applied that case's "leave the
// fields null" rule to a raw-text item by mistake. This test locks in the
// prompt clarification meant to prevent that specific confusion.
test("buildBrightSourceSystemPrompt warns Haiku not to treat its own confidence in a date as the 'already confirmed, leave null' skip case", () => {
  const prompt = buildBrightSourceSystemPrompt("agosto 2026", { needsLocation: false });
  assert.match(prompt, /tu propia confianza en la fecha es precisamente la señal de que debes escribirla en el campo/);
});

// Real engagement signal, 2026-08-25: a tagged venue resshared and got a
// real reply, and the post's ARTIST (never tagged) still liked and
// thanked it publicly on their own. curateBrightSourceItems now also
// extracts the artist's own Instagram handle when the source caption
// @-mentions them, so social-publish/run.ts can tag them too.
test("buildBrightSourceBlock tells Haiku an inauguración is already confirmed when structuredOpeningDatetime is set, and says nothing otherwise", () => {
  const withOpening = buildBrightSourceBlock([{ ...baseBrightItem, structuredOpeningDatetime: "2026-10-08T19:30" }]);
  assert.match(withOpening, /Inauguración ya confirmada por la fuente: 2026-10-08 19:30/);
  assert.equal(buildBrightSourceBlock([baseBrightItem]).includes("Inauguración ya confirmada"), false);
});

test("curateBrightSourceItems: the source's structuredOpeningDatetime wins over Haiku's, is time-confirmed, and the item's own address reaches the candidate (safa.cl)", async () => {
  const item: BrightSourceItem = {
    ...baseBrightItem,
    structuredStartDate: "2026-10-08",
    structuredEndDate: "2026-10-11",
    structuredOpeningDatetime: "2026-10-08T19:30",
    location: "Providencia",
    placeName: "Taller Infante",
    address: "José Manuel Infante 1428, Providencia",
  };
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      eventType: "inauguracion",
      artist: null,
      artistInstagramHandle: null,
      runStartDate: null,
      runEndDate: null,
      openingDatetime: "2026-10-09T12:00", // Haiku disagrees; the source's own value must win
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);
  const { candidates } = await curateBrightSourceItems(client, [item], "octubre 2026", {});
  assert.equal(candidates[0].openingDatetime, "2026-10-08T22:30:00.000Z"); // 19:30 Chile (UTC-3 in October)
  assert.equal(candidates[0].openingTimeConfirmed, true);
  assert.equal(candidates[0].address, "José Manuel Infante 1428, Providencia");
  assert.equal(candidates[0].location, "Providencia");
  assert.equal(candidates[0].placeName, "Taller Infante");
});

test("curateBrightSourceItems normalizes artistInstagramHandle — strips a leading @, trims, both fixedLocation and non-fixedLocation branches", async () => {
  const items: BrightSourceItem[] = [baseBrightItem, { ...baseBrightItem, title: "Otra" }];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: "Fulano de Tal",
      artistInstagramHandle: "@fulano.detal",
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
    {
      index: 1,
      status: "approved",
      artist: "Zutano",
      artistInstagramHandle: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates: fixedCandidates } = await curateBrightSourceItems(client, items, "julio 2026", {
    fixedLocation: { location: "Santiago", placeName: "Fuente" },
  });
  assert.equal(fixedCandidates[0].artistInstagramHandle, "fulano.detal");
  assert.equal(fixedCandidates[1].artistInstagramHandle, null);

  const { candidates: aggregatorCandidates } = await curateBrightSourceItems(client, items, "julio 2026", {});
  assert.equal(aggregatorCandidates[0].artistInstagramHandle, "fulano.detal");
});

test("curateBrightSourceItems discards a malformed artistInstagramHandle (whitespace, not a plausible IG handle shape) rather than trusting it into a public @-mention", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: "Fulano",
      artistInstagramHandle: "not a real handle with spaces",
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });
  assert.equal(candidates[0].artistInstagramHandle, null);
});

// Real gap found 2026-09-02 (casaculturalyanulaque, Arica): one Instagram
// post announced two distinct solo exhibitions opening the same day at the
// same venue ("Y sin embargo... vuelan" + "Sellos de ocio", different
// artists). Haiku's own curationReasoning had already identified both, but
// the old schema had exactly one EventCandidate slot per post — only the
// first survived into the events table. additionalEvents fixes that.
test("curateBrightSourceItems turns a row's additionalEvents into extra candidates sharing the post's own sourceUrl/imageUrl, each with its own title/artist", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      title: "Y sin embargo... vuelan",
      artist: "Rosa Figueroa Fuentes",
      artistInstagramHandle: null,
      runStartDate: null,
      runEndDate: "2026-10-16",
      openingDatetime: "2026-09-02T18:00",
      openingTimeConfirmed: true,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
      additionalEvents: [
        {
          status: "approved",
          title: "Sellos de ocio",
          artist: "Bruna Truffa",
          artistInstagramHandle: "brunatruffa",
          runStartDate: null,
          runEndDate: "2026-10-16",
          openingDatetime: "2026-09-02T18:00",
          openingTimeConfirmed: true,
          location: null,
          placeName: null,
          mediumType: "tradicional",
          sensitivityTags: [],
          curationReasoning: "segundo evento del mismo post",
        },
      ],
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "septiembre 2026", {
    fixedLocation: { location: "Arica", placeName: "Casa Cultural Yanulaque" },
  });

  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].title, "Y sin embargo... vuelan");
  assert.equal(candidates[0].artist, "Rosa Figueroa Fuentes");
  assert.equal(candidates[1].title, "Sellos de ocio");
  assert.equal(candidates[1].artist, "Bruna Truffa");
  assert.equal(candidates[1].artistInstagramHandle, "brunatruffa");
  // Both share the SAME post's deterministic fields — there's only one
  // real source item, so both candidates must point at it.
  assert.equal(candidates[0].sourceUrl, baseBrightItem.sourceUrl);
  assert.equal(candidates[1].sourceUrl, baseBrightItem.sourceUrl);
  assert.equal(candidates[0].imageUrl, baseBrightItem.imageUrl);
  assert.equal(candidates[1].imageUrl, baseBrightItem.imageUrl);
  assert.equal(candidates[0].location, "Arica");
  assert.equal(candidates[1].location, "Arica");
});

test("curateBrightSourceItems defaults additionalEvents to empty when a row omits it — existing single-event rows keep working unchanged", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      title: "Muestra normal",
      artist: null,
      artistInstagramHandle: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
      // no additionalEvents field at all
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", {
    fixedLocation: { location: "Santiago", placeName: "Fuente" },
  });
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, "Muestra normal");
});

test("curateBrightSourceItems merges Haiku's curatorial verdict by index onto the item's own deterministic sourceUrl/imageUrl — never onto whatever Haiku echoed for those", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, "Muestra brillante", "falls back to item.title when Haiku's row omits its own title");
  assert.equal(candidates[0].sourceUrl, "https://fuente.cl/expo-1");
  assert.equal(candidates[0].imageUrl, "https://fuente.cl/img.jpg");
  assert.equal(candidates[0].status, "approved");
  assert.equal(candidates[0].dateQuote, null, "no grounding fields on this path");
  assert.equal(candidates[0].locationQuote, null);
});

test("curateBrightSourceItems prefers Haiku's own title over item.title's mechanical guess, when Haiku returns one — added 2026-08-29 after a real audit found ~40% of item.title (first quoted span or first caption line, hard-truncated at 120 chars) broken on a live run, even though Haiku already reads the full caption", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      title: "Vilches Fundamental",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].title, "Vilches Fundamental");
});

test("curateBrightSourceItems uses Haiku's eventType (visita_guiada) instead of defaulting to inauguracion — real bug found 2026-08-29: a guided-tour post's own date, written into openingDatetime, was indistinguishable from the exhibition's actual opening", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      eventType: "visita_guiada",
      artist: null,
      runStartDate: null,
      runEndDate: null,
      openingDatetime: "2026-08-29T12:00",
      openingTimeConfirmed: true,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "agosto 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.equal(candidates[0].eventType, "visita_guiada");
});

test("curateBrightSourceItems falls back to inferring eventType from openingDatetime when Haiku's row omits it — preserves the pre-eventType behavior", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.equal(candidates[0].eventType, "exposicion");
});

test("curateBrightSourceItems always prefers the item's own structuredStartDate/EndDate over whatever Haiku returned for those fields", async () => {
  const items: BrightSourceItem[] = [{ ...baseBrightItem, structuredStartDate: "2026-07-01", structuredEndDate: "2026-08-30" }];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      // Haiku (wrongly) tries to report different dates — must be ignored.
      runStartDate: "2026-01-01",
      runEndDate: "2026-01-02",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.equal(candidates[0].runStartDate, "2026-07-01");
  assert.equal(candidates[0].runEndDate, "2026-08-30");
});

test("curateBrightSourceItems attaches fixedLocation when Haiku's own extraction agrees (or reports nothing) — no false conflict", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", {
    fixedLocation: { location: "Valparaíso", placeName: "Parque Cultural de Valparaíso" },
  });

  assert.equal(candidates[0].location, "Valparaíso");
  assert.equal(candidates[0].placeName, "Parque Cultural de Valparaíso");
});

// Real regression found 2026-08-17 (Galería Patricia Ready, a TRUE
// single-physical-venue bright source with fixedLocation "Vitacura"): an
// earlier version of this fix let Haiku's own ungrounded guess ("Santiago"
// — Haiku has no real evidence for this source, needsLocation is false,
// it was never even supposed to report a location at all) override a
// batch-level fixedLocation whenever it "conflicted" — corrupted 2 real
// production events. fixedLocation must stay unconditional: unlike an
// Instagram account (see the defaultLocation test below), a source
// configured with fixedLocation only ever shows its own single venue —
// there's no such thing as "touring" for it to catch.
test("curateBrightSourceItems keeps fixedLocation unconditional even when Haiku's row somehow reports a different Chilean place", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-09-04",
      runEndDate: "2026-09-04",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: "Santiago",
      placeName: "Galería inventada",
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "septiembre 2026", {
    fixedLocation: { location: "Vitacura", placeName: "Galería Patricia Ready" },
  });

  assert.equal(candidates[0].location, "Vitacura");
  assert.equal(candidates[0].placeName, "Galería Patricia Ready");
  assert.doesNotMatch(candidates[0].curationReasoning, /difiere de la ubicación por defecto/);
});

// Real bug found 2026-08-16 (Factoría Santa Rosa's Instagram account,
// posting about a touring/co-hosted show actually happening in Cerro
// Alegre, Valparaíso): an account's own post text is real evidence it can
// genuinely contradict, unlike a batch-fixed source's ungrounded guess
// above — this override stays specific to item.defaultLocation.
test("curateBrightSourceItems lets Haiku's extraction override a per-item defaultLocation (Instagram account default) when it clearly names a different real Chilean place", async () => {
  const items: BrightSourceItem[] = [{ ...baseBrightItem, defaultLocation: { location: "Santiago", placeName: "Factoría Santa Rosa" } }];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-09-04",
      runEndDate: "2026-09-04",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: "Cerro Alegre, Valparaíso",
      placeName: "Palacio Baburizza",
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "septiembre 2026", {});

  assert.equal(candidates[0].location, "Cerro Alegre, Valparaíso");
  assert.equal(candidates[0].placeName, "Palacio Baburizza");
});

test("curateBrightSourceItems uses Haiku's location/placeName for an aggregator source (no fixedLocation) and applies the Chile-only backstop", async () => {
  const items: BrightSourceItem[] = [{ ...baseBrightItem, locationHint: "MAC - Espacio Quinta Normal" }];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: "Santiago",
      placeName: "MAC - Espacio Quinta Normal",
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", {});

  assert.equal(candidates[0].location, "Santiago");
  assert.equal(candidates[0].placeName, "MAC - Espacio Quinta Normal");
});

// chilecultura.gob.cl-style sources (2026-07-28): the API itself already
// gives commune/venue_name per item, so item.location/placeName must win
// over whatever Haiku reports for those fields, same precedence tier as
// fixedLocation (which always wins over everything).
test("curateBrightSourceItems prefers the item's own location/placeName over Haiku's row when no fixedLocation is set", async () => {
  const items: BrightSourceItem[] = [{ ...baseBrightItem, location: "Valparaíso", placeName: "Parque Cultural de Valparaíso" }];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: "Un lugar inventado por Haiku",
      placeName: "Otro nombre inventado",
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", {});

  assert.equal(candidates[0].location, "Valparaíso");
  assert.equal(candidates[0].placeName, "Parque Cultural de Valparaíso");
});

test("curateBrightSourceItems doesn't ask Haiku for location when every item already carries its own item.location (needsLocation suppressed)", async () => {
  const items: BrightSourceItem[] = [{ ...baseBrightItem, location: "Valparaíso", placeName: "Parque Cultural de Valparaíso" }];
  const captured = { value: "" };
  const client = stubBrightClient(
    [
      {
        index: 0,
        status: "approved",
        artist: null,
        runStartDate: "2026-07-05",
        runEndDate: "2026-07-31",
        openingDatetime: null,
        openingTimeConfirmed: false,
        location: null,
        placeName: null,
        mediumType: "tradicional",
        sensitivityTags: [],
        curationReasoning: "ok",
      },
    ],
    captured,
  );

  await curateBrightSourceItems(client, items, "julio 2026", {});

  assert.match(captured.value, /No reportes `location`\/`placeName`/);
});

// Locks in the 2026-08-17 regression fix directly at the prompt level —
// a batch-level fixedLocation source must never even be ASKED for a
// location, regardless of item.location (which is always null for these
// sources anyway, headless-discovery/run.ts's own convention).
test("curateBrightSourceItems never asks Haiku for location when opts.fixedLocation is set, even though item.location is null", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const captured = { value: "" };
  const client = stubBrightClient(
    [{ index: 0, status: "approved", artist: null, runStartDate: "2026-07-05", runEndDate: "2026-07-31", openingDatetime: null, openingTimeConfirmed: false, location: null, placeName: null, mediumType: "tradicional", sensitivityTags: [], curationReasoning: "ok" }],
    captured,
  );

  await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Vitacura", placeName: "Galería Patricia Ready" } });

  assert.match(captured.value, /No reportes `location`\/`placeName`/);
});

test("curateBrightSourceItems still asks Haiku for location when at least one item in the batch has a null item.location", async () => {
  const items: BrightSourceItem[] = [
    { ...baseBrightItem, location: "Valparaíso", placeName: "Parque Cultural de Valparaíso" },
    { ...baseBrightItem, title: "Otra muestra", location: null, placeName: null },
  ];
  const captured = { value: "" };
  const rows = items.map((_, index) => ({
    index,
    status: "approved" as const,
    artist: null,
    runStartDate: "2026-07-05",
    runEndDate: "2026-07-31",
    openingDatetime: null,
    openingTimeConfirmed: false,
    location: "Santiago",
    placeName: null,
    mediumType: "tradicional" as const,
    sensitivityTags: [],
    curationReasoning: "ok",
  }));
  const client = stubBrightClient(rows, captured);

  await curateBrightSourceItems(client, items, "julio 2026", {});

  assert.match(captured.value, /infiérela del lugar\/institución/);
});

test("curateBrightSourceItems rejects an aggregator candidate outside Chile even though it's an approved bright-source item (Chile-only backstop still applies)", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: "Buenos Aires, Argentina",
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", {});

  assert.equal(candidates[0].status, "rejected");
});

test("curateBrightSourceItems fails closed (zero candidates) when Haiku returns the wrong number of rows, rather than guessing a partial merge", async () => {
  const items: BrightSourceItem[] = [baseBrightItem, { ...baseBrightItem, title: "Otra" }];
  const client = stubBrightClient([{ index: 0, status: "approved", artist: null, runStartDate: null, runEndDate: null, openingDatetime: null, openingTimeConfirmed: false, location: null, placeName: null, mediumType: "tradicional", sensitivityTags: [], curationReasoning: "ok" }]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.deepEqual(candidates, []);
});

test("curateBrightSourceItems fails closed when Haiku returns a duplicate or out-of-range index", async () => {
  const items: BrightSourceItem[] = [baseBrightItem];
  const client = stubBrightClient([
    { index: 5, status: "approved", artist: null, runStartDate: null, runEndDate: null, openingDatetime: null, openingTimeConfirmed: false, location: null, placeName: null, mediumType: "tradicional", sensitivityTags: [], curationReasoning: "ok" },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.deepEqual(candidates, []);
});

test("curateBrightSourceItems rejects a candidate whose own text contains convocatoria language, same backstop as the comuna path", async () => {
  const items: BrightSourceItem[] = [
    { ...baseBrightItem, description: "Postular es fácil: envía tu portafolio y completa el formulario antes del 30 de julio." },
  ];
  const client = stubBrightClient([
    {
      index: 0,
      status: "approved",
      artist: null,
      runStartDate: "2026-07-05",
      runEndDate: "2026-07-31",
      openingDatetime: null,
      openingTimeConfirmed: false,
      location: null,
      placeName: null,
      mediumType: "tradicional",
      sensitivityTags: [],
      curationReasoning: "ok",
    },
  ]);

  const { candidates } = await curateBrightSourceItems(client, items, "julio 2026", { fixedLocation: { location: "Santiago", placeName: "Fuente" } });

  assert.equal(candidates[0].status, "rejected");
  assert.match(candidates[0].curationReasoning, /convocatoria/);
});

test("curateBrightSourceItems returns zero candidates and zero usage without calling Haiku when there are no items", async () => {
  let called = false;
  const client: MessagesClient = {
    messages: {
      create: async () => {
        called = true;
        return { content: [], usage: { input_tokens: 0, output_tokens: 0 } };
      },
    },
  };

  const { candidates, usage } = await curateBrightSourceItems(client, [], "julio 2026", {});

  assert.deepEqual(candidates, []);
  assert.equal(usage.inputTokens, 0);
  assert.equal(called, false);
});

// Real incident 2026-08-25: a single unchunked Haiku call over a 107-item
// batch got truncated mid-JSON and lost the entire batch's candidates
// while still spending real API cost. curateBrightSourceItems now splits
// into fixed-size chunks (CURATE_CHUNK_SIZE, 20 at the time, 10 since
// 2026-09-13) so one call's failure only costs that chunk's candidates,
// not the whole run's. Chunks run in concurrent waves (CURATE_CONCURRENCY)
// since 2026-09-13 — the stub below records how many calls overlap.
test("curateBrightSourceItems splits a batch larger than the chunk size into multiple Haiku calls and merges every chunk's candidates", async () => {
  const items: BrightSourceItem[] = Array.from({ length: 25 }, (_, i) => ({ ...baseBrightItem, title: `Muestra ${i}` }));
  let callCount = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const chunkSizes: number[] = [];
  const client: MessagesClient = {
    messages: {
      create: async (params: { messages: Array<{ content: string }> }) => {
        callCount += 1;
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        // Yield so the other calls in the same wave get to start before
        // this one resolves — otherwise every call would "finish"
        // synchronously and overlap could never be observed.
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        const localCount = (params.messages[0].content.match(/^\[\d+\]/gm) ?? []).length;
        chunkSizes.push(localCount);
        const rows = Array.from({ length: localCount }, (_, i) => ({
          index: i,
          status: "approved",
          artist: null,
          runStartDate: "2026-07-05",
          runEndDate: "2026-07-31",
          openingDatetime: null,
          openingTimeConfirmed: false,
          location: null,
          placeName: null,
          mediumType: "tradicional",
          sensitivityTags: [],
          curationReasoning: "ok",
        }));
        return {
          content: [{ type: "text", text: "```json\n" + JSON.stringify(rows) + "\n```" }],
          usage: { input_tokens: 10, output_tokens: 5 },
        };
      },
    },
  };

  const { candidates, usage } = await curateBrightSourceItems(client, items, "julio 2026", {
    fixedLocation: { location: "Santiago", placeName: "Fuente" },
  });

  assert.equal(callCount, 3, "25 items over a chunk size of 10 must be split into 3 calls");
  assert.deepEqual(chunkSizes.sort((a, b) => b - a), [10, 10, 5]);
  assert.equal(maxInFlight, 3, "the 3 chunks fit in one concurrent wave, so all 3 calls must overlap");
  assert.equal(candidates.length, 25);
  assert.equal(usage.inputTokens, 30, "usage must be summed across all chunk calls (10 + 10 + 10)");
});

// The safety-net pass (lib/safety-net.ts) asks for chunks of 5 — a
// runaway chunk of the second model on 2026-09-17 left 9 approvals
// unreviewed; the option bounds that to 5.
test("curateBrightSourceItems honours opts.chunkSize", async () => {
  const items: BrightSourceItem[] = Array.from({ length: 12 }, (_, i) => ({ ...baseBrightItem, title: `Muestra ${i}` }));
  const chunkSizes: number[] = [];
  const client: MessagesClient = {
    messages: {
      create: async (params: { messages: Array<{ content: string }> }) => {
        const localCount = (params.messages[0].content.match(/^\[\d+\]/gm) ?? []).length;
        chunkSizes.push(localCount);
        const rows = Array.from({ length: localCount }, (_, i) => ({
          index: i,
          status: "rejected",
          artist: null,
          runStartDate: null,
          runEndDate: null,
          openingDatetime: null,
          openingTimeConfirmed: false,
          location: null,
          placeName: null,
          mediumType: "tradicional",
          sensitivityTags: [],
          curationReasoning: "no",
        }));
        return {
          content: [{ type: "text", text: "```json\n" + JSON.stringify(rows) + "\n```" }],
          usage: { input_tokens: 1, output_tokens: 1 },
        };
      },
    },
  };
  const { candidates } = await curateBrightSourceItems(client, items, "septiembre 2026", { chunkSize: 5 });
  assert.deepEqual(chunkSizes.sort((a, b) => b - a), [5, 5, 2]);
  assert.equal(candidates.length, 12);
});

test("curateBrightSourceItems keeps a good chunk's real candidates even when another chunk in the same batch fails closed", async () => {
  const items: BrightSourceItem[] = Array.from({ length: 25 }, (_, i) => ({ ...baseBrightItem, title: `Muestra ${i}` }));
  let callCount = 0;
  const client: MessagesClient = {
    messages: {
      create: async (params: { messages: Array<{ content: string }> }) => {
        callCount += 1;
        const localCount = (params.messages[0].content.match(/^\[\d+\]/gm) ?? []).length;
        if (callCount <= 2) {
          // First two chunks (10 items each): healthy, complete responses.
          const rows = Array.from({ length: localCount }, (_, i) => ({
            index: i,
            status: "approved",
            artist: null,
            runStartDate: "2026-07-05",
            runEndDate: "2026-07-31",
            openingDatetime: null,
            openingTimeConfirmed: false,
            location: null,
            placeName: null,
            mediumType: "tradicional",
            sensitivityTags: [],
            curationReasoning: "ok",
          }));
          return {
            content: [{ type: "text", text: "```json\n" + JSON.stringify(rows) + "\n```" }],
            usage: { input_tokens: 10, output_tokens: 5 },
          };
        }
        // Third chunk (5 items): simulates the real 2026-08-25 truncation
        // — a response with fewer rows than expected.
        const rows = [{ index: 0, status: "approved", artist: null, runStartDate: null, runEndDate: null, openingDatetime: null, openingTimeConfirmed: false, location: null, placeName: null, mediumType: "tradicional", sensitivityTags: [], curationReasoning: "ok" }];
        return {
          content: [{ type: "text", text: "```json\n" + JSON.stringify(rows) + "\n```" }],
          usage: { input_tokens: 10, output_tokens: 5 },
        };
      },
    },
  };

  const { candidates, usage } = await curateBrightSourceItems(client, items, "julio 2026", {
    fixedLocation: { location: "Santiago", placeName: "Fuente" },
  });

  assert.equal(candidates.length, 20, "the first two chunks' 20 real candidates must survive the third chunk's failure");
  assert.equal(usage.inputTokens, 30, "usage is still recorded for the failed chunk's API call, not just the successful ones");
});

// Real production loss, 2026-09-13 Instagram run: one chunk came back as
// "expected 20 row(s), got 21" and the parser's strict count check threw
// the whole chunk away — 20 posts never curated, never persisted, never
// retried. An extra row with an OUT-OF-RANGE index is noise the parser can
// drop; a duplicate in-range index or a missing row still fails closed.
function approvedRow(index: number, title: string) {
  return { index, status: "approved", title, curationReasoning: "ok", location: "Santiago", runStartDate: "2026-09-01", runEndDate: "2026-09-30" };
}

test("curateBrightSourceItems drops an extra row with an out-of-range index instead of losing the whole chunk", async () => {
  const items = [baseBrightItem, { ...baseBrightItem, title: "Otra", sourceUrl: "https://fuente.cl/expo-2" }];
  const client = stubBrightClient([approvedRow(0, "Uno"), approvedRow(1, "Dos"), approvedRow(2, "Inventado")]);
  const { candidates } = await curateBrightSourceItems(client, items, "septiembre 2026");
  assert.deepEqual(candidates.map((c) => c.title), ["Uno", "Dos"]);
});

test("curateBrightSourceItems still fails the chunk closed on a duplicate in-range index or a missing row", async () => {
  const items = [baseBrightItem, { ...baseBrightItem, title: "Otra", sourceUrl: "https://fuente.cl/expo-2" }];
  const dup = await curateBrightSourceItems(stubBrightClient([approvedRow(0, "Uno"), approvedRow(1, "Dos"), approvedRow(1, "Dos bis")]), items, "septiembre 2026");
  assert.equal(dup.candidates.length, 0);
  const missing = await curateBrightSourceItems(stubBrightClient([approvedRow(0, "Uno")]), items, "septiembre 2026");
  assert.equal(missing.candidates.length, 0);
});

test("describeUnparseableResponse summarises stop_reason, block types and output tokens — the forensics a failed chunk used to lack", () => {
  const line = describeUnparseableResponse({ content: [{ type: "thinking" }], stop_reason: "max_tokens", usage: { output_tokens: 16000 } });
  assert.equal(line, "stop_reason=max_tokens blocks=[thinking] output_tokens=16000");
  assert.equal(describeUnparseableResponse({ content: [], usage: { output_tokens: 0 } }), "stop_reason=? blocks=[none] output_tokens=0");
});

// --- shareOpeningAcrossSiblings: real gap found 2026-12-20 (culturapuertomontt.cl) ---

const cycleOpening = {
  ...baseCandidate,
  title: "Colores submarinos del Seno de Reloncaví",
  eventType: "inauguracion" as const,
  location: "Puerto Montt",
  placeName: "Casa del Arte Diego Rivera",
  openingDatetime: "2026-12-11T22:00:00.000Z",
  openingTimeConfirmed: true,
  runStartDate: "2026-12-11",
  runEndDate: null,
};
const cycleSibling = {
  ...cycleOpening,
  title: "Sentarse en la Mesa",
  eventType: "exposicion" as const,
  openingDatetime: null,
  openingTimeConfirmed: false,
};

test("shareOpeningAcrossSiblings gives the post's one opening to the shows opening that day at the same venue", () => {
  const result = shareOpeningAcrossSiblings([cycleOpening, cycleSibling], [itemWithPublishedDate, itemWithPublishedDate]);
  assert.equal(result[1].openingDatetime, "2026-12-11T22:00:00.000Z");
  assert.equal(result[1].openingTimeConfirmed, true);
  assert.equal(result[1].eventType, "inauguracion");
  assert.equal(enforceDateCompleteness(result)[1].status, "approved");
});

test("shareOpeningAcrossSiblings compares the day in Chile time, not UTC", () => {
  const late = { ...cycleOpening, openingDatetime: "2026-12-12T00:30:00.000Z" }; // 21:30 on the 11th
  const result = shareOpeningAcrossSiblings([late, cycleSibling], [itemWithPublishedDate, itemWithPublishedDate]);
  assert.equal(result[1].openingDatetime, late.openingDatetime);
});

test("shareOpeningAcrossSiblings never shares across posts, days, venues, or without a start date", () => {
  const otherPost = { ...itemWithPublishedDate };
  const cases = [
    [cycleSibling, otherPost],
    [{ ...cycleSibling, runStartDate: "2026-12-18" }, itemWithPublishedDate],
    [{ ...cycleSibling, runStartDate: null }, itemWithPublishedDate],
    [{ ...cycleSibling, placeName: "Casa Pauly" }, itemWithPublishedDate],
    [{ ...cycleSibling, status: "rejected" as const }, itemWithPublishedDate],
  ] as const;
  for (const [sibling, item] of cases) {
    const result = shareOpeningAcrossSiblings([cycleOpening, sibling], [itemWithPublishedDate, item]);
    assert.equal(result[1].openingDatetime, null);
  }
});

test("shareOpeningAcrossSiblings shares nothing from a guided visit, or when the post has two different openings", () => {
  const visit = { ...cycleOpening, eventType: "visita_guiada" as const };
  assert.equal(shareOpeningAcrossSiblings([visit, cycleSibling], [itemWithPublishedDate, itemWithPublishedDate])[1].openingDatetime, null);

  const second = { ...cycleOpening, openingDatetime: "2026-12-11T15:00:00.000Z" };
  const items = [itemWithPublishedDate, itemWithPublishedDate, itemWithPublishedDate];
  assert.equal(shareOpeningAcrossSiblings([cycleOpening, second, cycleSibling], items)[2].openingDatetime, null);
});
