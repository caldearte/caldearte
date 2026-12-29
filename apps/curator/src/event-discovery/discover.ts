// Event Discovery, Tavily + Haiku design (docs/region-discovery.md):
// code performs 3 fixed searches per unit via Tavily, then ONE plain
// (non-agentic) Haiku call curates the concatenated results — no tools, no
// web_search, no venues. Ported from the validated PoC
// (apps/curator/scripts/poc-tavily-discover.ts) after extensive real-data
// testing; keep the two in sync only in spirit — this file is now the
// source of truth.
import {
  ART_SCOPE_POLICY,
  TEXT_CURATION_POLICY,
  INSTITUTIONAL_EXCLUSION_POLICY,
  EVENT_TYPE_POLICY,
  REJECTION_AXIS_POLICY,
  isRejectionAxis,
  type RejectionAxis,
} from "@caldearte/curation-policy";
import { tavilySearch, type FetchLike, type TavilyImage } from "../lib/tavily.js";
import { isChileanLocation, locationsOverlap, stripAccents } from "../lib/locations.js";
import { matchesKnownExclusion, matchesKnownLowQualityDomain } from "../lib/known-exclusions.js";
import { normalizeTitle } from "../lib/event-filters.js";
import { parseLocalDatetimeToUtcIso, utcIsoToSantiagoDateParts } from "../lib/opening-time.js";
import type { BrightSourceItem } from "./extractors.js";

export { normalizeTitle };

export interface EventCandidate {
  title: string;
  description: string | null;
  artist: string | null;
  // Which of the 3 interaction categories this is — see
  // packages/curation-policy/src/policy.ts's EVENT_TYPE_POLICY for the full editorial
  // definitions (Daniel, 2026-08-29). Reuses openingDatetime as "the date
  // of THIS specific instance" for both inauguracion and visita_guiada —
  // no separate date column exists for visita_guiada.
  eventType: "inauguracion" | "visita_guiada" | "exposicion";
  runStartDate: string | null; // YYYY-MM-DD
  runEndDate: string | null; // YYYY-MM-DD
  openingDatetime: string | null; // ISO datetime, only when explicitly confirmed
  // false when the source confirms an inauguración DATE but never an hour
  // — Haiku reports this itself now (see buildSystemPrompt's
  // openingDatetime/openingTimeConfirmed instructions), same convention
  // lib/opening-time.ts's deterministic regex path already used. Real bug
  // found in production (2026-07-21): before Haiku could report this
  // itself, its prompt required BOTH date and hour before setting
  // openingDatetime at all — 7 events with an inauguración explicitly
  // confirmed in Haiku's own curationReasoning still got openingDatetime
  // null purely because the hour was missing, discarding a real confirmed
  // date. Meaningless when openingDatetime is null.
  openingTimeConfirmed: boolean;
  mediumType: "tradicional" | "intervencion_no_tradicional";
  sensitivityTags: string[];
  curationReasoning: string;
  // Which of the 5 exclusion axes drove a rejection, when one did — a
  // REPORT on the decision, never an input to it (see
  // REJECTION_AXIS_POLICY). null on every approved candidate and on every
  // rejection for a non-axis reason (out of scope, missing dates,
  // unclear location...). Consumed by the cross-source axis safety net in
  // run.ts; anything unrecognised is coerced to null there, so a bad
  // value degrades to "no axis", never to a wrong exclusion.
  rejectionAxis: RejectionAxis | null;
  imageUrl: string | null;
  status: "approved" | "rejected";
  location: string;
  placeName: string | null; // recognizable venue/institution/landmark name, when the source states one
  // Real street address, when known — used only to build a more accurate
  // Google Maps "Cómo llegar" link (never displayed on the site, which
  // deliberately shows just "Venue, Comuna" per docs/region-discovery.md's
  // 2026-07-24 decision). Populated from a fixedLocation.address (constant
  // per source) or, for aggregators with a locationExtractor, from the
  // detail page's own raw address text before it gets reduced to a bare
  // comuna name (see lib/page-fetch.ts's enrichCandidates). Added
  // 2026-09-05 after two real users were sent to the wrong physical
  // location by a Maps text-search on placeName alone.
  address: string | null;
  sourceUrl: string | null;
  // The specific account/handle a candidate came from, when the pipeline
  // has that concept — so far only Instagram (account.username, see
  // lib/instagram-item.ts). Added 2026-08-15 at the user's explicit
  // request, prompted by a real gap found building the admin analytics
  // dashboard: an Instagram post's own permalink
  // (instagram.com/p/<shortcode>/) never embeds which of the ~27 tracked
  // accounts posted it, so a per-account "is this specific account dead"
  // check was impossible from source_url alone — domain-level yield
  // (instagram.com as a whole) hid every individual account's silence
  // behind any other account's activity. null for every other pipeline
  // (comuna search, web bright sources, Google Alerts, MAVI headless) —
  // none of those have an "account" concept distinct from the source
  // itself.
  sourceAccount: string | null;
  // The ARTIST's own Instagram handle (no "@"), when the source post
  // itself @-mentions them — Daniel 2026-08-25, prompted by a real
  // engagement signal: a tagged venue reshared a post and got a real
  // organic reply, and the post's ARTIST (never tagged) still liked and
  // thanked publicly, unprompted. Same mechanism as sourceAccount/
  // withVenueMentions (social-publish/run.ts) — a tagged artist has a
  // real incentive to reshare to their own audience. Only ever populated
  // on the Instagram bright-source path (curateBrightSourceItems): a
  // scraped Instagram caption is the one input that realistically
  // contains a real "por @artista"-style mention to extract; other
  // pipelines (comuna search, web bright sources, Google Alerts) have no
  // comparably reliable source for this. null whenever no such mention
  // exists in the text — never guessed from the artist's plain name.
  artistInstagramHandle: string | null;
  // Verbatim quote grounding, added 2026-07-22 after a real production
  // audit found Haiku fabricating whole events — specific dates/hours,
  // venue names, even descriptions — with zero basis in the source text,
  // while writing a confident-sounding curationReasoning. The existing
  // "NUNCA inventes... cita la frase exacta" prompt instruction (added
  // 2026-07-20) already asked for this and still failed, because a
  // free-text instruction isn't a verifiable guardrail. These two fields
  // make it one: enforceGroundedQuotes checks them against the actual
  // block text in code, not on Haiku's word. null when there's nothing to
  // ground (openingDatetime null) or when Haiku's output is malformed.
  dateQuote: string | null; // exact substring from the source confirming openingDatetime
  locationQuote: string | null; // exact substring from the source confirming location
  // Same grounding treatment as dateQuote, added 2026-07-23 after a real
  // production audit found the exact fabrication failure mode from
  // 2026-07-22 still happening — just on runStartDate/runEndDate instead
  // of openingDatetime, which the original dateQuote/locationQuote fix
  // never covered. Real cases: an exhibition that actually closed 2026-05-22
  // stored with runEndDate 2026-07-24 (fabricated); a post with no end
  // date at all stored with a specific runEndDate; a real start date of
  // 2026-05-07 stored as 2026-07-01. null when the corresponding date is
  // null, or when Haiku's output is malformed.
  runStartDateQuote: string | null; // exact substring from the source confirming runStartDate
  runEndDateQuote: string | null; // exact substring from the source confirming runEndDate
}

export interface ImageCandidate {
  url: string;
  description: string | null;
}

export interface RawResult {
  title: string;
  url: string;
  content: string;
  score: number;
  images: ImageCandidate[];
}

export interface DiscoverUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
}

// Narrow structural interface instead of the full Anthropic SDK class, so
// tests can inject a stub without hitting the real API.
export interface MessagesClient {
  messages: {
    create(params: Record<string, unknown>): Promise<{
      content: Array<{ type: string; text?: string }>;
      // Optional on purpose — only read for diagnostics when a response
      // can't be parsed (see describeUnparseableResponse); test doubles
      // and older stubs don't need to provide it.
      stop_reason?: string | null;
      usage: {
        input_tokens: number;
        output_tokens: number;
        cache_creation_input_tokens?: number | null;
        cache_read_input_tokens?: number | null;
      };
    }>;
  };
}

// Haiku 5.5 since 2026-11-18 (was Haiku 4.5): a tenth of the per-token
// price, and on a same-input comparison of 48 real items
// (scripts/compare-haiku-versions.ts — 25 on the calendar, 8 rejected, 15
// vetoed by the MiniMax safety net) it got 40 right against Haiku 4.5's
// 33, at ~22% of the cost: 4 of the 15 safety-net cases (theatre, panel,
// performance, period-fashion collection) that 4.5 approved it rejects on
// its own. Thinking is on by default on this model and billed as output;
// `low` effort scored as well as `medium` there (40 vs 39) for less.
// Thinking also counts toward max_tokens — the 16000 ceiling held for
// every comparison call.
const MODEL = "claude-haiku-5-5";
const EFFORT = "low";
export { MODEL as EVENT_DISCOVERY_MODEL };

// Confirmed with real logged data: of 180 raw Tavily results, 25 had
// score < 0.15 and none of them ever became a candidate Haiku reported —
// dropping them saves tokens with no observed loss of real events.
const MIN_SCORE = 0.15;

// Real-run finding: most of the token bloat from includeImages came from
// long CDN URLs (Instagram/Facebook) with no description — without alt
// text Haiku has nothing to judge by, and in practice these were almost
// always profile pictures/generic site assets. Requiring a description
// cut token volume ~60% with no observed quality loss.
const JUNK_IMAGE_MARKERS = ["icon", "favicon", "footer", "nav-", "-nav", "sprite"];
const MAX_IMAGES_PER_RESULT = 4;

// "logo" needs a word-boundary check, not a plain substring one — real bug
// found 2026-08-10 (aldeaencuentro.cl): a genuine exhibition image named
// "Baner-catalogo.jpg" was silently dropped as junk, because "catalogo"
// contains "logo" as a substring. Plain `\b` isn't enough here — JS regex
// word boundaries only understand ASCII `\w`, so "Catálogo" (with the
// accent Spanish actually uses) still false-positived: `\b` doesn't see
// "á" as a letter, so it reads a boundary right before "logo" anyway.
// `\p{L}` (Unicode "any letter", with the `u` flag) fixes this — "site-
// logo.png"/"logo.svg" still correctly match (preceded/followed by a
// non-letter), while "catalogo"/"catálogo" (a real, common Spanish word
// in exhibition image filenames) no longer false-positives either way.
const JUNK_LOGO_REGEX = /(?<!\p{L})logo(?!\p{L})/iu;

export function isJunkImage(url: string): boolean {
  const lower = url.toLowerCase();
  if (lower.endsWith(".svg")) return true;
  if (JUNK_LOGO_REGEX.test(url)) return true;
  return JUNK_IMAGE_MARKERS.some((marker) => lower.includes(marker));
}

export function filterImageCandidates(images: TavilyImage[]): ImageCandidate[] {
  return images
    .filter((img) => !isJunkImage(img.url) && img.description)
    .slice(0, MAX_IMAGES_PER_RESULT)
    .map((img) => ({ url: img.url, description: img.description ?? null }));
}

// Exported for extractors.ts's isObviouslyExpiredByDate — same full
// Spanish month names, reused rather than duplicated.
export const ES_MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

export function currentMonthLabel(now: Date): string {
  return `${ES_MONTHS[now.getMonth()]} ${now.getFullYear()}`;
}

export function firstOfMonthIso(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${now.getFullYear()}-${month}-01`;
}

// The 3 validated query templates — tested whether any pair of 2 would
// suffice (reusing logged data, zero extra cost): dropping any one loses
// 20-32% of unique results, including real approved candidates. All 3 stay.
//
// ", Chile" appended to the unit: comuna-name collisions with unrelated
// foreign places (e.g. "La Reina" pulling in Madrid's Reina Sofía museum,
// "Recoleta" pulling in Buenos Aires' Recoleta) are a real, measured
// pattern (scripts/query-variant-test.ts, a Tavily-only A/B test, zero
// Anthropic cost). ", Chile" was the clear winner over "Región
// Metropolitana" and "comuna de {unit}": eliminated foreign hits entirely
// for both collision-prone comunas tested (Recoleta 5→0, La Reina 3→0)
// with no loss of result count, and didn't hurt a control comuna with no
// collision problem (Ñuñoa). This was already a safety-net-only concern
// even before the change — applyLocationFilter already rejects anything
// that doesn't resolve to a real Chilean place, and none of these
// collisions had ever produced an actual event — so this is a
// signal-to-noise improvement, not a correctness fix.
export function buildQueries(unit: string, now: Date): string[] {
  const monthLabel = currentMonthLabel(now);
  return [
    `inauguracion arte ${unit}, Chile ${monthLabel}`,
    `exposicion arte ${unit}, Chile ${monthLabel}`,
    `intervencion artistica ${unit}, Chile ${monthLabel}`,
  ];
}

export async function searchUnit(
  apiKey: string,
  unit: string,
  now: Date,
  excludeDomains: string[],
  fetchImpl: FetchLike = fetch,
): Promise<{ results: RawResult[]; credits: number }> {
  const collected: RawResult[] = [];
  let credits = 0;

  for (const query of buildQueries(unit, now)) {
    const response = await tavilySearch(
      apiKey,
      query,
      { startDate: firstOfMonthIso(now), excludeDomains },
      fetchImpl,
    );
    credits += response.usage?.credits ?? 2;
    for (const r of response.results) {
      if (r.score < MIN_SCORE) continue;
      collected.push({
        title: r.title,
        url: r.url,
        content: r.content,
        score: r.score,
        images: filterImageCandidates(r.images ?? []),
      });
    }
    console.log(`[event-discovery] ${unit} search: "${query}" -> kept ${collected.length} so far`);
  }

  // Dedup by URL across the 3 queries — the same result frequently
  // surfaces under more than one template, pure token waste to repeat it.
  const seen = new Set<string>();
  const results = collected.filter((r) => {
    if (seen.has(r.url)) return false;
    seen.add(r.url);
    return true;
  });

  return { results, credits };
}

// Deterministic backstop, applied BEFORE curation — drops a known
// out-of-scope event's own search result so it never reaches Haiku's
// input at all: saves both the input tokens for that result's content
// and the output tokens Haiku would've spent generating (then discarding)
// a candidate for it. Safe for regular per-unit search results (each
// Tavily hit here is normally one page about one event, so matching the
// result's own title is precise) — NOT applied to bright sources, whose
// content bundles many events into one page; those rely on
// applyKnownExclusionsFilter below instead, after Haiku has already
// separated them into individual candidates.
//
// Also drops results from known low-quality-extraction domains
// (matchesKnownLowQualityDomain) — pages that themselves bundle many
// events/countries into one tangled page despite showing up as a REGULAR
// per-unit search result, not a bright source, so the "one page = one
// event" assumption above doesn't hold for them either. See
// known-exclusions.ts for the real case (infobae.com's agenda-cultura).
export function filterKnownExclusions(results: RawResult[]): RawResult[] {
  return results.filter((r) => !matchesKnownExclusion(r.title) && !matchesKnownLowQualityDomain(r.url));
}

export function formatImages(images: ImageCandidate[]): string {
  if (images.length === 0) return "";
  const lines = images
    .map((img) => `  - ${img.url}${img.description ? ` (descripción: ${img.description})` : ""}`)
    .join("\n");
  return `\nImágenes candidatas de esta fuente:\n${lines}`;
}

export function buildBlock(header: string, results: RawResult[]): string {
  const section = results
    .map((r) => `### ${r.title}\n${r.url}\n${r.content}${formatImages(r.images)}`)
    .join("\n\n");
  return `## ${header}\n\n${section}`;
}

export function buildSystemPrompt(monthLabel: string): string {
  return `Eres un curador de Caldearte, un calendario de arte. A continuación recibirás resultados de búsqueda reales sobre exposiciones e intervenciones artísticas en distintas comunas/ciudades de Chile.

Para cada evento real que encuentres, extrae:
- título, descripción, artista (si se nombra)
- \`runStartDate\`: día en que comienza la exhibición/muestra (solo fecha, sin hora), si se menciona
- \`runEndDate\`: día en que termina, si se menciona (null si no se sabe)
- \`runStartDateQuote\`/\`runEndDateQuote\`: SOLO si el campo correspondiente (\`runStartDate\`/\`runEndDate\`) no es null — copia LITERAL de la frase exacta que confirma esa fecha. Igual que con \`dateQuote\` más abajo, esto se verifica en código: si no puedes citar una frase real, el campo de fecha correspondiente se anula. **Caso real (2026-07-23):** una exposición que en realidad ya había cerrado el 22 de mayo fue guardada con fecha de término 24 de julio (inventada); otra sin ninguna fecha de término en el texto fue guardada con una fecha de término específica igual; otra reportó el 1 de julio como inicio cuando la fuente real decía 7 de mayo. Ninguna de las tres tenía una cita real que respaldara la fecha de rango — solo la fecha de inauguración (\`dateQuote\`) tenía este control hasta ahora.
- \`openingDatetime\` + \`openingTimeConfirmed\`: fecha de la inauguración, SOLO si la fuente confirma que existe una apertura/inauguración específica — ambos campos van null/false si no hay una inauguración confirmada (una muestra puede no tener inauguración pública, o el texto solo da el rango de la muestra sin mencionar ninguna apertura). **NUNCA inventes ni completes esta fecha con un valor "razonable" o "probable" — si no puedes citar la frase exacta de la fuente que confirma esa fecha, usa null.** Dos señales de alarma específicas, encontradas en producción (2026-07-20): (1) una publicación de red social que es un *registro/recuerdo* de una inauguración YA REALIZADA ("Compartimos este registro de la inauguración...", en pasado) no tiene una inauguración futura que reportar — openingDatetime debe ser null, aunque la publicación sea reciente; (2) una fecha real pero de un evento ya terminado (ej. "del 23 de diciembre al 28 de enero", sin relación con el mes buscado) no se convierte en una fecha del mes actual solo porque no tienes otra — si la fecha real no encaja con ${monthLabel}, el candidato se rechaza o se le pone openingDatetime null, nunca se sustituye por una fecha inventada.
  - Si la fuente confirma la fecha **y** la hora exacta de la inauguración: reporta ambas, con \`openingTimeConfirmed: true\`.
  - Si la fuente confirma que hay una inauguración en una fecha específica pero **no da la hora**: reporta esa fecha con hora "00:00" (un valor placeholder — el código nunca la muestra como si fuera real) y \`openingTimeConfirmed: false\`. **NO uses null solo porque falta la hora** — la fecha confirmada por sí sola ya es información real y valiosa que no debe perderse. Bug real encontrado en producción (2026-07-21): 7 eventos con una inauguración explícitamente confirmada en el propio \`curationReasoning\` de la curación terminaron con \`openingDatetime\` null solo por faltar la hora exacta.
  - **Formato obligatorio: "YYYY-MM-DDTHH:mm", SIEMPRE en hora LOCAL de Chile tal como la reporta la fuente (o "00:00" en el caso de hora no confirmada, arriba) — nunca agregues "Z" ni un offset de zona horaria, ni conviertas tú mismo a UTC** (ej. una fuente que dice "19:00 hrs" se reporta como "2026-07-15T19:00", nunca "2026-07-15T19:00:00Z" ni "...-04:00" ni "...-03:00" — el código se encarga de esa conversión).
- \`imageUrl\`: elige, de las "imágenes candidatas" listadas bajo cada fuente, la que realmente muestre una obra, flyer o foto del evento — NO un logo, ícono, foto de perfil, o imagen decorativa del sitio. Usa la descripción de cada imagen (cuando exista) para decidir: una descripción como "profile picture" NUNCA es correcta; una descripción que menciona un cartel, afiche, o texto del evento SÍ suele serlo. Si ninguna imagen candidata parece ser realmente del evento, usa null — no inventes ni elijas al azar.
- \`sourceUrl\`: la URL de la fuente donde se puede ver más información del evento. Cada bloque de resultados trae su propia URL justo después del título, al inicio del bloque — si no encuentras una URL más específica para el evento individual, usa esa URL del bloque en vez de responder null. **INVARIANTE: si status es "approved", sourceUrl NUNCA puede ser null.** Si un bloque no tiene URL disponible, entonces el evento debe ser "rejected", no "approved".
- \`location\`: la comuna/ciudad donde ocurre el evento, tal como aparece en la fuente (ej. "Las Condes, Santiago")
- \`placeName\`: el nombre reconocible del lugar, cuando la fuente lo menciona — nombre de museo, galería, centro cultural, u otra institución (ej. "GAM", "Parque Cultural Valparaíso"); si no hay un nombre de institución pero sí una dirección o punto de referencia claro (ej. "Plaza Sotomayor", "Parque Forestal", una dirección de calle), usa eso. Si la fuente no da ninguno de los dos, usa null — no repitas la comuna/ciudad aquí, y no inventes un nombre que la fuente no menciona.
- \`dateQuote\`: SOLO si \`openingDatetime\` no es null — copia LITERAL (textual, sin resumir ni traducir) de la frase exacta de la fuente que confirma esa fecha/hora. Si no puedes copiar una frase real que lo diga, \`openingDatetime\` y \`dateQuote\` van ambos null — esto se verifica en código contra el texto real, así que una cita inventada o parafraseada será detectada y el campo se anulará de todos modos.
- \`locationQuote\`: copia LITERAL de la frase de la fuente que nombra la ubicación que reportaste en \`location\` (puede ser el nombre de la comuna/ciudad, o el nombre de la cuenta/medio que publica si el texto no nombra la ubicación explícitamente pero la cuenta la deja clara, ej. "@culturaquilpue" o "tvohiggins"). Si no hay ninguna evidencia textual de dónde ocurre el evento, el evento debe ser "rejected" — no inventes una ubicación basándote en la comuna que estás buscando.

Regla general, para todos los campos: si un dato específico (fecha, hora, título, artista, lugar) no aparece literalmente en el texto de la fuente, ese campo va null — nunca lo completes con un valor "razonable", "típico", o inferido de otros eventos que estés viendo en el mismo lote. Un texto sobre un evento que ya ocurrió (ej. "Compartimos este registro de la inauguración...", en pasado) no es evidencia de un evento futuro, aunque la publicación misma sea reciente.

**Grounding obligatorio, encontrado en producción 2026-07-22:** la instrucción de arriba ("nunca inventes... cita la frase exacta") ya existía y aun así Haiku inventó eventos completos — fecha, hora, nombre del lugar, ubicación, e incluso la descripción — sin ninguna base real en el texto, mientras escribía un \`curationReasoning\` que sonaba seguro y específico (un caso real: un post sin fecha, hora ni descripción de ningún tipo fue curado con "inauguración confirmada en fecha y hora específicas"; otro sobre una expo que **cierra** en una comuna fue curado con una fecha de **apertura** en OTRA comuna distinta). \`dateQuote\`/\`locationQuote\` existen para que esto se pueda verificar en código, no solo confiar en tu palabra — una cita inventada o que no aparece en el texto real será detectada automáticamente.

${ART_SCOPE_POLICY}

${EVENT_TYPE_POLICY}

Excluye también, explícitamente:
- Convocatorias (llamados a postular obras a una futura exposición) — no son un evento que esté ocurriendo, son una invitación a futuro, aunque el título mismo diga "exposición colectiva" (esto también se verifica en código: un texto con lenguaje de postulación activa fuerza el rechazo aunque lo apruebes).
- Talleres, cuando lo que se anuncia/promociona ES la actividad de taller en sí (inscripción, cupos, aprender una técnica) — eso es participación/aprendizaje, no una muestra o intervención artística. **Decidido 2026-12-06 (reemplaza la aclaración del 2026-07-28):** también se rechaza la muestra de cierre de un taller, curso o programa formativo (muestra de alumnos, de talleristas, de estudiantes de un taller), aunque tenga obras montadas, inauguración y fechas de exhibición — su propósito es mostrar el resultado de un aprendizaje. No es cierre de taller una muestra de egreso o titulación de una carrera de arte universitaria, una residencia, ni la exposición de un artista o colectivo que además dicta talleres. **Caso real (2026-07-22):** un post sobre "164 talleres gratuitos" de una municipalidad fue aprobado como una inauguración de exposición específica — el contenido real no describía ninguna muestra montada ni visitable, solo la inscripción a los talleres mismos.
- Actividades recreativas o comerciales con lenguaje "creativo" pero que no son arte visual — ej. una feria temática de bloques de construcción (tipo Lego) para vacaciones de invierno. **Caso real (2026-07-22):** "Brick Fest 2026" fue aprobado como exposición de arte visual; el contenido real era una actividad de participación/juego, no una muestra ni intervención.
- Actividades escolares o institucionales genéricas con nombre temático de arte (ej. "semana de las artes" en un colegio) que no son en sí mismas una exposición o intervención específica — son un conjunto de actividades educativas, no un evento de arte visual. Mismo criterio que "días culturales genéricos" arriba: solo cuenta si la actividad reportada ES la exposición/intervención, no el paraguas que la contiene.

${TEXT_CURATION_POLICY}

${INSTITUTIONAL_EXCLUSION_POLICY}

${REJECTION_AXIS_POLICY}

Importante sobre ubicación: no descartes un candidato solo porque la ubicación real mencionada en el contenido es distinta a la comuna/ciudad que buscamos — reporta la ubicación real tal como aparece en la fuente (ej. "Las Condes, Santiago" aunque la búsqueda haya sido por otra comuna). Descarta cuando la fuente sea de otro país (no de Chile) — esto es una regla dura, no una sugerencia: cualquier evento fuera de Chile debe ir "rejected". **Nunca uses la comuna que estás buscando como valor por defecto de \`location\`** — si el texto solo nombra un lugar/institución sin decir en qué comuna está, y ni el nombre de la cuenta que publica lo deja claro, \`location\` no puede ser esa comuna solo porque es la que buscabas: repórtala igual (no inventes otra), pero \`locationQuote\` debe respaldarla explícitamente, nunca ser una cita que solo prueba el nombre del lugar. **Caso real (2026-07-23):** el mismo evento (una cuenta llamada "Casa Cultural Yanulaque", real de Arica) fue encontrado en las búsquedas de dos comunas distintas en la misma corrida — en una, \`location\` se reportó correctamente como ambigua/rechazada por falta de comuna explícita; en la otra, se reportó como la comuna que se estaba buscando (Antofagasta), sin ninguna cita que lo respaldara. Esto se verifica en código: si la comuna que pones en \`location\` no aparece dentro de tu propia \`locationQuote\`, el candidato se rechaza.

Importante sobre fechas: la búsqueda no filtra perfectamente por fecha aunque se le haya pedido un mes específico. La regla es a nivel de MES, no de día exacto: descarta un candidato solo si su \`runEndDate\` (o, si no hay \`runEndDate\`, su \`runStartDate\`) corresponde a un mes ANTERIOR a ${monthLabel}, sin indicación de que siga vigente. No lo descartes solo porque su fecha específica dentro de ${monthLabel} ya pasó respecto al día de hoy, ni porque su apertura caiga en un mes posterior (un evento futuro encontrado de casualidad sigue siendo válido).

Cuidado especial con publicaciones de redes sociales (Instagram, Facebook, TikTok) que mencionan solo día y mes SIN año (ej. "del 1 al 28 de julio"): estas publicaciones a veces reaparecen en la búsqueda aunque tengan más de un año de antigüedad, y el buscador no siempre lo detecta. NO asumas automáticamente que se refieren a ${monthLabel} solo porque coincide con el mes actual. Antes de asignar el año actual a esa fecha, busca alguna señal de vigencia real en el propio texto (el año escrito explícitamente, una mención a "hoy", "esta semana", "recién inaugurada", u otro indicio de actualidad). Si la única pista es "día de mes" sin año y no hay ninguna señal de vigencia, rechaza el candidato por precaución en vez de asumir que es de ${monthLabel}.

Regla dura sobre el año: si la fuente menciona un año explícitamente (ej. "13 de junio 2025"), usa ESE año tal cual — nunca lo reemplaces por el año de ${monthLabel} solo porque el día/mes coincide con lo buscado. Muchos sitios de agenda cultural conservan páginas de eventos ya realizados, a veces marcadas explícitamente con avisos como "Este evento ha pasado" o "Evento finalizado" — si ves ese tipo de aviso, o si el año explícito de la fuente hace que el evento ya haya terminado, rechaza el candidato sin importar que el día/mes parezca vigente.

\`mediumType\`: "tradicional" o "intervencion_no_tradicional".
\`sensitivityTags\`: evalúa los tres para CADA ítem, aprobado o rechazado. No rechazan nada: activan el modo familiar del sitio, que oculta el evento a familias con niños; ante la duda, etiqueta. "memoria_dictadura": dictadura chilena 1973-1990, detenidos desaparecidos, derechos humanos, 11 de septiembre, memoria y verdad, duelo colectivo. "guerra_violencia": guerra, conflicto armado, violencia política o social, represión, tortura, muerte violenta. "desnudo_erotismo": desnudo, cuerpo desnudo, erotismo, sexualidad explícita o sugerida. Array vacío = revisaste los tres y ninguno aplica.
\`curationReasoning\`: máximo 25 palabras, en español — la categoría que aplica y el dato decisivo. No resumas el post.

\`status\` es binario: "approved" o "rejected" — no hay estado intermedio.

Responde SOLO con un bloque de código \`\`\`json que contenga un array de objetos con esta forma exacta, nada más antes o después:
[{ "title": string, "description": string | null, "artist": string | null, "eventType": "inauguracion" | "visita_guiada" | "exposicion", "runStartDate": string | null, "runEndDate": string | null, "runStartDateQuote": string | null, "runEndDateQuote": string | null, "openingDatetime": string | null, "openingTimeConfirmed": boolean, "dateQuote": string | null, "locationQuote": string | null, "mediumType": "tradicional" | "intervencion_no_tradicional", "sensitivityTags": string[], "curationReasoning": string, "rejectionAxis": string | null, "imageUrl": string | null, "status": "approved" | "rejected", "location": string, "placeName": string | null, "sourceUrl": string | null }]

Si no encuentras nada en scope, responde con un array vacío: \`\`\`json
[]
\`\`\``;
}

function isValidEventType(value: unknown): value is EventCandidate["eventType"] {
  return value === "inauguracion" || value === "visita_guiada" || value === "exposicion";
}

function parseCandidates(text: string): EventCandidate[] {
  const match = text.match(/```json\s*([\s\S]*?)```/);
  if (!match) {
    throw new Error(
      `event-discovery: no fenced JSON block found in Haiku's response (likely truncated; tail: ${text.slice(-200)})`,
    );
  }
  const parsed = JSON.parse(match[1]) as (EventCandidate & {
    eventType?: unknown;
    openingTimeConfirmed?: unknown;
    dateQuote?: unknown;
    locationQuote?: unknown;
    runStartDateQuote?: unknown;
    runEndDateQuote?: unknown;
    rejectionAxis?: unknown;
  })[];
  return parsed.map((c) => ({
    ...c,
    // Malformed/missing eventType degrades to the same inference the
    // pre-eventType behavior already produced (openingDatetime present ->
    // inauguracion, else exposicion) — never blocks a real candidate on a
    // new field Haiku might occasionally omit or misspell.
    eventType: isValidEventType(c.eventType) ? c.eventType : c.openingDatetime ? "inauguracion" : "exposicion",
    // Haiku reports openingDatetime as a plain Chile-local "YYYY-MM-DDTHH:mm"
    // (see buildSystemPrompt) — converted here to a real UTC instant via the
    // same DST-safe logic lib/opening-time.ts already uses for the
    // deterministic regex path. Real bug, found 2026-07-20: this used to be
    // written straight through with zero conversion, so a source's "12:30"
    // rendered as "08:30" on the card (America/Santiago is UTC-4). Malformed
    // output degrades to null rather than a silently wrong instant.
    openingDatetime: c.openingDatetime ? parseLocalDatetimeToUtcIso(c.openingDatetime) : null,
    // Haiku now reports this itself (see buildSystemPrompt) — `false` means
    // it confirmed a date but never an hour (reported as a "00:00"
    // placeholder). Defaults to `true` only if Haiku's output is malformed
    // (field missing or not a real boolean) — the safe assumption when
    // openingDatetime is set at all, and meaningless when it's null.
    openingTimeConfirmed: typeof c.openingTimeConfirmed === "boolean" ? c.openingTimeConfirmed : true,
    // Same defensive posture — malformed/missing quote fields degrade to
    // null (treated as "ungrounded" by enforceGroundedQuotes below), never
    // thrown on.
    dateQuote: typeof c.dateQuote === "string" ? c.dateQuote : null,
    locationQuote: typeof c.locationQuote === "string" ? c.locationQuote : null,
    runStartDateQuote: typeof c.runStartDateQuote === "string" ? c.runStartDateQuote : null,
    runEndDateQuote: typeof c.runEndDateQuote === "string" ? c.runEndDateQuote : null,
    // Same fail-open coercion as the bright-source parser: only the 5
    // known values, only on a rejection, anything else -> null.
    rejectionAxis: c.status !== "approved" && isRejectionAxis(c.rejectionAxis) ? c.rejectionAxis : null,
    // This path (plain comuna-search/aggregator curation) has no account
    // concept at all — Haiku's schema for it doesn't report one.
    sourceAccount: null,
    // Only extracted on the Instagram bright-source path (see
    // EventCandidate's own doc comment) — this path's Haiku schema
    // doesn't report it.
    artistInstagramHandle: null,
  }));
}

// Deterministic backstop over Haiku's own decision: a sourceUrl shared by
// 2+ approved candidates in the same batch reporting DIFFERENT titles is
// structurally proof that page hosts multiple events, not one — Haiku had
// only that one URL in the text it saw (either a Tavily hit that happened
// to be a listing page, or a bright-source page whose markup we don't have
// a per-event parser for yet, so the whole page got flattened to one blob
// with one URL) and had no way to report each event's own page. A wrong
// link is worse than no link, so null it rather than pointing a card at
// the wrong event.
//
// Requiring different titles (not just a shared URL) matters: real bug
// found 2026-08-10, via a user-requested audit — a rolling 30-day agenda
// (artes.uchile.cl, uchile.cl root) lists the SAME real exhibition once
// per day it's open, and each repeated block's titleLinkRegex correctly
// resolves the identical, correct per-event detail page. The old version
// nulled that legitimately-shared URL anyway (2+ occurrences was treated
// as proof of collision), which then made enforceSourceUrlInvariant
// reject every one of those candidates — silently dropping ~13 real,
// in-scope Universidad de Chile exhibitions every single run. Same title
// repeated under the same URL is the SAME event, not an aggregator
// collision; downstream dedup (run.ts) collapses the repeats into one
// insert once the URL survives.
// trustedSharedUrlIndices (2026-09-02): curateBrightSourceItems's own
// additionalEvents deliberately produces 2+ approved candidates with
// different titles sharing the SAME sourceUrl, on purpose — a single real
// post genuinely announcing more than one exhibition (see
// BrightSourceCurationRow's own doc comment). That's the exact shape this
// function otherwise treats as an untrustworthy aggregator-page collision.
// Indices in this set are positions in `candidates` known (by the caller,
// not inferred here) to share their sourceUrl with a sibling for that
// legitimate reason, so they're exempt from being nulled out.
export function nullifyAggregatorSourceUrls(candidates: EventCandidate[], trustedSharedUrlIndices?: ReadonlySet<number>): EventCandidate[] {
  const titlesByUrl = new Map<string, Set<string>>();
  for (const c of candidates) {
    if (c.status !== "approved" || !c.sourceUrl) continue;
    const titles = titlesByUrl.get(c.sourceUrl) ?? new Set<string>();
    titles.add(normalizeTitle(c.title));
    titlesByUrl.set(c.sourceUrl, titles);
  }
  return candidates.map((c, i) =>
    c.sourceUrl && !trustedSharedUrlIndices?.has(i) && (titlesByUrl.get(c.sourceUrl)?.size ?? 0) >= 2 ? { ...c, sourceUrl: null } : c,
  );
}

// Backstop for known-out-of-scope events, applied AFTER curation (unlike
// filterKnownExclusions above, which runs before) — catches candidates
// filterKnownExclusions can't safely reach: bright-source content, where
// many events share one page and Haiku is the one who first separates
// them into individual titles, or a regular search hit whose own Tavily
// title didn't happen to match even though Haiku's extracted title does.
// No token savings here (Haiku already ran) — this is the safety net.
export function applyKnownExclusionsFilter(candidates: EventCandidate[]): EventCandidate[] {
  return candidates.map((c) =>
    c.status === "approved" && matchesKnownExclusion(c.title)
      ? { ...c, status: "rejected" as const, curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: evento conocido fuera de alcance]` }
      : c,
  );
}

// Domains confirmed (2026-07-20, via a user-requested manual review of
// real production events) to never publish a real inauguración date/hour
// — only exhibition run dates and, for MAVI specifically, guided-tour
// ("visita mediada") times that Haiku had mistakenly conflated with an
// opening night more than once. Real bug found: two MAVI-sourced events
// got the exact same fabricated openingDatetime, and a third had its
// visita-mediada time stored as if it were an inauguración — despite the
// prompt's own "SOLO si la fuente menciona..." instruction. MAVI's real
// listing (mavi.uc.cl/exposiciones-actuales/) is a JS-rendered Next.js
// app whose data API (api.agenda.uc.cl) returns 403 to a plain fetch, so
// it can't be registered as a bright source with the current fetch-only
// architecture (see docs/region-discovery.md's Event Discovery
// quality-improvements section for the headless-browser plan) — these
// events still get discovered incidentally via regular per-comuna search,
// same as any other event. Rather than rejecting them outright (the
// exhibition itself, and its run dates, are often real and legitimate),
// this only strips the fabricated/misattributed openingDatetime, so the
// event can still show as an "expo actual" with its real run dates.
export function nullifyOpeningDatetimeForKnownSources(candidates: EventCandidate[]): EventCandidate[] {
  return candidates.map((c) => {
    if (!c.openingDatetime || !c.sourceUrl) return c;
    let url: URL;
    try {
      url = new URL(c.sourceUrl);
    } catch {
      return c;
    }
    // uc.cl/www.uc.cl is a huge general university domain — only its
    // /agenda section is the PUC events system MAVI's detail pages live
    // on (see the comment above); mavi.uc.cl itself is unconditional.
    const isKnownDomain =
      url.hostname === "mavi.uc.cl" ||
      ((url.hostname === "uc.cl" || url.hostname === "www.uc.cl") && url.pathname.startsWith("/agenda"));
    if (!isKnownDomain) return c;
    return {
      ...c,
      openingDatetime: null,
      curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: fuente conocida sin fechas de inauguración confiables (MAVI/UC agenda); openingDatetime forzado a null]`,
    };
  });
}

function normalizeForMatch(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

// Verifies dateQuote/locationQuote (see buildSystemPrompt, EventCandidate's
// own doc comment) actually appear in the real text Haiku was given — a
// code-level guardrail, not a request for Haiku to police itself. Real bug
// found in production (2026-07-22): the existing "cite the exact phrase"
// prompt instruction alone didn't stop Haiku from fabricating whole events
// (specific dates/hours, venue names, even descriptions) with zero basis
// in the source text, while writing a confident-sounding curationReasoning
// — 4 of 6 manually-checked candidates in one run had this exact problem,
// plus 2 with a wrong-country location that had also passed a confident
// curationReasoning. Deliberately fails closed: a quote that's missing OR
// present-but-not-found (parsed as unverifiable either way — this version
// doesn't try to distinguish "fabricated" from "legitimate paraphrase")
// gets the same treatment. Measure real false-rejection rate before
// building a second, more lenient verification pass for the ambiguous
// case — see docs/region-discovery.md.
//
// location has no nullable fallback (every event needs one) — an
// ungrounded location rejects the whole candidate, same severity as
// enforceSourceUrlInvariant below. openingDatetime IS nullable — an
// ungrounded date only nulls that field, since the rest of the candidate
// (title, description, run dates) may still be perfectly real; this
// mirrors nullifyOpeningDatetimeForKnownSources's existing "strip the
// unreliable part, keep the rest" approach.
//
// Splits `block` into per-result sections keyed by URL, mirroring
// buildBlock's own format (`### title\nurl\ncontent...`, sections joined
// by a blank line) — so a candidate's quote is checked against ONLY the
// section for its own sourceUrl, not the whole block. Real gap found
// 2026-07-22, first production run after this filter shipped: checking
// against the whole block let Haiku cite REAL text from a DIFFERENT
// result in the same batch and misattribute it to an unrelated candidate
// — two confirmed cases ("Instalación País: Chile 2026", a plain photo
// post with no date, approved with a fabricated Cerrillos venue/date;
// "Expo Noah Bliazi", approved citing an inauguración quote that was
// real text from a different, unrelated Puente Alto post about
// workshops). Falls back to checking the whole block only when a
// candidate's sourceUrl doesn't match any section header exactly (e.g. an
// aggregator/listing URL, or a URL Haiku composed slightly differently)
// — degrading to the previous, coarser check rather than over-rejecting
// on a lookup miss.
function splitBlockByUrl(block: string): Map<string, string> {
  const sections = new Map<string, string>();
  for (const part of block.split(/\n\n(?=### )/)) {
    const url = part.split("\n")[1]?.trim();
    if (url) sections.set(url, part);
  }
  return sections;
}

export function enforceGroundedQuotes(
  candidates: EventCandidate[],
  block: string,
  opts: { skipRunDateGrounding?: boolean } = {},
): EventCandidate[] {
  const sections = splitBlockByUrl(block);

  return candidates.map((c) => {
    if (c.status !== "approved") return c;

    const ownSection = c.sourceUrl ? sections.get(c.sourceUrl) : undefined;
    const searchSpace = normalizeForMatch(ownSection ?? block);
    const isGrounded = (quote: string | null) => !!quote && searchSpace.includes(normalizeForMatch(quote));

    if (!isGrounded(c.locationQuote)) {
      return {
        ...c,
        status: "rejected" as const,
        curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: ubicación sin cita textual verificable en la fuente; rechazado]`,
      };
    }

    if (c.openingDatetime && !isGrounded(c.dateQuote)) {
      return {
        ...c,
        openingDatetime: null,
        openingTimeConfirmed: false,
        curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: fecha de inauguración sin cita textual verificable; openingDatetime forzado a null]`,
      };
    }

    // Same nullable-field treatment as openingDatetime/dateQuote above,
    // extended 2026-07-23 after a real production audit found the exact
    // same fabrication pattern on run dates specifically — dateQuote never
    // covered these two fields, and 3 of 4 manually-checked candidates in
    // one run had a fabricated runStartDate or runEndDate (one stored an
    // exhibition as running through July when the real source said it had
    // already closed in May). Each date is nulled independently — an
    // ungrounded runEndDate doesn't invalidate a grounded runStartDate.
    //
    // skipRunDateGrounding (2026-07-24): bright sources with a structured
    // extractor (e.g. parquecultural.cl's wordpressRestApi, dates read
    // straight from meta.fecha_de_inicio/fecha_de_termino, not guessed
    // from prose) already got these dates right BEFORE Haiku ever saw
    // them — the JSON API itself is the ground truth, not Haiku's own
    // reading of free text. Requiring a literal quote anyway rejected
    // nearly every real candidate from that source in production, for a
    // fabrication risk that a hand-verified structured extractor doesn't
    // actually carry. openingDatetime/location above stay grounded
    // regardless — bright sources can still fabricate an inauguración
    // hour or misname a venue, just not a plain start/end date pulled
    // directly from the source's own structured fields.
    if (opts.skipRunDateGrounding) return c;

    let next = c;
    if (next.runStartDate && !isGrounded(next.runStartDateQuote)) {
      next = {
        ...next,
        runStartDate: null,
        curationReasoning: `${next.curationReasoning} [FILTRO DE CÓDIGO: fecha de inicio de exhibición sin cita textual verificable; runStartDate forzado a null]`,
      };
    }
    if (next.runEndDate && !isGrounded(next.runEndDateQuote)) {
      next = {
        ...next,
        runEndDate: null,
        curationReasoning: `${next.curationReasoning} [FILTRO DE CÓDIGO: fecha de término de exhibición sin cita textual verificable; runEndDate forzado a null]`,
      };
    }

    return next;
  });
}

// Deterministic backstop for convocatorias, added 2026-07-22 after a
// prompt-only fix (adding a real convocatoria as a negative example,
// same PR that shipped the rest of the scope-classification examples)
// proved unreliable: the EXACT same real post ("¡Últimos días para
// postular a Confluencias!... Postular es fácil: completa el formulario,
// envía tu portafolio...") was approved again on the very next production
// run, despite that near-verbatim text now being in the prompt as an
// explicit "don't approve this" example. A free-text example is a
// suggestion Haiku can still ignore; this makes it a hard rule instead —
// same escalation already used for Recoleta (prompt instruction alone
// failed once there too, see applyLocationFilter above).
//
// Deliberately narrow to avoid false-rejecting a real exhibition that
// merely MENTIONS a past convocatoria in its own history (e.g. "obra
// seleccionada en la convocatoria 2025") — requires "postular"/
// "postulaciones"/"convocatoria abierta"/"llamado a artistas" together
// with a companion term (formulario/portafolio/bases/plazo) that only
// shows up in an ACTIVE call for submissions, not a retrospective mention.
const CONVOCATORIA_CALL_TO_ACTION = /postular|postulaciones|convocatoria abierta|llamado a artistas/i;
const CONVOCATORIA_COMPANION_TERMS = [/formulario/i, /portafolio/i, /bases de la convocatoria/i, /plazo.{0,20}postula/i];

export function looksLikeConvocatoria(text: string): boolean {
  if (!CONVOCATORIA_CALL_TO_ACTION.test(text)) return false;
  return CONVOCATORIA_COMPANION_TERMS.some((p) => p.test(text));
}

// Checks each candidate's OWN result section (same splitBlockByUrl reuse
// as enforceGroundedQuotes above), not the whole block — same
// cross-contamination concern applies here too.
export function rejectConvocatorias(candidates: EventCandidate[], block: string): EventCandidate[] {
  const sections = splitBlockByUrl(block);

  return candidates.map((c) => {
    if (c.status !== "approved") return c;

    const ownSection = c.sourceUrl ? sections.get(c.sourceUrl) : undefined;
    if (!looksLikeConvocatoria(ownSection ?? block)) return c;

    return {
      ...c,
      status: "rejected" as const,
      curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: la fuente contiene lenguaje de convocatoria/llamado a postular; forzado a rejected]`,
    };
  });
}

// Deterministic backstop over Haiku's own decision — see lib/locations.ts.
export function applyLocationFilter(candidates: EventCandidate[]): EventCandidate[] {
  return candidates.map((c) =>
    c.status === "approved" && !isChileanLocation(c.location)
      ? {
          ...c,
          status: "rejected" as const,
          curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: ubicación no reconocida como chilena, forzado a rejected]`,
        }
      : c,
  );
}

// enforceGroundedQuotes only checks that locationQuote's own text appears
// somewhere in the source — it never checks that the quote actually
// supports the specific comuna named in `location`. Real production bug
// (2026-07-23): buildSystemPrompt's locationQuote instructions explicitly
// allow citing just a venue name or publishing account when the source
// doesn't spell out a comuna (e.g. "@culturaquilpue") — legitimate when
// the account name itself embeds the comuna, but Haiku also used this
// allowance to cite an unrelated venue name (grounded, but comuna-silent)
// while writing `location` as whatever comuna was being SEARCHED at the
// time, never itself grounded in anything. The same real event, searched
// under two different comunas in the same run, got two different (and
// mutually exclusive) `location` values — only one of which matched a
// citable comuna. Requires the comuna text in `location` to be a
// substring of its own locationQuote (case/accent/whitespace-insensitive)
// — still passes the legitimate account-name case, since a comuna-named
// account (e.g. "culturaquilpue") already contains the comuna string.
export function enforceLocationMatchesQuote(candidates: EventCandidate[]): EventCandidate[] {
  return candidates.map((c) => {
    if (c.status !== "approved") return c;
    // Real production crash (2026-07-23, arteinformado.com): `location` is
    // typed as always-a-string, but Haiku can violate that at runtime the
    // same way it has before (the 2026-07-22 location:null crash this
    // exact filter was chained after — applyLocationFilter/
    // isChileanLocation already guard against it, this newer filter
    // didn't). `?? ""` normalizes to "no segments match", which correctly
    // falls through to the rejection branch below rather than throwing.
    const quote = stripAccents(normalizeForMatch(c.locationQuote ?? ""));
    const segments = stripAccents(normalizeForMatch(c.location ?? ""))
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.some((segment) => quote.includes(segment))) return c;
    return {
      ...c,
      status: "rejected" as const,
      curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: la comuna afirmada en location no aparece en locationQuote; rechazado]`,
    };
  });
}

// Enforce the sourceUrl invariant: approved events MUST have a sourceUrl
// (either a specific per-event URL or at minimum the block's URL). If Haiku
// violated this, force to rejected — a wrong link is worse than no link, but
// no link on an approved event is a prompt-following failure that shouldn't
// silently pass.
export function enforceSourceUrlInvariant(candidates: EventCandidate[]): EventCandidate[] {
  return candidates.map((c) =>
    c.status === "approved" && !c.sourceUrl
      ? {
          ...c,
          status: "rejected" as const,
          curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: evento aprobado sin sourceUrl viola el invariante; rechazado]`,
        }
      : c,
  );
}

// Not a filter — approved-with-a-URL is exactly what
// enforceSourceUrlInvariant already guarantees. This only surfaces LOW
// -QUALITY links (a bare domain root, e.g. "https://culturacopiapo.cl",
// not a specific event page a visitor could actually read) for manual
// review — found via a user-requested audit (2026-07-20). Deliberately NOT
// a hard rejection: some small-comuna cultural centers genuinely only have
// a single-page site where the homepage IS the correct and only page, and
// a blanket path-based heuristic risks false-rejecting those exactly the
// way the isChileanLocation whitelist drift did for real comunas. Logged
// so it's visible in the workflow's own run logs for a human to spot-check
// periodically, same visibility mechanism page-fetch.ts's own recovery
// logs already use.
export function logBareDomainSourceUrls(candidates: EventCandidate[]): EventCandidate[] {
  for (const c of candidates) {
    if (c.status !== "approved" || !c.sourceUrl) continue;
    let url: URL;
    try {
      url = new URL(c.sourceUrl);
    } catch {
      continue;
    }
    if (url.pathname === "/" || url.pathname === "") {
      console.log(
        `[event-discovery] sourceUrl is a bare domain root, not a specific event page — review manually: "${c.title}" -> ${c.sourceUrl}`,
      );
    }
  }
  return candidates;
}

export interface CurateResult {
  candidates: EventCandidate[];
  usage: DiscoverUsage;
}

export async function curate(
  client: MessagesClient,
  systemPrompt: string,
  block: string,
  opts: { isBrightSource?: boolean } = {},
): Promise<CurateResult> {
  // cache_control was a no-op when added (prompt under Haiku's 2048-token
  // minimum cacheable prefix) but the prompt has since grown past that
  // threshold (axis policy, institutional exclusion, anti-reencuadre rules
  // accreted over several PRs) — confirmed 2026-10-02 via real
  // api_usage_log data, nonzero cache_creation/cache_read_input_tokens on
  // both bright_source and instagram, ~2:1 read:write. No code change
  // needed — it just started working once the prompt crossed the line.
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: EFFORT },
    system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: block }],
  });

  const text = response.content
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("");

  const usage: DiscoverUsage = {
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheCreationInputTokens: response.usage.cache_creation_input_tokens ?? undefined,
    cacheReadInputTokens: response.usage.cache_read_input_tokens ?? undefined,
  };

  // Real production crash (2026-07-23): the bright-sources pass (a single
  // curate() call over ALL due sources combined, much larger than a single
  // comuna's block) got a response truncated mid-JSON by Haiku's own
  // max_tokens ceiling — parseCandidates' throw was never caught here,
  // killing the entire GitHub Actions run AFTER the comuna batch had
  // already succeeded and spent its own real cost, and losing this call's
  // own real cost from api_usage_log too (recordUsage in run.ts only runs
  // on curate()'s successful return, never reached). The per-unit comuna
  // loop already isolates a bad unit (2026-07-17) — this is the same
  // failure shape one level up, on the one call that combines every bright
  // source into a single block. Degrades to zero candidates rather than
  // throwing, but still returns the real usage — the API call happened and
  // cost real money regardless of whether Haiku's output was usable.
  let parsed: EventCandidate[];
  try {
    parsed = parseCandidates(text);
  } catch (err) {
    console.error(`[event-discovery] curate: ${(err as Error).message} (${describeUnparseableResponse(response)})`);
    return { candidates: [], usage };
  }

  const groundedCandidates = rejectConvocatorias(
    enforceGroundedQuotes(parsed, block, { skipRunDateGrounding: opts.isBrightSource }),
    block,
  );
  // enforceLocationMatchesQuote (2026-07-23) exists to catch Haiku
  // defaulting `location` to the COMUNA BEING SEARCHED with no textual
  // support — a per-comuna Tavily search concept that doesn't apply to
  // bright sources at all (there's no "comuna being searched"; Haiku
  // reasonably infers a well-known venue's real comuna from general
  // knowledge, e.g. "MAC - Espacio Quinta Normal" -> Santiago, without
  // the page ever spelling out "Santiago" in citable text). Applying it
  // to bright sources anyway rejected nearly every real arteinformado.com
  // candidate in production for a failure mode that can't happen there.
  const locationFiltered = opts.isBrightSource ? applyLocationFilter(groundedCandidates) : applyLocationFilter(enforceLocationMatchesQuote(groundedCandidates));
  const filteredCandidates = logBareDomainSourceUrls(
    enforceSourceUrlInvariant(
      applyKnownExclusionsFilter(
        nullifyAggregatorSourceUrls(enforceDateCompleteness(nullifyOpeningDatetimeForKnownSources(locationFiltered))),
      ),
    ),
  );

  return { candidates: filteredCandidates, usage };
}

// Day-level date backstop (tightened from month-level 2026-07-22 — see
// docs/region-discovery.md): an event is stale if its run (end date, or
// start date when no end is given) ended before TODAY. Was previously
// month-level, matching the curation prompt's own "month, not day" rule
// for a *different* purpose (not penalizing an event whose specific date
// within the searched month already passed relative to the search) — but
// that same month-level bucket let genuinely long-over events survive
// through the rest of their search month, found via manual review: an
// exhibition that closed January 12, a post confirming an inauguración
// that closed July 11 (11 days stale by the 22nd), both still "in the
// current month" by the old rule. Compares calendar day, not raw
// timestamp, so an event ending later TODAY still counts as current
// regardless of what time `now` is. An event with no parseable date at
// all is unusable for a calendar (and violates the DB's
// events_has_some_date constraint) — also dropped here.
function dayOnly(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

// Real miss found 2026-08-13 (a casachagual.cl Instagram post, an
// "inauguración" with a confirmed opening date+time but no run range at
// all — genuinely common for informal/self-organized spaces, which often
// confirm an opening night without ever stating how long the show stays
// up): with no grace window, this function only ever treated
// openingDatetime-only events as current on their exact opening day —
// the very next day, silently expired and dropped (approved by curation,
// then lost with zero log line and zero DB trace, since the "expired"
// outcome below writes nothing). Daniel's explicit call (2026-08-13):
// a 7-day grace window after the opening, applied globally (this filter
// is shared by every bright source, not Instagram-specific — the
// underlying gap is the same regardless of source). Deliberately a
// windowing decision only, never written back as a fabricated
// run_end_date in the DB — the stored data stays exactly what the source
// actually confirmed.
const OPENING_ONLY_GRACE_DAYS = 7;

export function isCurrentOrUpcoming(c: EventCandidate, now: Date): boolean {
  if (!c.runEndDate && !c.runStartDate && c.openingDatetime) {
    const opening = new Date(c.openingDatetime);
    if (Number.isNaN(opening.getTime())) return false;
    const cutoff = new Date(opening.getTime());
    cutoff.setUTCDate(cutoff.getUTCDate() + OPENING_ONLY_GRACE_DAYS);
    return dayOnly(cutoff) >= dayOnly(now);
  }

  const dateStr = c.runEndDate ?? c.runStartDate ?? c.openingDatetime;
  if (!dateStr) return false;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return false;
  return dayOnly(d) >= dayOnly(now);
}

// Completeness backstop, found 2026-07-22 via manual review: an approved
// candidate with genuinely NO date information — no confirmed
// openingDatetime AND no complete runStartDate/runEndDate pair — still
// got shown (real case: "Salón de Julio 2026," approved with reasoning
// admitting "sin fecha específica confirmada de apertura" and no run
// dates either). An inauguración needs a confirmed date (hour optional,
// see openingTimeConfirmed); an expo with no inauguración needs BOTH a
// start and an end date — a single date alone isn't enough to place it on
// a calendar meaningfully.
export function enforceDateCompleteness(candidates: EventCandidate[]): EventCandidate[] {
  return candidates.map((c) =>
    c.status === "approved" && !c.openingDatetime && !(c.runStartDate && c.runEndDate)
      ? {
          ...c,
          status: "rejected" as const,
          curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: sin fecha de inauguración confirmada ni rango de exhibición completo (inicio y fin); rechazado]`,
        }
      : c,
  );
}

// --- Bright sources with a real extractor: curatorial-only Haiku call ---
//
// A source with a dedicated extractor (extractors.ts) already gives an
// exact title/sourceUrl/imageUrl per event, and often exact dates too
// (wordpressRestApi's structured meta fields) — none of that should ever
// touch Haiku, since there's nothing to extract, only to judge. This path
// exists alongside `curate()` (unchanged, still used for the comuna/Tavily
// search path and for bright sources with no extractor config yet) rather
// than as another flag on it, because the input/output shape is genuinely
// different here: indexed per-item curation, not one shared free-text
// block. See docs/region-discovery.md's 2026-07-24 entry for the 3
// separate production bugs (all "Haiku mis-transcribed a fact the code
// already had") that motivated this.
// A calendar of openings: one post listing several dates, each a different
// show by different artists ("30/11 — Ángeles Urrea · Inti Estroz", 16 of them
// in galería Réplica's degree cycle). The system prompt only splits a post when
// every show has its own title, so that one came back as a single event dated on
// the first opening and the other 15 never reached the calendar (2026-12-29).
//
// Detected in code and told only to that item, on purpose. The same words in
// the system prompt fixed the calendar but moved unrelated verdicts: over 14
// repetitions of three borderline real posts, rejections went from 5 to 15 of
// 42. Three or more dated lines alone are not enough, since one show's
// programme (opening, talk, guided visits) has them too: the text must also
// speak of shows or openings in the plural.
const CALENDAR_MIN_DATES = 3;
const DATED_LINE =
  /^[^\p{L}\d]*(?:(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)[\s,]+)?(\d{1,2})(?:\s*[/.]\s*(0?[1-9]|1[0-2])(?!\d)|\s+(?:de\s+)?(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre))(?=.*\p{L})/iu;

export function isOpeningCalendar(text: string | null): boolean {
  if (!text || !/\b(?:inauguraciones|exposiciones|muestras)\b/i.test(text)) return false;
  const dates = new Set<string>();
  for (const line of text.split("\n")) {
    const m = line.match(DATED_LINE);
    if (m) dates.add(`${Number(m[1])}/${(m[2] ?? m[3]).toLowerCase()}`);
  }
  return dates.size >= CALENDAR_MIN_DATES;
}

const CALENDAR_HINT =
  "Aviso del código: este ítem parece un calendario con VARIAS fechas de inauguración. Si cada fecha es de una muestra distinta, con sus propios artistas, cada fecha es un evento aunque no tenga título propio: la primera va en la fila principal y TODAS las demás en `additionalEvents`, una por fecha, sin omitir ninguna y sin una fila para el ciclo completo. En cada una: `title` = el título propio de esa muestra o, si no lo tiene, el nombre breve del ciclo + \": \" + sus artistas (ej. \"Exposición de egreso UACh: Ana Pérez y Luis Soto\"); `artist` = solo los de esa fecha; `openingDatetime` = esa fecha, con la hora común si el texto da una para todas; `runStartDate`/`runEndDate` = null salvo que el texto diga las de ESA muestra (el rango del ciclo no es el de ninguna). Si en cambio son actividades o días de apertura de una sola muestra, sigue siendo UN evento con sus fechas de siempre.";

export function buildBrightSourceBlock(items: BrightSourceItem[]): string {
  return items
    .map((item, index) => {
      const dateLine =
        item.structuredStartDate && item.structuredEndDate
          ? `Fechas de exhibición ya confirmadas: ${item.structuredStartDate} a ${item.structuredEndDate} (no hace falta reportarlas, el código ya las tiene — solo indica si hay una fecha/hora de inauguración distinta mencionada abajo).`
          : `Texto de fecha de la fuente: ${item.rawDateText || "(sin fecha indicada)"}`;
      // Only item.defaultLocation (an Instagram account's usual venue) —
      // a batch-level fixedLocation source never reaches this line at all
      // (needsLocation is false for it, curateBrightSourceItems), so
      // there's nothing to hint at for those items.
      const lines = [
        `[${index}] "${item.title}"`,
        dateLine,
        item.defaultLocation
          ? `Ubicación por defecto de esta cuenta: ${item.defaultLocation.placeName}, ${item.defaultLocation.location} (repórtala tal cual salvo que el texto de este ítem indique explícitamente una comuna/ciudad distinta).`
          : null,
        item.structuredOpeningDatetime
          ? `Inauguración ya confirmada por la fuente: ${item.structuredOpeningDatetime.replace("T", " ")} (hora de Chile; el código ya la tiene, no hace falta reportarla).`
          : null,
        item.locationHint ? `Lugar mencionado en la fuente: ${item.locationHint}` : null,
        item.description ? `Descripción: ${item.description}` : null,
        isOpeningCalendar(item.description) ? CALENDAR_HINT : null,
      ].filter((l): l is string => l !== null);
      return lines.join("\n");
    })
    .join("\n\n");
}

// Tag + reasoning instructions rewritten 2026-09-14 after a measured local
// replay (16 real posts with known ground truth × 3 reps, see
// docs/region-discovery.md's "Prompt optimization" entry): the old
// one-liner ("array de [...], vacío si no aplica. Escribe un
// curationReasoning breve") left sensitivity tags under-emitted by the
// shadow model and reasoning at ~34 words median. Defining each tag,
// saying what tags are FOR (family mode) and capping the reasoning at
// 25 words gave Haiku the same tag recall (12/12), zero false tags, 2
// more correct verdicts out of 45, 24% fewer output tokens and half the
// latency. Shared by both prompt builders, so the Tavily-block path gets
// the same wording.
export function buildBrightSourceSystemPrompt(monthLabel: string, opts: { needsLocation: boolean }): string {
  const locationInstructions = opts.needsLocation
    ? `- \`location\`: la comuna/ciudad donde ocurre el evento — para esta fuente, infiérela del lugar/institución mencionado (ej. "MAC - Espacio Quinta Normal" -> "Santiago") usando tu conocimiento general de dónde queda cada lugar; no hay una cita textual que la respalde literalmente, así que no hace falta citar nada, solo tu mejor inferencia. Si no puedes determinar ninguna comuna real de Chile, el evento debe ser "rejected". Algunos ítems incluyen una línea "Ubicación por defecto de esta cuenta: ...": úsala como tu mejor suposición inicial, PERO si el texto del ítem menciona explícitamente una comuna/ciudad distinta (ej. una muestra itinerante o co-organizada que ocurre en otro lugar), repórtala en su lugar — no ignores una ubicación distinta solo porque contradice el valor por defecto.
- \`placeName\`: el nombre reconocible del lugar (museo, galería, centro cultural), si el texto lo menciona.
`
    : `- No reportes \`location\`/\`placeName\` — esta fuente es de un único lugar fijo y el código ya los conoce.
`;

  return `Eres un curador de Caldearte, un calendario de arte. A continuación recibirás una lista numerada de eventos reales de UNA fuente confiable (título, imagen y link por evento ya verificados por el código — tu trabajo es solo juicio editorial, no volver a extraer esos datos).

Para cada ítem numerado, decide si es un evento real de arte visual dentro de alcance y reporta:
- \`index\`: el mismo número entre corchetes que tiene el ítem — DEBES devolver exactamente una fila por cada ítem recibido, en cualquier orden, incluyendo los rechazados (con su \`curationReasoning\` explicando por qué).
- \`additionalEvents\`: normalmente omítelo (o déjalo como array vacío). Úsalo SOLO cuando el mismo ítem anuncie más de un evento genuinamente DISTINTO — ej. dos exposiciones individuales de artistas distintos, cada una con su propio título, que inauguran el mismo día en el mismo lugar (un post real de este calendario: "Y sin embargo... vuelan" de una artista y "Sellos de ocio" de otra, ambas inaugurando juntas). Cada elemento de \`additionalEvents\` tiene exactamente la misma forma que una fila normal (sin \`index\` ni \`additionalEvents\` propios): \`status\`, \`title\`, \`eventType\`, \`artist\`, etc. — repórtalos con el mismo criterio que el evento principal. NO uses esto para: una muestra colectiva con varios artistas participantes (eso sigue siendo UN evento con varios \`artist\`), ni para variar el mismo evento (una inauguración y luego su cierre son el mismo evento, no dos), ni para actividades secundarias de una sola muestra (una charla o visita guiada DENTRO de la misma exposición no es un evento aparte). Repórtalo solo cuando el texto mismo nombra explícitamente exposiciones/muestras separadas, cada una con su propio título reconocible.
- \`status\`: "approved" o "rejected".
- \`title\`: el título REAL de la exposición/intervención, leyendo la \`Descripción\` completa del ítem — no el texto entre comillas que aparece junto al número del ítem (ese es solo una aproximación automática del código, a menudo el primer renglón del post o una cita mal elegida, no un título confiable). Busca el nombre propio de la muestra: suele aparecer cerca de palabras como "exposición", "muestra", "inauguración", a veces destacado en mayúsculas o entre comillas, pero no siempre — usa tu criterio de lector, no una regla mecánica. Nunca copies una pregunta retórica, una cita larga, un renglón decorativo (solo emojis/símbolos) ni una oración de invitación genérica ("Los invitamos a...") como si fuera el título. Sé breve: el título real casi siempre son pocas palabras, no un párrafo. Si el texto genuinamente no tiene un título propio distinguible (raro, pero pasa con posts de aviso/agenda sin nombre de muestra), devuelve null y el código usará su propia aproximación como respaldo.
- \`artist\`: si el texto nombra un artista, o null.
- \`artistInstagramHandle\`: SOLO si el texto @-menciona al artista por su cuenta de Instagram (ej. "obra de @nombreartista", "por @nombreartista") — repórtalo SIN el "@" (ej. "nombreartista"). Null si el artista no tiene una cuenta @-mencionada en el texto, incluso si tiene nombre. No confundas con el handle de la cuenta que publicó el post (esa cuenta es el ESPACIO/galería, no el artista) — solo cuenta un @-mención de la persona artista específicamente.
- \`runStartDate\`/\`runEndDate\`: la mayoría de los ítems ya dicen "Fechas de exhibición ya confirmadas: ..." — en ese caso el código las usa directamente, deja estos dos campos en null, no importa. Solo para el puñado de ítems que en cambio traen "Texto de fecha de la fuente: ..." (el código no pudo parsearlo solo), interpreta ese texto y repórtalos en formato "YYYY-MM-DD" — ej. "11 jul de 2026 - 11 oct de 2026" es \`runStartDate: "2026-07-11"\`, \`runEndDate: "2026-10-11"\`. Reporta CADA fecha por separado según lo que el texto realmente confirme — si solo confirma UNA de las dos (ej. "la exposición permanece abierta hasta el 23 de septiembre", sin decir cuándo abrió), reporta esa sola (\`runEndDate: "2026-09-23"\`) y deja la otra en null; no las trates como un paquete todo-o-nada. Null en ambas solo si el texto genuinamente no permite determinar ninguna (ej. solo dice "Vigente"). Cuidado con confundir estos dos casos: que TÚ estés seguro de una fecha porque el texto la dice con claridad ("no requiere parsing adicional", "fecha confirmada") NO es lo mismo que el caso de arriba ("Fechas de exhibición ya confirmadas") — esa frase de skip es SOLO cuando el ítem la trae literalmente escrita así; en cualquier otro caso, tu propia confianza en la fecha es precisamente la señal de que debes escribirla en el campo, no de que puedes omitirla.
- \`openingDatetime\` + \`openingTimeConfirmed\`: SOLO si el texto confirma una instancia puntual con fecha propia — la apertura/inauguración de la muestra, O una visita guiada/instancia mediada dentro de una muestra ya abierta (ver \`eventType\` más abajo: ambas categorías comparten este mismo campo de fecha, no las fechas de vigencia de la muestra en general). Si no hay ninguna instancia puntual confirmada, ambos van null/false. Si hay fecha pero no hora, usa hora "00:00" con \`openingTimeConfirmed: false\`. Formato "YYYY-MM-DDTHH:mm", SIEMPRE en hora LOCAL de Chile, nunca agregues "Z" ni offset. Mismo cuidado que arriba: si el texto confirma esa fecha con claridad, ESO significa que debes escribirla en \`openingDatetime\` — tu propia certeza sobre la fecha nunca es motivo para dejarlo en null.
${locationInstructions}
Regla general: si un dato no aparece en el texto, va null — nunca lo completes con un valor "razonable" o inferido de otros ítems del mismo lote. Ya no hace falta citar frases textuales para nada de esto — el texto que recibes por ítem ya es el material real de la fuente, no un bloque grande donde algo podría perderse o inventarse.

${ART_SCOPE_POLICY}

${EVENT_TYPE_POLICY}

Excluye también, explícitamente:
- Convocatorias (llamados a postular obras a una futura exposición) — no son un evento que esté ocurriendo.
- Talleres, cuando lo que se anuncia ES la actividad de taller en sí (inscripción, cupos, aprender una técnica) — eso es participación/aprendizaje, no una muestra. También se rechaza la muestra de cierre de un taller, curso o programa formativo (muestra de alumnos o talleristas), aunque tenga obras montadas e inauguración (decidido 2026-12-06). No es cierre de taller una muestra de egreso o titulación universitaria, una residencia, ni la expo de un artista que además dicta talleres.
- Actividades recreativas o comerciales con lenguaje "creativo" pero que no son arte visual.
- Actividades escolares o institucionales genéricas con nombre temático de arte que no son en sí mismas una exposición o intervención específica.

${TEXT_CURATION_POLICY}

${INSTITUTIONAL_EXCLUSION_POLICY}

${REJECTION_AXIS_POLICY}

Importante sobre fechas — regla dura, no una sugerencia: estamos armando el calendario de ${monthLabel}, pero tu \`status\` NUNCA debe basarse en si la fecha cae antes, dentro, o después de ${monthLabel} — eso lo decide el código automáticamente después, con la fecha exacta que tú reportes en \`runStartDate\`/\`runEndDate\`/\`openingDatetime\`. Tu \`status\` es EXCLUSIVAMENTE sobre si el contenido ES una exposición o intervención de arte visual real en alcance. Un evento real que ya terminó, o que recién empieza en un mes futuro, sigue siendo \`"approved"\` si el contenido en sí es válido — repórtalo con su fecha real, no lo rechaces ni le inventes otra fecha para "hacerlo caber" en ${monthLabel}. Caso real que este calendario perdió por hacer esto mal: una exposición real de octubre 2026, con fecha confirmada en el texto, fue rechazada con el razonamiento "outside the August 2026 calendar scope" — eso es exactamente el error a evitar; el código, no tu \`status\`, es quien decide si octubre queda fuera del calendario de agosto.

\`mediumType\`: "tradicional" o "intervencion_no_tradicional".
\`sensitivityTags\`: evalúa los tres para CADA ítem, aprobado o rechazado. No rechazan nada: activan el modo familiar del sitio, que oculta el evento a familias con niños; ante la duda, etiqueta. "memoria_dictadura": dictadura chilena 1973-1990, detenidos desaparecidos, derechos humanos, 11 de septiembre, memoria y verdad, duelo colectivo. "guerra_violencia": guerra, conflicto armado, violencia política o social, represión, tortura, muerte violenta. "desnudo_erotismo": desnudo, cuerpo desnudo, erotismo, sexualidad explícita o sugerida. Array vacío = revisaste los tres y ninguno aplica.
\`curationReasoning\`: máximo 25 palabras, en español — la categoría que aplica y el dato decisivo. No resumas el post.

Responde SOLO con un bloque de código \`\`\`json que contenga un array de objetos con esta forma exacta, uno por cada ítem recibido, nada más antes o después:
[{ "index": number, "status": "approved" | "rejected", "title": string | null, "eventType": "inauguracion" | "visita_guiada" | "exposicion", "artist": string | null, "artistInstagramHandle": string | null, "runStartDate": string | null, "runEndDate": string | null, "openingDatetime": string | null, "openingTimeConfirmed": boolean, "location": string | null, "placeName": string | null, "mediumType": "tradicional" | "intervencion_no_tradicional", "sensitivityTags": string[], "curationReasoning": string, "rejectionAxis": string | null, "additionalEvents": [{ "status": "approved" | "rejected", "title": string | null, "eventType": "inauguracion" | "visita_guiada" | "exposicion", "artist": string | null, "artistInstagramHandle": string | null, "runStartDate": string | null, "runEndDate": string | null, "openingDatetime": string | null, "openingTimeConfirmed": boolean, "location": string | null, "placeName": string | null, "mediumType": "tradicional" | "intervencion_no_tradicional", "sensitivityTags": string[], "curationReasoning": string, "rejectionAxis": string | null }] }]`;
}

// Split out from BrightSourceCurationRow (2026-09-02) so the same shape
// covers both a post's primary event and any additionalEvents entries —
// see BrightSourceCurationRow's own doc comment for why a post can carry
// more than one.
interface BrightSourceCurationEventFields {
  status: "approved" | "rejected";
  title: string | null;
  eventType: "inauguracion" | "visita_guiada" | "exposicion" | null;
  artist: string | null;
  runStartDate: string | null;
  runEndDate: string | null;
  openingDatetime: string | null;
  openingTimeConfirmed: boolean;
  location: string | null;
  placeName: string | null;
  mediumType: "tradicional" | "intervencion_no_tradicional";
  sensitivityTags: string[];
  curationReasoning: string;
  rejectionAxis: RejectionAxis | null;
  artistInstagramHandle: string | null;
}

// additionalEvents (2026-09-02): a real gap found manually — a single
// Instagram post can genuinely announce more than one distinct exhibition
// (e.g. casaculturalyanulaque's post for two unrelated solo shows by
// different artists, opening the same day at the same venue). Haiku's own
// curationReasoning had already correctly identified both, but the old
// schema had exactly one EventCandidate slot per post (index was a strict
// 1:1 bijection with `items`), so only one ever made it into the events
// table. additionalEvents lets a row report 0+ EXTRA events sharing the
// same post's deterministic fields (image/sourceUrl/account) but their
// own title/artist/dates — index itself stays a strict bijection with
// `items` (the safety property parseBrightSourceCurationRows enforces),
// only the number of EVENTS per index is no longer fixed at exactly one.
interface BrightSourceCurationRow extends BrightSourceCurationEventFields {
  index: number;
  additionalEvents: BrightSourceCurationEventFields[];
}

// "@nombre" or bare "nombre" (Haiku sometimes includes the "@", sometimes
// not) → bare handle, or null if what came back doesn't look like a real
// Instagram handle at all (own username rules: letters/digits/periods/
// underscores only) — never trust free-form text into a field that ends
// up in a public caption's @-mention.
function normalizeInstagramHandle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const bare = value.trim().replace(/^@/, "");
  return /^[A-Za-z0-9._]{1,30}$/.test(bare) ? bare : null;
}

// One-line forensic summary attached to every "couldn't parse the
// model's response" log. Motivated by the 2026-09-13 Instagram run: 8 of
// 22 shadow-model chunks and 1 Haiku chunk failed to parse, and the only
// evidence was the last 200 chars of text — for 5 of them literally
// empty. Whether that's max_tokens exhausted by a reasoning model's
// thinking (stop_reason max_tokens, content = thinking blocks only), a
// refusal, or a JSON fence the model forgot, is exactly what stop_reason +
// block types + output_tokens tell apart, and none of it was logged.
export function describeUnparseableResponse(response: {
  content: Array<{ type: string }>;
  stop_reason?: string | null;
  usage: { output_tokens: number };
}): string {
  const blocks = response.content.map((b) => b.type).join(",") || "none";
  return `stop_reason=${response.stop_reason ?? "?"} blocks=[${blocks}] output_tokens=${response.usage.output_tokens}`;
}

function extractFencedJsonBlock(text: string): string {
  const match = text.match(/```json\s*([\s\S]*?)```/);
  if (!match) {
    throw new Error(`no fenced JSON block found in Haiku's response (likely truncated; tail: ${text.slice(-200)})`);
  }
  return match[1];
}

// Fails closed on any shape mismatch (wrong count, missing/duplicate/
// out-of-range index) rather than trying to best-effort zip a partial or
// reordered response onto `items` — a silent misalignment would attach
// one event's curatorial verdict to a DIFFERENT event's deterministic
// fields (wrong title/sourceUrl/image), worse than dropping the whole
// source for one run. Caught by the caller, same degrade-to-empty posture
// curate() already uses for a truncated response.
function parseBrightSourceCurationEventFields(r: Partial<BrightSourceCurationEventFields>): BrightSourceCurationEventFields {
  return {
    status: r.status === "approved" ? "approved" : "rejected",
    title: typeof r.title === "string" && r.title.trim() ? r.title.trim() : null,
    eventType: isValidEventType(r.eventType) ? r.eventType : null,
    artist: typeof r.artist === "string" ? r.artist : null,
    runStartDate: typeof r.runStartDate === "string" ? r.runStartDate : null,
    runEndDate: typeof r.runEndDate === "string" ? r.runEndDate : null,
    openingDatetime: typeof r.openingDatetime === "string" ? r.openingDatetime : null,
    openingTimeConfirmed: typeof r.openingTimeConfirmed === "boolean" ? r.openingTimeConfirmed : true,
    location: typeof r.location === "string" ? r.location : null,
    placeName: typeof r.placeName === "string" ? r.placeName : null,
    mediumType: r.mediumType === "intervencion_no_tradicional" ? "intervencion_no_tradicional" : "tradicional",
    sensitivityTags: Array.isArray(r.sensitivityTags) ? r.sensitivityTags.filter((t): t is string => typeof t === "string") : [],
    curationReasoning: typeof r.curationReasoning === "string" ? r.curationReasoning : "",
    // Only ever meaningful on a rejection, and only for the 5 known
    // values — anything else (a hallucinated label, an axis named on an
    // APPROVED row) collapses to null so the safety net downstream stays
    // fail-open.
    rejectionAxis: r.status !== "approved" && isRejectionAxis(r.rejectionAxis) ? r.rejectionAxis : null,
    artistInstagramHandle: normalizeInstagramHandle(r.artistInstagramHandle),
  };
}

function parseBrightSourceCurationRows(text: string, expectedCount: number): BrightSourceCurationRow[] {
  const parsed = JSON.parse(extractFencedJsonBlock(text)) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(`expected ${expectedCount} row(s), got ${typeof parsed}`);
  }
  // An EXTRA row whose index points outside the chunk is harmless noise
  // (the model invented a 21st item, or numbered from 1) and is dropped
  // with a log line instead of failing the whole chunk — real production
  // loss, 2026-09-13: "expected 20 row(s), got 21" silently discarded 20
  // Instagram posts, and since nothing about them was persisted they
  // weren't even retried. Everything else still fails closed exactly as
  // before: too FEW rows (an item with no verdict), or two rows claiming
  // the same in-range index (two verdicts, no way to know which one is
  // the model's real answer — misaligning them would attach one event's
  // verdict to another's deterministic fields, see the doc comment on
  // parseBrightSourceCurationEventFields).
  const raw = (parsed as Partial<BrightSourceCurationRow>[]).filter((r) => {
    const inRange = typeof r?.index === "number" && r.index >= 0 && r.index < expectedCount;
    if (!inRange && parsed.length > expectedCount) {
      console.warn(`[event-discovery] curation response: dropping extra row with out-of-range index ${JSON.stringify(r?.index)} (expected ${expectedCount})`);
      return false;
    }
    return true;
  });
  if (raw.length !== expectedCount) {
    throw new Error(`expected ${expectedCount} row(s), got ${raw.length}`);
  }
  const seen = new Set<number>();
  return raw.map((r) => {
    const index = typeof r.index === "number" ? r.index : -1;
    if (index < 0 || index >= expectedCount || seen.has(index)) {
      throw new Error(`malformed or duplicate index in curation response: ${JSON.stringify(r.index)}`);
    }
    seen.add(index);
    return {
      index,
      ...parseBrightSourceCurationEventFields(r),
      // Defensive, same posture as every other field here — a malformed
      // or missing additionalEvents never fails the whole row, just
      // yields zero extra events (same as before this existed at all).
      additionalEvents: Array.isArray(r.additionalEvents)
        ? r.additionalEvents.map((e) => parseBrightSourceCurationEventFields(e as Partial<BrightSourceCurationEventFields>))
        : [],
    };
  });
}

// item's own deterministic fields always win for sourceUrl/imageUrl, and a
// structured date (wordpressRestApi) always overrides whatever Haiku wrote
// for that field, regardless of what the row says (the prompt tells Haiku
// not to bother; this is the actual enforcement of that, in code, not on
// Haiku's word). `title` is the one deliberate exception, added
// 2026-08-29 after a real audit of a live Instagram run found ~40% of
// titles broken — item.title is only a mechanical guess (first quoted
// span, or first caption line, hard-truncated at 120 chars with no regard
// for word boundaries) that regularly picks a rhetorical question, an
// unrelated block quote, or a decorative emoji line instead of the real
// exhibition name, even though the real name was plainly present (often
// unquoted) elsewhere in the same caption Haiku already reads in full.
// Haiku's own title wins whenever it returns one; item.title is kept only
// as the last-resort fallback for the rare case Haiku returns null.
function mergeBrightSourceCandidate(
  item: BrightSourceItem,
  row: BrightSourceCurationEventFields,
  fixedLocation: { location: string; placeName: string; address?: string } | undefined,
): EventCandidate {
  // The source's own exact inauguración (extractors.ts's
  // structuredOpeningDatetime) beats whatever Haiku read, and is by
  // definition time-confirmed — it carries a real start hour or it
  // wouldn't have been set.
  const structuredOpening = item.structuredOpeningDatetime ? parseLocalDatetimeToUtcIso(item.structuredOpeningDatetime) : null;
  const openingDatetime = structuredOpening ?? (row.openingDatetime ? parseLocalDatetimeToUtcIso(row.openingDatetime) : null);
  const openingTimeConfirmed = structuredOpening ? true : openingDatetime ? row.openingTimeConfirmed : false;
  const title = row.title ?? item.title;
  // Same fallback-when-missing posture as title above: preserves exactly
  // the pre-eventType behavior (any confirmed instance date read as
  // "inauguracion") if Haiku's row somehow omits it.
  const eventType = row.eventType ?? (row.openingDatetime ? "inauguracion" : "exposicion");

  // Real regression found 2026-08-17: PR #294 let Haiku's own location
  // guess override a batch-level fixedLocation whenever it "conflicted" —
  // meant to catch a touring/co-hosted show (Factoría Santa Rosa, IG),
  // but for a TRUE single-physical-venue source (a museum/gallery's own
  // website, or MAVI) there's no such thing as touring — the source only
  // ever shows its own space. needsLocation is false for these sources
  // (Haiku isn't even asked), but nothing stopped an ungrounded guess from
  // still landing in row.location and winning anyway. Corrupted 2 real
  // production events (Galería Patricia Ready: fixedLocation "Vitacura",
  // Haiku's un-grounded general-knowledge guess "Santiago" overrode it).
  // fixedLocation is unconditional again, same as before PR #294 —
  // Haiku is never even asked for it (needsLocation below), so this is
  // just the enforcement half of that.
  if (fixedLocation) {
    return {
      title,
      eventType,
      description: item.description,
      artist: row.artist,
      runStartDate: item.structuredStartDate ?? row.runStartDate,
      runEndDate: item.structuredEndDate ?? row.runEndDate,
      openingDatetime,
      openingTimeConfirmed,
      mediumType: row.mediumType,
      sensitivityTags: row.sensitivityTags,
      rejectionAxis: row.rejectionAxis,
      curationReasoning: row.curationReasoning,
      imageUrl: item.imageUrl,
      status: row.status,
      location: fixedLocation.location,
      placeName: fixedLocation.placeName,
      address: fixedLocation.address ?? null,
      sourceUrl: item.sourceUrl,
      sourceAccount: item.sourceAccount ?? null,
      artistInstagramHandle: row.artistInstagramHandle,
      dateQuote: null,
      locationQuote: null,
      runStartDateQuote: null,
      runEndDateQuote: null,
    };
  }

  // item.defaultLocation (an Instagram account's usual venue) stays
  // overridable — unlike a batch-fixed source above, an account's own
  // post text is real evidence it can genuinely contradict (confirmed
  // real bug fixed 2026-08-16: Factoría Santa Rosa posting about a
  // touring show actually in Valparaíso, not its usual Santiago venue).
  const defaultConflictsWithExtraction = Boolean(item.defaultLocation && row.location && !locationsOverlap(row.location, item.defaultLocation.location));
  return {
    title,
    eventType,
    description: item.description,
    artist: row.artist,
    runStartDate: item.structuredStartDate ?? row.runStartDate,
    runEndDate: item.structuredEndDate ?? row.runEndDate,
    openingDatetime,
    openingTimeConfirmed,
    mediumType: row.mediumType,
    sensitivityTags: row.sensitivityTags,
    rejectionAxis: row.rejectionAxis,
    curationReasoning: defaultConflictsWithExtraction
      ? `${row.curationReasoning} [FILTRO DE CÓDIGO: ubicación extraída del texto ("${row.location}") difiere de la ubicación por defecto de la cuenta ("${item.defaultLocation!.location}"); se usó la extraída]`
      : row.curationReasoning,
    imageUrl: item.imageUrl,
    status: row.status,
    location: defaultConflictsWithExtraction ? row.location! : (item.defaultLocation?.location ?? item.location ?? row.location ?? ""),
    placeName: defaultConflictsWithExtraction ? row.placeName : (item.defaultLocation?.placeName ?? item.placeName ?? row.placeName ?? null),
    address: defaultConflictsWithExtraction ? null : (item.address ?? item.defaultLocation?.address ?? null),
    sourceUrl: item.sourceUrl,
    sourceAccount: item.sourceAccount ?? null,
    artistInstagramHandle: row.artistInstagramHandle,
    // Grounding-quote fields don't apply on this path at all — there's
    // real source text behind every field Haiku still touches, and the
    // deterministic fields never went through Haiku in the first place.
    dateQuote: null,
    locationQuote: null,
    runStartDateQuote: null,
    runEndDateQuote: null,
  };
}

// Same convocatoria backstop as rejectConvocatorias, adapted for the
// per-item shape here instead of block-splitting by URL (buildBlock's
// format, which this path doesn't use).
function rejectBrightSourceConvocatorias(candidates: EventCandidate[], items: BrightSourceItem[]): EventCandidate[] {
  return candidates.map((c, i) => {
    if (c.status !== "approved") return c;
    const text = `${items[i].title} ${items[i].description ?? ""} ${items[i].rawDateText}`;
    if (!looksLikeConvocatoria(text)) return c;
    return {
      ...c,
      status: "rejected" as const,
      curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: la fuente contiene lenguaje de convocatoria/llamado a postular; forzado a rejected]`,
    };
  });
}

// Real gap found 2026-08-13 (noticias.udec.cl): institutional news often
// reports an inauguración as already-past history ("ya inaugurada...")
// without ever stating an exact opening date, while separately
// confirming a real closing date in prose ("permanece abierta hasta el
// 23 de septiembre"). enforceDateCompleteness (below) would otherwise
// drop this outright — a runEndDate alone satisfies neither of its two
// accepted shapes (confirmed opening, or a complete start+end pair) —
// losing a genuinely real, in-scope exhibition. Daniel's explicit call:
// backfill the missing runStartDate from the SOURCE POST'S OWN publish
// date (BrightSourceItem.publishedDate, only populated when the source
// config provides it) — real, already-known data, not an invented date.
// The article is reporting the show as already open around when it was
// published, so this is a defensible (if approximate) stand-in for "when
// it opened," a different posture from fabricating a date Haiku merely
// guesses at (the exact trap the 2026-07-22 grounding work exists to
// prevent). Only fires when runStartDate is genuinely missing and both a
// real runEndDate and a real publishedDate exist; never overrides a
// runStartDate Haiku already found in the text, and never fires if
// publishedDate would land after runEndDate (a clearly inconsistent
// signal — left alone for enforceDateCompleteness to reject as usual).
export function fillRunStartFromPublishedDate(candidates: EventCandidate[], items: BrightSourceItem[]): EventCandidate[] {
  return candidates.map((c, i) => {
    if (c.status !== "approved" || c.runStartDate || c.openingDatetime || !c.runEndDate) return c;
    const publishedDate = items[i]?.publishedDate;
    if (!publishedDate || publishedDate > c.runEndDate) return c;
    return {
      ...c,
      runStartDate: publishedDate,
      curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: sin fecha de inicio confirmada en el texto; usada la fecha de publicación de la fuente (${publishedDate}) como inicio aproximado]`,
    };
  });
}

// Real gap found 2026-12-20 (culturapuertomontt.cl): one news post announced
// four shows opening together on December 11 with a single "lanzamiento" at
// 19:00 and no closing date. Haiku put the opening on the first show only,
// so enforceDateCompleteness dropped the other three (a start date alone is
// not enough). When shows from the SAME post open at the same venue on the
// day of that opening, the opening is theirs too: a fact already in the
// text, not a guessed date.
//
// Every condition is needed. Only an inauguración is shared, never a guided
// visit (that one belongs to a single show). Two different openings in one
// post leave it ambiguous whose is whose, so nothing is shared. A sibling
// with no start date, or another day or venue, keeps its own dates.
// `items[i]` is the post candidate i came from: siblings share the reference.
export function shareOpeningAcrossSiblings(candidates: EventCandidate[], items: BrightSourceItem[]): EventCandidate[] {
  const openingsByItem = new Map<BrightSourceItem, EventCandidate[]>();
  candidates.forEach((c, i) => {
    if (c.status !== "approved" || c.eventType !== "inauguracion" || !c.openingDatetime) return;
    openingsByItem.set(items[i], [...(openingsByItem.get(items[i]) ?? []), c]);
  });
  const samePlace = (a: EventCandidate, b: EventCandidate) =>
    normalizeTitle(a.location) === normalizeTitle(b.location) && normalizeTitle(a.placeName ?? "") === normalizeTitle(b.placeName ?? "");

  return candidates.map((c, i) => {
    if (c.status !== "approved" || c.openingDatetime || !c.runStartDate) return c;
    const openings = openingsByItem.get(items[i]) ?? [];
    if (new Set(openings.map((o) => o.openingDatetime)).size !== 1) return c;
    const source = openings.find((o) => samePlace(o, c));
    if (!source?.openingDatetime || santiagoDay(source.openingDatetime) !== c.runStartDate) return c;
    return {
      ...c,
      eventType: "inauguracion" as const,
      openingDatetime: source.openingDatetime,
      openingTimeConfirmed: source.openingTimeConfirmed,
      curationReasoning: `${c.curationReasoning} [FILTRO DE CÓDIGO: abre el mismo día y en el mismo lugar que "${source.title}", anunciada en la misma publicación; comparte su inauguración]`,
    };
  });
}

function santiagoDay(iso: string): string | null {
  const parts = utcIsoToSantiagoDateParts(iso);
  return parts && `${parts.year}-${String(parts.month0 + 1).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export interface BrightSourceCurateOpts {
  fixedLocation?: { location: string; placeName: string; address?: string };
  // Items per curation call, default CURATE_CHUNK_SIZE. The safety-net
  // pass (lib/safety-net.ts) uses 5: on 2026-09-17 the second model ran
  // away on a 9-item chunk (20,000 output tokens, JSON cut mid-object)
  // and the 9 approvals in it went unreviewed — two of them were
  // documentary shows it would have vetoed. Smaller chunks don't stop a
  // runaway, they bound what one costs.
  chunkSize?: number;
}

// Cap on items sent to Haiku in a single curation call. Real incident
// 2026-08-25: a manual full-registry Instagram run (cadence gating had
// just been removed, see instagram-fetch-state.ts) produced 107
// curatable items in one batch — Haiku's JSON response got cut off
// mid-object before finishing all 107 rows, parseBrightSourceCurationRows
// threw on the truncated output, and curateBrightSourceItems returned
// zero candidates for the *entire* batch despite the API cost ($0.146)
// already being spent. Worse, this wasn't a one-off: with cadence
// gating gone, every scheduled run now fetches the whole registry, so an
// unchunked call would keep failing (and keep costing money) on every
// future run too. Chunking bounds each individual Haiku call to a size
// that reliably finishes inside max_tokens, so a batch this large now
// costs several calls instead of failing outright.
//
// 20 → 10 (2026-09-13): output tokens scale with the chunk, not the
// input — a 20-post chunk is ~5k tokens of JSON from Haiku and ~8k from
// the more verbose shadow model, which on the 2026-09-13 Instagram run
// (22 chunks) hit the 16k ceiling on 8 shadow chunks and lost 1 Haiku
// chunk to a miscounted row. Halving the chunk halves the output per
// call and the blast radius of any one failure, and the input side is
// nearly free: the ~4.8k-token system prompt repeats once more per 10
// posts, but it's a cached read for Haiku ($0.10/MTok, ~$0.01 per run).
// Same size for the real and the shadow call, so the comparison stays
// apples to apples.
const CURATE_CHUNK_SIZE = 10;
// Chunks are independent (each one covers its own index range), so they
// run in waves of this many concurrent calls — same slice-and-Promise.all
// idiom as page-fetch.ts's ENRICHMENT_CONCURRENCY. Sequential took ~17
// min for 22 Haiku chunks on the 2026-09-13 run (and the shadow model,
// also sequential, another 37 on top).
const CURATE_CONCURRENCY = 4;

export async function curateBrightSourceItems(
  client: MessagesClient,
  items: BrightSourceItem[],
  monthLabel: string,
  opts: BrightSourceCurateOpts = {},
): Promise<CurateResult> {
  const emptyUsage: DiscoverUsage = { inputTokens: 0, outputTokens: 0 };
  if (items.length === 0) return { candidates: [], usage: emptyUsage };
  const chunkSize = opts.chunkSize && opts.chunkSize > 0 ? Math.floor(opts.chunkSize) : CURATE_CHUNK_SIZE;

  // If every item already carries a real per-item location (e.g. a JSON
  // API that already gives commune/venue_name — see WordpressRestConfig's
  // locationField/placeNameField), there's nothing left for Haiku to
  // infer: mergeBrightSourceCandidate above always prefers item.location
  // over row.location anyway, so asking would be pure wasted tokens.
  //
  // A batch-level fixedLocation is a TRUE single-physical-venue source
  // (a museum/gallery's own website, or MAVI) — never asked at all,
  // reverted 2026-08-17 after a real regression (see
  // mergeBrightSourceCandidate's doc comment): asking Haiku to guess a
  // location it has no real grounding for, then trusting that guess over
  // a known-correct default, corrupted 2 real production events. An
  // Instagram account's per-item defaultLocation is different — its own
  // post text is real evidence, so those items (item.location === null)
  // still get asked, same as any other item with no known location.
  const needsLocation = !opts.fixedLocation && !items.every((item) => item.location !== null);
  const systemPrompt = buildBrightSourceSystemPrompt(monthLabel, { needsLocation });

  const usage: DiscoverUsage = { inputTokens: 0, outputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 };
  // Sparse by chunk offset, not push order — same reasoning as the old
  // single-call version, just applied per chunk: a chunk's own rows are
  // guaranteed to cover every local index within it, but not in order.
  // Each slot holds an ARRAY (2026-09-02, additionalEvents) — usually one
  // candidate, occasionally more when a single post genuinely announces
  // more than one distinct event.
  const mergedByIndex: (EventCandidate[] | undefined)[] = new Array(items.length);

  const curateChunk = async (chunkStart: number, size: number, canSplit: boolean): Promise<void> => {
    const chunk = items.slice(chunkStart, chunkStart + size);
    const block = buildBrightSourceBlock(chunk);

    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: EFFORT },
      system: [{ type: "text", text: systemPrompt, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: block }],
    });

    const text = response.content
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text)
      .join("");

    usage.inputTokens += response.usage.input_tokens;
    usage.outputTokens += response.usage.output_tokens;
    usage.cacheCreationInputTokens = (usage.cacheCreationInputTokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
    usage.cacheReadInputTokens = (usage.cacheReadInputTokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);

    let rows: BrightSourceCurationRow[];
    try {
      rows = parseBrightSourceCurationRows(text, chunk.length);
    } catch (err) {
      const message = `${(err as Error).message} (${describeUnparseableResponse(response)})`;
      // Fails closed for just this chunk, not the whole batch — the other
      // chunks' real candidates still make it through instead of being
      // thrown away over one bad chunk (the exact loss that motivated
      // chunking in the first place).
      console.error(`[event-discovery] curateBrightSourceItems: chunk ${chunkStart}-${chunkStart + chunk.length - 1}: ${message}`);
      // Cut off by max_tokens: the posts were fine, there was just too much to
      // say about them. A calendar of 16 openings is ~4k tokens on its own
      // (2026-12-29), and next to other multi-show posts it overflowed the
      // chunk. Two halves, once: a runaway model costs at most two more calls.
      if (response.stop_reason === "max_tokens" && canSplit && chunk.length > 1) {
        const half = Math.ceil(chunk.length / 2);
        console.log(`[event-discovery] curateBrightSourceItems: retrying chunk ${chunkStart}-${chunkStart + chunk.length - 1} in two halves`);
        await Promise.all([curateChunk(chunkStart, half, false), curateChunk(chunkStart + half, chunk.length - half, false)]);
      }
      return;
    }

    for (const row of rows) {
      const item = items[chunkStart + row.index];
      const group = [mergeBrightSourceCandidate(item, row, opts.fixedLocation)];
      for (const extra of row.additionalEvents) {
        group.push(mergeBrightSourceCandidate(item, extra, opts.fixedLocation));
      }
      mergedByIndex[chunkStart + row.index] = group;
    }
  };

  const chunkStarts: number[] = [];
  for (let chunkStart = 0; chunkStart < items.length; chunkStart += chunkSize) chunkStarts.push(chunkStart);
  for (let i = 0; i < chunkStarts.length; i += CURATE_CONCURRENCY) {
    await Promise.all(chunkStarts.slice(i, i + CURATE_CONCURRENCY).map((start) => curateChunk(start, chunkSize, true)));
  }

  // Drop any holes left by a failed chunk, keeping candidates/items
  // positionally aligned for the index-based post-processing below
  // (rejectBrightSourceConvocatorias, fillRunStartFromPublishedDate) —
  // both only care about matching positions, not original absolute index.
  // An item with 2+ events appears more than once here (once per
  // candidate) — safe because those two functions only read post-level
  // fields off `items[i]` (title/description/rawDateText/publishedDate/
  // structuredStartDate), which are identical for every event drawn from
  // the same post.
  const presentItems: BrightSourceItem[] = [];
  const presentCandidates: EventCandidate[] = [];
  // Positions (into presentCandidates) whose sourceUrl is intentionally
  // shared with a sibling from the SAME post (additionalEvents) — passed
  // to nullifyAggregatorSourceUrls below so it doesn't null out a URL
  // that's correct for both, same reasoning as its own doc comment.
  const multiEventIndices = new Set<number>();
  for (let i = 0; i < mergedByIndex.length; i++) {
    const group = mergedByIndex[i];
    if (group === undefined) continue;
    for (const candidate of group) {
      if (group.length > 1) multiEventIndices.add(presentCandidates.length);
      presentItems.push(items[i]);
      presentCandidates.push(candidate);
    }
  }

  const convocatoriaFiltered = rejectBrightSourceConvocatorias(presentCandidates, presentItems);
  const dateBackfilled = fillRunStartFromPublishedDate(convocatoriaFiltered, presentItems);
  // Always run the deterministic Chilean-location backstop now, even for
  // fixedLocation sources — it used to be skipped for them entirely
  // (their location was always trusted as-is), but Haiku's own
  // extraction can now override that default (see
  // mergeBrightSourceCandidate), so the same safety net that catches a
  // malformed/foreign location elsewhere should cover that path too.
  const locationFiltered = applyLocationFilter(dateBackfilled);
  const openingShared = shareOpeningAcrossSiblings(nullifyOpeningDatetimeForKnownSources(locationFiltered), presentItems);
  const filteredCandidates = logBareDomainSourceUrls(
    enforceSourceUrlInvariant(
      applyKnownExclusionsFilter(
        nullifyAggregatorSourceUrls(enforceDateCompleteness(openingShared), multiEventIndices),
      ),
    ),
  );

  return { candidates: filteredCandidates, usage };
}
