// Maps an Apify Instagram post to the shared BrightSourceItem shape
// (event-discovery/extractors.ts) so curateBrightSourceItems (discover.ts)
// can judge it with the exact same scope/date criteria as every other
// bright source, no new prompt needed.
import { truncateSafely, type BrightSourceItem } from "../event-discovery/extractors.js";
import { isVideoCoverFrameUrl, type ApifyInstagramPost } from "./apify-instagram.js";
import type { InstagramAccountConfig } from "./instagram-accounts.js";
import { toPlainLatin } from "./plain-text.js";
import { CATEGORY_EXCLUSIONS } from "./instagram-category-exclusions.js";

const TITLE_MAX_LENGTH = 120;

// Real bug found 2026-08-23, auditing production data: a caption's first
// substantive line is very often a full invitation sentence ("Los
// invitamos este 20 de Agosto... a la Performace 'VILO: el peso del
// fragmento' del artista..."), not the exhibition's actual name — the
// real name almost always appears quoted somewhere in the caption
// instead. Scans for the EARLIEST quoted span across the quote styles
// actually seen in these captions (straight/curly double quotes,
// guillemets, curly single quotes) and uses its contents as the title
// when found. Does not cover every case (some captions state the real
// title unquoted, e.g. "la exposición Hiperia de la artista..." — left
// to the first-substantive-line fallback below, same accepted
// imperfection as before).
// Real bug found 2026-08-28 (antennaorg): some accounts run a recurring
// weekly-roundup column ("Viernes de Antenna Recomienda") whose own fixed
// label is the FIRST quoted phrase in the caption, ahead of the actual
// exhibition title quoted further down ("La deriva de una línea y otros
// vértigos"). A day-of-week + "de" label is never a real exhibition title,
// so it's skipped in favor of the next quoted span.
const DAY_ROUNDUP_LABEL_PATTERN = /^(lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado|domingo) de /i;

function extractQuotedTitle(caption: string): string | null {
  const quotePairs: [string, string][] = [
    ["“", "”"],
    ["«", "»"],
    ["‘", "’"],
    ['"', '"'],
  ];
  const candidates: { index: number; text: string }[] = [];
  for (const [open, close] of quotePairs) {
    let searchFrom = 0;
    while (true) {
      const openIndex = caption.indexOf(open, searchFrom);
      if (openIndex === -1) break;
      const closeIndex = caption.indexOf(close, openIndex + open.length);
      if (closeIndex === -1) break;
      const inner = caption.slice(openIndex + open.length, closeIndex).trim();
      if (/[\p{L}\p{N}]/u.test(inner)) {
        candidates.push({ index: openIndex, text: inner });
      }
      searchFrom = closeIndex + close.length;
    }
  }
  candidates.sort((a, b) => a.index - b.index);
  const realTitle = candidates.find((c) => !DAY_ROUNDUP_LABEL_PATTERN.test(c.text));
  return (realTitle ?? candidates[0])?.text ?? null;
}

// Pre-Haiku deterministic filter, added 2026-08-24 after reviewing real
// rejected_candidates reasons for the instagram pipeline — two patterns
// stood out as safe to catch before spending an Anthropic call:
//
// 1. A caption too thin to possibly describe a real event ("Ítem es solo
//    un handle de redes sociales sin información de evento" — a real
//    rejection reason seen in production). MIN_CAPTION_LENGTH mirrors
//    selection.ts's MIN_DESCRIPTION_LENGTH bar for the same reason: below
//    this there's essentially no chance of a date+location+event.
// 2. "Lanzamiento de libro"/"presentación de publicación" — book-launch
//    announcements, seen twice in real rejections, always rejected, never
//    approved: unambiguous phrasing, unlike "taller" or "concierto" (both
//    appear inside otherwise-valid exhibition posts as a side detail, or
//    as part of a real venue's own name like @wall.galeriataller — too
//    risky to keyword-filter blind).
const MIN_CAPTION_LENGTH = 30;
const BOOK_LAUNCH_PATTERN = /lanzamiento de (un )?libro|presentaci[oó]n de (la )?publicaci[oó]n|presentaci[oó]n de libro/i;

// Pre-Haiku deterministic filter, added 2026-10-02 — measured against the
// FULL Instagram history available (45 days, 2,927 candidates, every
// run), not a sample: every category below had ZERO real inserted events
// among the words it matches, in either title or curationReasoning.
// Deliberately excludes "taller"/"concierto"/"conversatorio"/"teatro"/
// "danza"/"circo"/"feria" — those DID cost real events in the same
// measurement (22 of them, 10% of everything Instagram published in the
// window: a real exhibition literally named "Materia Prima" from "Taller
// Barros de Pomaire", a circus-arts creation-process showcase correctly
// distinguished from a conventional circus show, etc.) — each one is a
// word that genuinely appears inside valid exhibition captions as a side
// detail or part of a venue's own name, same reasoning as
// BOOK_LAUNCH_PATTERN staying narrow. "charla" is excluded too even
// though it measured zero losses on its own: it's a close synonym of
// "conversatorio", which didn't.
const OUT_OF_SCOPE_CATEGORY_PATTERN =
  /\bpodcast\b|\bobituario\b|\bcondolencias\b|\bt[ií]tere(s)?\b|\b[oó]pera\b|\bsalud p[uú]blica\b|\bfuneral(es)?\b|\bvelatorio\b|\bmisa\b|\brecordatorio\b|\brecital(es)?\b|\blanzamiento\b/i;

export function isCaptionWorthCurating(caption: string | null): boolean {
  if (!caption || caption.trim().length < MIN_CAPTION_LENGTH) return false;
  if (BOOK_LAUNCH_PATTERN.test(caption)) return false;
  if (OUT_OF_SCOPE_CATEGORY_PATTERN.test(caption)) return false;
  return true;
}

// Fase 3 del plan de exclusión por cuenta×categoría (2026-10-02) —
// instagram-category-exclusions.ts documents the evidence behind each
// entry. Built as account -> categories (not category -> accounts)
// because the lookup at curation time is always "does THIS account have
// any excluded category", once per item.
const EXCLUDED_CATEGORIES_BY_ACCOUNT: ReadonlyMap<string, readonly string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const { account, category } of CATEGORY_EXCLUSIONS) {
    const categories = map.get(account);
    if (categories) categories.push(category);
    else map.set(account, [category]);
  }
  return map;
})();

// Venues whose own name contains one of their excluded categories. Real bug
// (found 2026-12-20): "Teatro Municipal de Chillán" signs nearly every
// caption with its name, so the "teatro" exclusion dropped all 109 posts it
// matched since October, two real exhibitions among them ("Visibilizar la
// flora y fauna en la Región de Ñuble", "Mil Colores de Mujer"). The name is
// removed before matching; "teatro" anywhere else still excludes the post.
// museotaller is NOT here on purpose: its matches were checked and are
// really workshops.
const OWN_NAME_BY_ACCOUNT: ReadonlyMap<string, RegExp> = new Map([
  ["teatromunicipalchillanoficial", /teatro\s*municipal/gi],
]);

// Returns the matched category (for the audit trail) when this specific
// account is excluded for a category the caption mentions, or null
// otherwise. Deliberately per-account, not a blind keyword filter like
// OUT_OF_SCOPE_CATEGORY_PATTERN above — see instagram-category-
// exclusions.ts's own doc comment: a category word like "taller" or
// "concierto" is only safe to filter for the SPECIFIC accounts measured
// to have zero real events in that category, never universally (the same
// word appears inside genuine exhibition captions often enough that a
// blind filter would cost real events — see OUT_OF_SCOPE_CATEGORY_PATTERN's
// own doc comment for the measured numbers).
export function matchExcludedCategory(account: string, caption: string | null): string | null {
  if (!caption) return null;
  const categories = EXCLUDED_CATEGORIES_BY_ACCOUNT.get(account);
  if (!categories) return null;
  const ownName = OWN_NAME_BY_ACCOUNT.get(account);
  const text = ownName ? caption.replace(ownName, " ") : caption;
  const lower = text.toLowerCase();
  return categories.find((category) => lower.includes(category)) ?? null;
}

export function toBrightSourceItem(post: ApifyInstagramPost, account: InstagramAccountConfig): BrightSourceItem {
  const caption = post.caption ?? "";
  // Instagram has no "title" field — derived from the caption. Imperfect,
  // but Haiku still sees the FULL caption via description/rawDateText
  // below, so an approximate title hides nothing from it — same kind of
  // imperfection already accepted for other sources with no clean title
  // in the source itself (Aninat, Estación Mapocho). truncateSafely, not
  // a raw .slice() — see its own doc comment (a real crash, found via
  // mugupla's emoji-dense captions).
  //
  // Real bug found 2026-08-14 (institutodearte.pucv): every one of its
  // captions opens with a lone "•" as a decorative first line before the
  // real title — a plain "first line" pick made EVERY post's title
  // literally "•", which (a) is useless in the UI and (b) caused a false
  // title-exact-match dedup collision between two genuinely different
  // real exhibitions (Hiperia and Cómo ordenar un miedo), silently
  // dropping one. Skipping decoration-only lines (no letter/digit at
  // all — bullets, dashes, emoji-only lines) fixes both.
  const lines = caption.split("\n").map((line) => line.trim());
  const firstSubstantiveLine = lines.find((line) => /[\p{L}\p{N}]/u.test(line));
  // toPlainLatin — real bug, found 2026-09-01: a venue's caption using
  // Unicode "styled text" (𝗕𝗼𝗹𝗱, 𝘐𝘵𝘢𝘭𝘪𝘤, from a third-party "fancy font"
  // generator, not real accented characters) got captured verbatim into
  // the title, and rendered as blank tofu boxes in the automated Instagram
  // flyer — Satori/next-og's loaded fonts have no glyphs for that Unicode
  // block. The website itself never showed this (browser system-font
  // fallback covers it), which is why it went unnoticed until then. Only
  // applied here, not to the full caption/description — Haiku sees the
  // raw caption for its own extraction regardless.
  const title = toPlainLatin(truncateSafely(extractQuotedTitle(caption) || firstSubstantiveLine || account.username, TITLE_MAX_LENGTH));

  // Real incident, 2026-09-23 (espaciovilches, "Apariciones") — see
  // isVideoCoverFrameUrl's own doc comment in apify-instagram.ts. A
  // carousel's own displayUrl, when it's an auto-generated video cover
  // frame, is a gamble at curation time: better to publish no image than
  // risk an unrelated photo from a different post on the same account.
  const imageUrl = post.mediaType === "Sidecar" && post.displayUrl && isVideoCoverFrameUrl(post.displayUrl) ? null : post.displayUrl;

  return {
    title,
    sourceUrl: post.url,
    imageUrl,
    description: caption || null,
    locationHint: null,
    // No structured date exists — the real event date, if any, lives
    // somewhere in the caption's free text, same posture as
    // aninatgaleria.org/centex.cultura.gob.cl/estacionmapocho.cl: Haiku
    // interprets it from rawDateText.
    rawDateText: caption,
    structuredStartDate: null,
    structuredEndDate: null,
    // Real gap found 2026-08-14 (factor__f's "Formas de habitar la
    // materia se despide" post — a real closing date confirmed in prose,
    // "hasta el 9 de agosto", but no opening date anywhere in the text,
    // the exact same shape found for noticias.udec.cl). The post's own
    // publish timestamp is real, already-known data — same backfill
    // mechanism (discover.ts's fillRunStartFromPublishedDate), just fed
    // from Instagram's own timestamp instead of a WordPress date field.
    publishedDate: post.timestamp.slice(0, 10),
    // Not baked into `location` directly — an account's fixedLocation is
    // an ASSUMPTION (this account usually posts about its own venue), not
    // certain per-item data, and a touring/co-hosted show can contradict
    // it (real bug found 2026-08-16, Factoría Santa Rosa/Valparaíso — see
    // extractors.ts's BrightSourceItem.defaultLocation doc comment).
    // Passed as defaultLocation instead, so discover.ts's
    // mergeBrightSourceCandidate can let Haiku's own in-text extraction
    // override it when the post's own text clearly says otherwise.
    location: null,
    placeName: null,
    defaultLocation: account.fixedLocation ?? null,
    // Real gap found 2026-08-15 building the admin analytics dashboard:
    // a post's own permalink never embeds which tracked account posted
    // it, so this is the only place that real information exists at
    // all — captured here so it can flow through to events/
    // rejected_candidates/out_of_scope_signals instead of being lost.
    sourceAccount: account.username,
  };
}

// Which registered account a fetched post belongs to. A collaborative
// post lives on every co-author's profile, and what matters for curation
// is that a REGISTERED account chose to publish it on its own feed — not
// who Instagram lists as the primary author. Order: the requested
// profile if the actor ever reports it (inputUsername — it doesn't
// today, see ApifyInstagramPost), then the author, then the first
// registered co-author in registry order (coauthorUsernames — the field
// the actor actually fills; see the 30%-of-a-run loss documented there).
// Returns null when none matches a registered account, which the caller
// logs and skips as it always did.
export function resolveAccountForPost(
  post: Pick<ApifyInstagramPost, "ownerUsername" | "inputUsername" | "coauthorUsernames">,
  accountByUsername: ReadonlyMap<string, InstagramAccountConfig>,
): InstagramAccountConfig | null {
  if (post.inputUsername) {
    const byInput = accountByUsername.get(post.inputUsername);
    if (byInput) return byInput;
  }
  const byOwner = accountByUsername.get(post.ownerUsername) ?? accountByUsername.get(post.ownerUsername.toLowerCase());
  if (byOwner) return byOwner;
  for (const account of accountByUsername.values()) {
    if (post.coauthorUsernames.includes(account.username.toLowerCase())) return account;
  }
  return null;
}

// A collab post between TWO registered accounts is fetched once per
// account, so the same post URL reaches curation twice. Haiku then gives
// the two copies slightly different titles, and downstream
// nullifyAggregatorSourceUrls (discover.ts) reads "2+ approved candidates,
// same URL, different titles" as an aggregator-page collision and nulls
// the URL — after which enforceSourceUrlInvariant rejects every copy, and
// because rejected_candidates is keyed by source_url the loss is never
// recorded either, so the exact same post is re-fetched and re-lost on
// every following run. Real case, 2026-09-13: the Los Ríos Territorio
// Visual festival, co-posted by galeriabarriosbajos and replica.galeria
// (both registered), rejected 3 times with "sin sourceUrl viola el
// invariante". First occurrence wins (registry order) — the account only
// matters for defaultLocation, and co-authors of one post share a venue.
export function dedupeItemsBySourceUrl<T extends { sourceUrl: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.sourceUrl)) return false;
    seen.add(item.sourceUrl);
    return true;
  });
}
