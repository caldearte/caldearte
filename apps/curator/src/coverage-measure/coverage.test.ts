import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExhibitions, extractExhibitions, type MessagesClient, type PressExhibition } from "./extract.js";
import { dedupeExhibitions, isNewVenue, matchExhibition, zoneOf, type OurEvent } from "./match.js";
import { fetchPressPosts, parseRssPage, stripHtml, type PressPost } from "./press.js";
import { buildHtml, buildRow, buildSubject, buildText, venueLeads, type CoverageReport } from "./report.js";
import { monthWindow } from "./run.js";

const API = { host: "x.cl", via: "api" } as const;
const POST: PressPost = { host: "x.cl", link: "https://x.cl/nota", date: "2026-11-20", title: "Nota", text: "..." };
const EX: PressExhibition = { title: "Flora perpetua", venue: "Galería Patricia Ready", comuna: "Vitacura", artists: ["Ana Soto"], instagram: null, openingDate: "2026-11-18", link: POST.link };
const EVENT: OurEvent = { title: "Flora perpetua", placeName: "Galería Patricia Ready", comuna: "Vitacura", text: "Flora perpetua", date: "2026-11-18", removed: false };

test("monthWindow defaults to the previous month, also across a year change", () => {
  assert.deepEqual(monthWindow(new Date("2027-01-02T13:00:00Z")), { month: "2026-12", start: "2026-12-01", end: "2027-01-01" });
  assert.deepEqual(monthWindow(new Date("2027-01-02T13:00:00Z"), "2026-11"), { month: "2026-11", start: "2026-11-01", end: "2026-12-01" });
  assert.throws(() => monthWindow(new Date(), "2026-13"));
});

test("parseExhibitions drops undated or orphan rows instead of guessing", () => {
  const text = 'Aquí va: [{"article":1,"title":"A","venue":" ","comuna":"Arica","artists":["X Y",3],"openingDate":"2026-11-02"},{"article":1,"title":"B","openingDate":null},{"article":9,"title":"C","openingDate":"2026-11-02"}]';
  assert.deepEqual(parseExhibitions(text, [POST]), [{ title: "A", venue: null, comuna: "Arica", artists: ["X Y"], instagram: null, openingDate: "2026-11-02", link: POST.link }]);
  assert.throws(() => parseExhibitions("no pude", [POST]));
});

test("extractExhibitions reads every article twice: one failed reading loses nothing, two count as failed", async () => {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const client = (answer: (call: number) => string): MessagesClient => {
    let call = 0;
    return { messages: { create: async () => ({ content: [{ type: "text", text: answer(++call) }], usage }) } };
  };
  const ok = '[{"article":1,"title":"A","openingDate":"2026-11-02","instagram":"@sala"}]';
  const once = await extractExhibitions(client((n) => (n === 1 ? "error" : ok)), [POST, POST], async () => {});
  assert.deepEqual([once.failedPosts, once.exhibitions.length, once.exhibitions[0].instagram], [0, 1, "sala"]);
  assert.equal((await extractExhibitions(client(() => "error"), [POST, POST], async () => {})).failedPosts, 2);
});

test("matchExhibition: found by title, by a shorter title at the venue, or by artist", () => {
  assert.equal(matchExhibition(EX, [EVENT], []).status, "found");
  assert.equal(matchExhibition({ ...EX, title: "Flora perpetua: jardines de Ana" }, [EVENT], []).status, "found");
  assert.equal(matchExhibition({ ...EX, title: "Otra cosa" }, [{ ...EVENT, title: "Sin nombre", text: "Muestra de Ana Soto" }], []).status, "found");
});

test("matchExhibition: the same title in another comuna and venue is not ours", () => {
  assert.equal(matchExhibition({ ...EX, venue: "Sala Lautaro", comuna: "Lautaro" }, [EVENT], []).status, "missing");
});

test("matchExhibition: a rejected candidate is reported with its reason, and a same-venue show as doubtful", () => {
  const rejected = matchExhibition(EX, [], [{ title: "Flora perpetua", comuna: "Vitacura", reason: "[FILTRO DE CÓDIGO]", sourceAccount: "sala" }]);
  assert.deepEqual(rejected, { status: "rejected", reason: "[FILTRO DE CÓDIGO]", sourceAccount: "sala" });
  assert.equal(matchExhibition({ ...EX, title: "Marea baja" }, [EVENT], []).status, "maybe");
});

test("matchExhibition: two venues sharing only the city's name are not the same venue", () => {
  const ex = { ...EX, title: "Paisaje de luz", venue: "Museo de Historia Natural de Valparaíso", comuna: "Valparaíso", artists: [] };
  assert.equal(matchExhibition(ex, [{ ...EVENT, title: "Matta", placeName: "Parque Cultural de Valparaíso", comuna: "Valparaíso" }], []).status, "missing");
});

test("matchExhibition: a similar venue in another comuna doesn't count, a different comuna for the identical show does", () => {
  const ex = { ...EX, title: "Colores del Norte", venue: "Biblioteca Regional de Antofagasta", comuna: "Antofagasta", artists: [] };
  const ancud = { ...EVENT, title: "Pinceladas de esperanza: los colores del alma", placeName: "Museo Regional de Ancud", comuna: "Ancud" };
  assert.equal(matchExhibition(ex, [ancud], []).status, "missing");
  assert.equal(matchExhibition({ ...EX, comuna: "Santiago" }, [EVENT], []).status, "found");
});

test("matchExhibition: a show we have under another title is doubtful, even with a duplicate rejection", () => {
  const ex = { ...EX, title: "El Prado en las Calles", venue: "Plaza Victoria", comuna: "Valparaíso", artists: [], openingDate: "2026-12-04" };
  const ours = { ...EVENT, title: "El Museo del Prado en Valparaíso", placeName: "Plaza Victoria", comuna: "Valparaíso", date: "2026-12-19" };
  assert.equal(matchExhibition(ex, [ours], [{ title: ex.title, comuna: null, reason: "[DUPLICADO]", sourceAccount: null }]).status, "maybe");
});

test("matchExhibition: a look-alike title rejected in another comuna is not this show", () => {
  // Real case from the November 2026 trial run.
  const ex = { ...EX, title: "La magia de las flores", venue: "Centro Cultural Leopoldo Silva", comuna: "Quillota" };
  assert.equal(matchExhibition(ex, [], [{ title: "La magia de las flores", comuna: "Rancagua", reason: "teatro", sourceAccount: null }]).status, "missing");
});

test("matchExhibition: a title match beats an artist mention, and a show we took down says so", () => {
  const mention = { ...EVENT, title: "Otra muestra", text: "Con obra de Ana Soto" };
  assert.deepEqual(matchExhibition(EX, [mention, EVENT], []), { status: "found", event: "Flora perpetua" });
  assert.equal(matchExhibition(EX, [{ ...EVENT, removed: true }], []).status, "removed");
});

test("dedupeExhibitions merges two outlets covering one opening and fills in what the first lacked", () => {
  const merged = dedupeExhibitions([{ ...EX, comuna: null }, { ...EX, link: "https://y.cl" }, { ...EX, title: "Marea baja", artists: ["Luis Rey"] }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].comuna, "Vitacura");
  assert.equal(dedupeExhibitions([{ ...EX, title: "Entretalla Huacha Taller", artists: [] }, { ...EX, title: "Entretalla" }]).length, 1);
});

test("fetchPressPosts: a 400 past the last page is normal, a first-page failure is reported", async () => {
  const full = Array(40).fill({ date: "2026-11-02T10:00:00", title: { rendered: "T&amp;A" }, link: "https://x.cl/1", content: { rendered: "<p>Hola <b>galería</b></p>" } });
  const ok = await fetchPressPosts(API, "2026-11-01", "2026-12-01", async (url) => (url.includes("page=1&") ? { ok: true, status: 200, text: async () => JSON.stringify(full) } : { ok: false, status: 400, text: async () => "" }));
  assert.equal(ok.error, null);
  assert.equal(ok.posts.length, 40);
  assert.equal(ok.posts[0].title, "T&A");
  assert.equal(ok.posts[0].text, "Hola galería");
  let calls = 0;
  const flaky = await fetchPressPosts(API, "2026-11-01", "2026-12-01", async () => (++calls === 1 ? { ok: false, status: 520, text: async () => "" } : { ok: true, status: 200, text: async () => JSON.stringify(full.slice(0, 2)) }), 0);
  assert.deepEqual([flaky.posts.length, flaky.error], [2, null]);
  assert.equal((await fetchPressPosts(API, "2026-11-01", "2026-12-01", async () => ({ ok: false, status: 403, text: async () => "" }))).error, "HTTP 403");
});

test("the report states the result against the goal, by zone, and escapes press text", () => {
  const report: CoverageReport = {
    month: "2026-11",
    measured: [
      { exhibition: EX, outcome: { status: "found", event: EX.title }, newVenue: false },
      { exhibition: { ...EX, title: "<b>Mar</b>", comuna: "Lota", link: "javascript:alert(1)" }, outcome: { status: "missing" }, newVenue: true },
    ],
    adminRegionByComuna: new Map([["vitacura", "Región Metropolitana de Santiago"], ["lota", "Región del Biobío"]]),
    articlesRead: 10,
    failedPosts: 0,
    hostErrors: [{ host: "x.cl", error: "HTTP 403" }],
    costUsd: 0.01,
  };
  assert.equal(buildSubject(report), "Cobertura 2026-11: 1 de 2 (50%)");
  assert.match(buildText(report), /no cumplida[\s\S]*Santiago \(RM\): 1 de 1[\s\S]*Resto de Chile: 0 de 1[\s\S]*x\.cl \(HTTP 403\)/);
  const row = buildRow({ ...report, measured: [...report.measured, { exhibition: EX, outcome: { status: "removed", event: "x" }, newVenue: false }] });
  assert.deepEqual([row.found, row.total, row.shows.length], [1, 2, 3]);
  assert.deepEqual(row.zones, [{ zone: "Santiago (RM)", found: 1, total: 1 }, { zone: "Resto de Chile", found: 0, total: 1 }]);
  assert.deepEqual(venueLeads(report).map((l) => [l.venue, l.comuna, l.shows]), [["Galería Patricia Ready", "Lota", ["<b>Mar</b>"]]]);
  const html = buildHtml(report);
  assert.ok(!html.includes("<b>Mar</b>") && !html.includes("javascript:"));
  assert.equal(zoneOf(null, new Map()), "Sin comuna");
});

test("parseRssPage reads the feed's full text and stops once it reaches older articles", () => {
  const item = (date: string) =>
    `<item><title>Muestra</title><link>https://r.cl/1</link><pubDate>${date}</pubDate><description>corto</description><content:encoded><![CDATA[<p>Galería Sur</p>]]></content:encoded></item>`;
  const page = parseRssPage("r.cl", `<rss>${item("Fri, 18 Dec 2026 10:00:00 +0000")}</rss>`, "2026-12-01");
  assert.deepEqual([page.posts[0].date, page.posts[0].text, page.last], ["2026-12-18", "Galería Sur", false]);
  assert.equal(parseRssPage("r.cl", `<rss>${item("Mon, 02 Nov 2026 10:00:00 +0000")}</rss>`, "2026-12-01").last, true);
  assert.throws(() => parseRssPage("r.cl", "<html></html>", "2026-12-01"));
});

test("stripHtml keeps the account behind an Instagram profile link, not post links", () => {
  assert.equal(stripHtml('En <a href="https://www.instagram.com/sala.sur/">la sala</a>'), "En (instagram: @sala.sur) la sala");
  assert.ok(!stripHtml('<a href="https://www.instagram.com/p/abc/">post</a>').includes("@"));
});

test("isNewVenue: a venue we have events from, or whose account we follow, is not a lead", () => {
  assert.equal(isNewVenue(EX, [{ name: "Patricia Ready", comuna: "Vitacura" }], new Set()), false);
  assert.equal(isNewVenue(EX, [{ name: "Patricia Ready", comuna: "Arica" }], new Set()), true);
  assert.equal(isNewVenue({ ...EX, instagram: "Sala" }, [], new Set(["sala"])), false);
  assert.equal(isNewVenue({ ...EX, venue: null }, [], new Set()), false);
  assert.equal(isNewVenue({ ...EX, venue: "GLS, Galería La Sala" }, [], new Set(["galerialasala"])), false);
});

test("dedupeExhibitions leaves out police and military venues, which the policy excludes", () => {
  assert.equal(dedupeExhibitions([{ ...EX, venue: "Centro Cultural de Carabineros de Chile" }]).length, 0);
});
