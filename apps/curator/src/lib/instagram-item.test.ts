import { test } from "node:test";
import assert from "node:assert/strict";
import { toBrightSourceItem, isCaptionWorthCurating, resolveAccountForPost, dedupeItemsBySourceUrl, matchExcludedCategory } from "./instagram-item.js";
import type { ApifyInstagramPost } from "./apify-instagram.js";
import type { InstagramAccountConfig } from "./instagram-accounts.js";

const ACCOUNT: InstagramAccountConfig = {
  username: "casaculturalyanulaque",
  note: "cuenta de prueba",
  addedAt: "2026-08-12",
};

const POST: ApifyInstagramPost = {
  url: "https://www.instagram.com/p/ABC123/",
  caption: 'Inauguración de la exposición "Mareas"\n20 de agosto, 19:00hrs, entrada liberada.',
  timestamp: "2026-08-07T15:00:00.000Z",
  displayUrl: "https://scontent.cdninstagram.com/v/abc.jpg",
  ownerUsername: "casaculturalyanulaque",
  inputUsername: null,
  coauthorUsernames: [],
  ownerFullName: null,
  likesCount: null,
  commentsCount: null,
  mediaType: null,
  hashtags: [],
};

test("toBrightSourceItem derives the title from the caption's first line when there's no quoted title", () => {
  const item = toBrightSourceItem({ ...POST, caption: "Inauguración de la exposición Mareas\n20 de agosto, 19:00hrs." }, ACCOUNT);
  assert.equal(item.title, "Inauguración de la exposición Mareas");
});

test("toBrightSourceItem prefers a quoted title over the full first line — real bug found 2026-08-23 auditing production: the first line is almost always a full invitation sentence, not the exhibition name, and the real name is usually quoted somewhere in it", () => {
  const item = toBrightSourceItem(POST, ACCOUNT);
  assert.equal(item.title, "Mareas");
});

test("toBrightSourceItem converts Unicode 'styled text' in the title to plain ASCII — real bug found 2026-09-01 (mhnchile): a fancy-font-generator title rendered as blank tofu boxes in the automated Instagram flyer, since Satori's loaded fonts have no glyphs for that Unicode block", () => {
  const item = toBrightSourceItem(
    { ...POST, caption: "𝗟𝗮 𝘃𝗶𝗱𝗮 𝗲𝗻 𝘂𝗻𝗮 𝗺𝗶𝗿𝗮𝗱𝗮. 𝗙𝗲𝗿𝗻𝗮𝗻𝗱𝗼 𝗢𝗽𝗮𝘇𝗼\n20 de agosto, 19:00hrs." },
    ACCOUNT,
  );
  assert.equal(item.title, "La vida en una mirada. Fernando Opazo");
});

test("toBrightSourceItem extracts a quoted title using guillemets («»)", () => {
  const item = toBrightSourceItem(
    { ...POST, caption: "D21 invita a la inauguración de la muestra «Afecto Extraterrestre» del artista Javier González Pesce." },
    ACCOUNT,
  );
  assert.equal(item.title, "Afecto Extraterrestre");
});

test("toBrightSourceItem extracts a quoted title using curly double quotes anywhere in the caption, not just the first line", () => {
  const item = toBrightSourceItem(
    {
      ...POST,
      caption:
        'Los invitamos este 20 de Agosto a las 19:00 hrs, a la Performace “VILO: el peso del fragmento” del artista Sebastián Mahaluf.',
    },
    ACCOUNT,
  );
  assert.equal(item.title, "VILO: el peso del fragmento");
});

test("toBrightSourceItem skips a recurring weekly-column label quoted before the real exhibition title — real bug found 2026-08-28 (antennaorg)", () => {
  const item = toBrightSourceItem(
    {
      ...POST,
      caption:
        '→ Hoy es "Viernes de Antenna Recomienda" 💚\n\nJunto a la artista visual, Isabel Cauas, recorrimos su exposición “La deriva de una línea y otros vértigos”, que reúne obras de los últimos tres años.',
    },
    ACCOUNT,
  );
  assert.equal(item.title, "La deriva de una línea y otros vértigos");
});

test("toBrightSourceItem falls back to the first substantive line when no quoted title exists — accepted imperfection, some captions state the real title unquoted", () => {
  const item = toBrightSourceItem({ ...POST, caption: "Conoce la obra Sempiterno de José Pérez en Museo Taller." }, ACCOUNT);
  assert.equal(item.title, "Conoce la obra Sempiterno de José Pérez en Museo Taller.");
});

test("toBrightSourceItem passes the FULL caption through as both description and rawDateText — Haiku interprets the date itself", () => {
  const item = toBrightSourceItem(POST, ACCOUNT);
  assert.equal(item.description, POST.caption);
  assert.equal(item.rawDateText, POST.caption);
  assert.equal(item.structuredStartDate, null);
  assert.equal(item.structuredEndDate, null);
});

test("toBrightSourceItem carries sourceUrl/imageUrl straight through", () => {
  const item = toBrightSourceItem(POST, ACCOUNT);
  assert.equal(item.sourceUrl, POST.url);
  assert.equal(item.imageUrl, POST.displayUrl);
});

// Real incident, 2026-09-23 (espaciovilches, "Apariciones") — see
// isVideoCoverFrameUrl's doc comment in apify-instagram.ts. A carousel
// whose first slide is a video resolved, at curation time, to an unrelated
// photo from a different post on the same account; the same URL shape
// resolved correctly 11 days later. No way to tell good from bad without
// the paid childPosts data, so this case is skipped instead of guessed at.
test("toBrightSourceItem drops the image when a Sidecar's displayUrl is an auto-generated video cover frame — real bug found 2026-09-23 (espaciovilches)", () => {
  const videoCoverFrameUrl =
    "https://scontent.cdninstagram.com/v/abc.jpg?efg=eyJlbmNvZGVfdGFnIjoiQ0FST1VTRUxfSVRFTS54cGlkcy43MjAuc2RyLnZpZGVvX2RlZmF1bHRfY292ZXJfZnJhbWUuQzMifQ%3D%3D";
  const item = toBrightSourceItem({ ...POST, mediaType: "Sidecar", displayUrl: videoCoverFrameUrl }, ACCOUNT);
  assert.equal(item.imageUrl, null);
});

test("toBrightSourceItem keeps a Sidecar's displayUrl when it isn't a video cover frame", () => {
  const item = toBrightSourceItem({ ...POST, mediaType: "Sidecar" }, ACCOUNT);
  assert.equal(item.imageUrl, POST.displayUrl);
});

test("toBrightSourceItem keeps a video-cover-frame-tagged displayUrl for a non-Sidecar post (single video, nothing better to fall back to)", () => {
  const videoCoverFrameUrl =
    "https://scontent.cdninstagram.com/v/abc.jpg?efg=eyJlbmNvZGVfdGFnIjoiQ0FST1VTRUxfSVRFTS54cGlkcy43MjAuc2RyLnZpZGVvX2RlZmF1bHRfY292ZXJfZnJhbWUuQzMifQ%3D%3D";
  const item = toBrightSourceItem({ ...POST, mediaType: "Video", displayUrl: videoCoverFrameUrl }, ACCOUNT);
  assert.equal(item.imageUrl, videoCoverFrameUrl);
});

test("toBrightSourceItem falls back to the account username as title when the caption is empty", () => {
  const item = toBrightSourceItem({ ...POST, caption: null }, ACCOUNT);
  assert.equal(item.title, ACCOUNT.username);
  assert.equal(item.description, null);
  assert.equal(item.rawDateText, "");
});

test("toBrightSourceItem truncates a very long first line to 120 chars", () => {
  const longCaption = "x".repeat(200);
  const item = toBrightSourceItem({ ...POST, caption: longCaption }, ACCOUNT);
  assert.equal(item.title.length, 120);
});

test("toBrightSourceItem skips a decoration-only first line (real bug, institutodearte.pucv: every caption opens with a lone '•', collapsing all titles to the same string and causing a false dedup collision between two different real exhibitions)", () => {
  const item = toBrightSourceItem(
    { ...POST, caption: "•\nHiperia\nInauguración lunes 10 de agosto." },
    ACCOUNT,
  );
  assert.equal(item.title, "Hiperia");
});

test("toBrightSourceItem falls back to the account username when EVERY line is decoration-only", () => {
  const item = toBrightSourceItem({ ...POST, caption: "•\n---\n***" }, ACCOUNT);
  assert.equal(item.title, ACCOUNT.username);
});

test("toBrightSourceItem always sets sourceAccount to the account's username — real gap found 2026-08-15: a post's own permalink never embeds which account posted it, so this is the only place that information exists at all", () => {
  const item = toBrightSourceItem(POST, ACCOUNT);
  assert.equal(item.sourceAccount, ACCOUNT.username);
});

test("toBrightSourceItem leaves location/placeName null when the account has no fixedLocation — Haiku infers it", () => {
  const item = toBrightSourceItem(POST, ACCOUNT);
  assert.equal(item.location, null);
  assert.equal(item.placeName, null);
});

// Not baked directly into item.location/placeName anymore — real bug
// found 2026-08-16 (Factoría Santa Rosa posting about a touring show
// actually in Valparaíso): an account's fixedLocation is an assumption,
// not certain per-item data, so it flows through defaultLocation instead,
// letting discover.ts's mergeBrightSourceCandidate override it when
// Haiku's own in-text extraction clearly disagrees.
test("toBrightSourceItem passes the account's fixedLocation as defaultLocation, not directly as location/placeName", () => {
  const fixedAccount: InstagramAccountConfig = {
    ...ACCOUNT,
    fixedLocation: { location: "Santiago", placeName: "Casa Cultural Yanulaque" },
  };
  const item = toBrightSourceItem(POST, fixedAccount);
  assert.equal(item.location, null);
  assert.equal(item.placeName, null);
  assert.deepEqual(item.defaultLocation, { location: "Santiago", placeName: "Casa Cultural Yanulaque" });
});

// Real gap found 2026-08-14 (factor__f's real "se despide" closing post,
// confirmed end date + no opening date in the text) — same backfill
// mechanism as noticias.udec.cl, fed from the post's own timestamp.
test("toBrightSourceItem maps publishedDate from the post's own timestamp (date part only)", () => {
  const item = toBrightSourceItem(POST, ACCOUNT);
  assert.equal(item.publishedDate, "2026-08-07");
});

test("isCaptionWorthCurating rejects a null caption", () => {
  assert.equal(isCaptionWorthCurating(null), false);
});

test("isCaptionWorthCurating rejects a caption too thin to describe a real event — real rejection reason found in production: 'solo un handle de redes sociales sin información de evento'", () => {
  assert.equal(isCaptionWorthCurating("@algunacuenta"), false);
  assert.equal(isCaptionWorthCurating(""), false);
});

test("isCaptionWorthCurating rejects an unambiguous book-launch announcement", () => {
  assert.equal(isCaptionWorthCurating("Este jueves lanzamiento de libro sobre archivo del artista, con conversación abierta al público"), false);
  assert.equal(isCaptionWorthCurating("Los invitamos a la presentación de la publicación que reúne 10 años de trabajo curatorial"), false);
});

test("isCaptionWorthCurating accepts a real, substantial exhibition caption", () => {
  assert.equal(
    isCaptionWorthCurating("Inauguración de la exposición 'Rama torcida' de Juan Pérez, viernes 20 de agosto 19:00 hrs en el MAC Quinta Normal"),
    true,
  );
});

test("isCaptionWorthCurating does not false-positive on 'taller' inside an otherwise valid, substantial caption — too risky to keyword-filter blind (real venue names include it, e.g. @wall.galeriataller)", () => {
  assert.equal(
    isCaptionWorthCurating("Inauguración en Galería Taller Wall este sábado, exposición colectiva de artes visuales, entrada liberada"),
    true,
  );
});

// Measured 2026-10-02 against the full Instagram history (45 days, 2,927
// candidates): these categories never once appeared in a real inserted
// event's title or reasoning, unlike "taller"/"concierto"/"conversatorio"
// (left out of this filter on purpose — see instagram-item.ts's own doc
// comment on OUT_OF_SCOPE_CATEGORY_PATTERN).
// Fase 3 del plan de exclusión por cuenta×categoría — instagram-category-
// exclusions.ts es la fuente de verdad de qué pares excluir; estos tests
// usan entradas reales de esa lista a propósito, para que una edición
// futura de la lista (agregar/sacar una cuenta) se note aquí si rompe la
// semántica esperada.
test("matchExcludedCategory returns the matched category for an account measured to be pure noise in it", () => {
  // culturarecoleta/concierto: 9 rechazos, 0 eventos reales (ver instagram-category-exclusions.ts)
  assert.equal(
    matchExcludedCategory("culturarecoleta", "Este viernes gran concierto gratuito en la plaza central"),
    "concierto",
  );
});

test("matchExcludedCategory returns null for an account not in the exclusion list at all", () => {
  assert.equal(matchExcludedCategory("una_cuenta_cualquiera", "Este viernes gran concierto gratuito en la plaza"), null);
});

test("matchExcludedCategory returns null when the account IS in the list but the caption doesn't mention any of ITS excluded categories", () => {
  // culturarecoleta solo está excluida para "concierto", no para "taller"
  assert.equal(matchExcludedCategory("culturarecoleta", "Inauguración de la exposición de pintura este sábado"), null);
});

test("matchExcludedCategory is scoped per account+category, never blanket by account — culturallascondes produjo un evento real de 'taller' pero es puro ruido en 'concierto'", () => {
  assert.equal(
    matchExcludedCategory("culturallascondes", "Este sábado realizaremos un taller de cerámica para toda la familia"),
    null,
    "culturallascondes nunca debe excluirse para 'taller' — produjo un evento real en esa categoría",
  );
  assert.equal(
    matchExcludedCategory("culturallascondes", "Este viernes concierto gratuito de música folclórica"),
    "concierto",
    "la misma cuenta SÍ está excluida para 'concierto', categoría distinta",
  );
});

test("matchExcludedCategory ignores the category word inside the venue's own name", () => {
  const account = "teatromunicipalchillanoficial";
  assert.equal(
    matchExcludedCategory(account, "¡Una nueva exposición llega al Teatro Municipal de Chillán! Inauguración: martes 1 de diciembre. #TeatroMunicipaldeChillán"),
    null,
  );
  assert.equal(matchExcludedCategory(account, "Obra de teatro familiar en el Teatro Municipal de Chillán"), "teatro");
  assert.equal(matchExcludedCategory(account, "Gran concierto en el Teatro Municipal de Chillán"), "concierto");
});

test("matchExcludedCategory returns null for a null caption", () => {
  assert.equal(matchExcludedCategory("culturarecoleta", null), null);
});

test("isCaptionWorthCurating rejects categories measured to never co-occur with a real exhibition", () => {
  assert.equal(isCaptionWorthCurating("Nuevo episodio de nuestro podcast sobre arte contemporáneo chileno, ya disponible en Spotify"), false);
  assert.equal(isCaptionWorthCurating("Con profundo dolor comunicamos el obituario de nuestra querida colega y artista"), false);
  assert.equal(isCaptionWorthCurating("Recordatorio: este domingo cierra nuestra temporada de talleres de verano para niños"), false);
  assert.equal(isCaptionWorthCurating("Este viernes realizaremos un recital de piano a cargo de estudiantes del conservatorio"), false);
  assert.equal(isCaptionWorthCurating("Lanzamiento discográfico del nuevo álbum de la banda, con invitados especiales"), false);
  assert.equal(isCaptionWorthCurating("Función de títeres para toda la familia este sábado en el parque municipal"), false);
  assert.equal(isCaptionWorthCurating("Jornada de salud pública con atención médica gratuita para la comunidad"), false);
});

// Real production loss, 2026-09-13: 196/645 fetched posts dropped as
// "unexpected owner" — all collab posts where the registered cultural
// center co-posted with its municipality and Apify reported the
// municipality as the author. The actor never sets inputUrl on a real
// post (verified 2026-09-15), so the rescue has to come from
// coauthorProducers — this is the shape of the 44 posts lost that day.
test("resolveAccountForPost attributes a collab post to the registered co-author when the author isn't registered", () => {
  const registry = new Map([[ACCOUNT.username, ACCOUNT]]);
  const collab = { ownerUsername: "municipalidadchiguayante", inputUsername: null, coauthorUsernames: ["turismochiguayante", "casaculturalyanulaque"] };
  assert.equal(resolveAccountForPost(collab, registry), ACCOUNT);
});

test("resolveAccountForPost prefers the author over a registered co-author when both are registered", () => {
  const other: InstagramAccountConfig = { ...ACCOUNT, username: "municipalidadchiguayante" };
  const registry = new Map([[ACCOUNT.username, ACCOUNT], [other.username, other]]);
  const collab = { ownerUsername: "municipalidadchiguayante", inputUsername: null, coauthorUsernames: ["casaculturalyanulaque"] };
  assert.equal(resolveAccountForPost(collab, registry), other);
});

test("resolveAccountForPost still honours inputUsername first, should the actor ever report it", () => {
  const registry = new Map([[ACCOUNT.username, ACCOUNT]]);
  const collab = { ownerUsername: "municipalidadchiguayante", inputUsername: "casaculturalyanulaque", coauthorUsernames: [] };
  assert.equal(resolveAccountForPost(collab, registry), ACCOUNT);
});

test("resolveAccountForPost falls back to ownerUsername (case-insensitively) and returns null when nothing matches", () => {
  const registry = new Map([[ACCOUNT.username, ACCOUNT]]);
  assert.equal(resolveAccountForPost({ ownerUsername: "CasaCulturalYanulaque", inputUsername: null, coauthorUsernames: [] }, registry), ACCOUNT);
  assert.equal(resolveAccountForPost({ ownerUsername: "someone_else", inputUsername: null, coauthorUsernames: ["also_unregistered"] }, registry), null);
  // An inputUrl that isn't a registered account doesn't block the owner fallback either.
  assert.equal(resolveAccountForPost({ ownerUsername: "casaculturalyanulaque", inputUsername: "unregistered", coauthorUsernames: [] }, registry), ACCOUNT);
});

// Real case, 2026-09-13: Los Ríos Territorio Visual, co-posted by two
// registered accounts, fetched once per account → same URL twice →
// nullifyAggregatorSourceUrls nulled the URL → rejected 3 times as
// "sin sourceUrl viola el invariante", never recorded, re-fetched every run.
test("dedupeItemsBySourceUrl keeps the first copy of a post fetched under two registered accounts", () => {
  const a = toBrightSourceItem(POST, ACCOUNT);
  const b = toBrightSourceItem({ ...POST, ownerUsername: "replica.galeria" }, { ...ACCOUNT, username: "replica.galeria" });
  const other = toBrightSourceItem({ ...POST, url: "https://www.instagram.com/p/OTHER/" }, ACCOUNT);
  const deduped = dedupeItemsBySourceUrl([a, b, other]);
  assert.deepEqual(deduped, [a, other]);
});
