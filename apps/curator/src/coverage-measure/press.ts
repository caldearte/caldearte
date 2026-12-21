import { decodeHtmlEntities } from "../event-discovery/extractors.js";
import type { PressSource } from "./press-sources.js";

export interface PressPost {
  host: string;
  link: string;
  date: string; // YYYY-MM-DD, publish date
  title: string;
  text: string;
}

const PER_PAGE = 40;
// g5noticias.cl fills more than 6 pages a month; newest first, so a low cap
// silently drops the start of the month.
const MAX_PAGES = 20;
const RETRY_WAIT_MS = 5_000;
const FETCH_TIMEOUT_MS = 30_000;
// Enough to carry the opening date and venue, which these articles put in
// the first paragraphs; the rest is quotes and biography.
const MAX_TEXT_CHARS = 3_500;

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal; headers: Record<string, string> },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

// The sites' search is loose ("exposición a la radiación"). An article with
// none of these words isn't about an art show, so it isn't sent to Haiku.
const ART_WORDS = /artista|galer[ií]a|museo|pintur|fotogr[aá]f|escultur|grabado|mural|instalaci[oó]n|artes visuales|acuarela|textil/i;

const INSTAGRAM_LINK = /<a[^>]+href=["']https?:\/\/(?:www\.)?instagram\.com\/([\w.]+)\/?(?:\?[^"']*)?["'][^>]*>/gi;

// Instagram profile links survive as "(instagram: @cuenta)": a venue's
// account is the lead we want for a new source, and it lives in the href.
export function stripHtml(html: string): string {
  const withHandles = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(INSTAGRAM_LINK, " (instagram: @$1) ");
  return decodeHtmlEntities(withHandles.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function clip(text: string): string {
  if (text.length <= MAX_TEXT_CHARS) return text;
  const tail = [...text.slice(MAX_TEXT_CHARS).matchAll(/\(instagram: @[\w.]+\)/g)].slice(0, 5).map((m) => m[0]);
  return [text.slice(0, MAX_TEXT_CHARS), ...tail].join(" ");
}

interface Page {
  posts: PressPost[];
  last: boolean;
}

function toPost(host: string, raw: { title: string; link: string; date: string; content: string }): PressPost {
  return { host, link: raw.link, date: raw.date, title: stripHtml(raw.title), text: clip(stripHtml(raw.content)) };
}

export function parseApiPage(host: string, body: string): Page {
  const rows: unknown = JSON.parse(body);
  if (!Array.isArray(rows)) throw new Error("respuesta inesperada");
  const posts = (rows as Array<Record<string, any>>).map((p) =>
    toPost(host, {
      title: String(p.title?.rendered ?? ""),
      link: String(p.link ?? ""),
      date: String(p.date ?? "").slice(0, 10),
      content: String(p.content?.rendered ?? ""),
    }),
  );
  return { posts, last: rows.length < PER_PAGE };
}

export function parseRssPage(host: string, body: string, after: string): Page {
  if (!/<rss/i.test(body)) throw new Error("respuesta inesperada");
  const tag = (item: string, name: string) =>
    (new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "i").exec(item)?.[1] ?? "").replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").trim();
  const posts = [...body.matchAll(/<item>([\s\S]*?)<\/item>/gi)].flatMap(([, item]) => {
    const published = Date.parse(tag(item, "pubDate"));
    if (Number.isNaN(published)) return [];
    const date = new Date(published).toISOString().slice(0, 10);
    return [toPost(host, { title: tag(item, "title"), link: tag(item, "link"), date, content: tag(item, "content:encoded") || tag(item, "description") })];
  });
  return { posts, last: posts.length === 0 || posts.some((p) => p.date < after) };
}

function pageUrl({ host, via }: PressSource, after: string, before: string, page: number): string {
  const search = encodeURIComponent("exposición");
  if (via === "rss") return `https://${host}/?s=${search}&feed=rss2&paged=${page}`;
  return (
    `https://${host}/wp-json/wp/v2/posts?search=${search}&after=${after}T00:00:00&before=${before}T00:00:00` +
    `&per_page=${PER_PAGE}&page=${page}&_fields=date,title,link,content`
  );
}

// One outlet's art articles published between `after` and `before`
// (exclusive). A failing outlet returns what it had so far: one dead
// newspaper must not lose the whole measurement.
export async function fetchPressPosts(
  source: PressSource,
  after: string,
  before: string,
  fetchImpl: FetchLike = fetch,
  retryWaitMs = RETRY_WAIT_MS,
): Promise<{ posts: PressPost[]; error: string | null }> {
  const posts: PressPost[] = [];
  let retried = false;
  // A 5xx or a dropped connection gets one second chance per outlet.
  const retry = async () => {
    if (retried) return false;
    retried = true;
    await new Promise((resolve) => setTimeout(resolve, retryWaitMs));
    return true;
  };
  for (let page = 1; page <= MAX_PAGES; page++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetchImpl(pageUrl(source, after, before, page), {
        signal: controller.signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; CaldearteBot/1.0)" },
      });
      if (res.status >= 500 && (await retry())) {
        page--;
        continue;
      }
      // WordPress answers 400 (API) or 404 (feed) past the last page.
      if (!res.ok) return { posts, error: page > 1 && res.status < 500 ? null : `HTTP ${res.status}` };
      const body = await res.text();
      const parsed = source.via === "api" ? parseApiPage(source.host, body) : parseRssPage(source.host, body, after);
      posts.push(...parsed.posts.filter((p) => p.date >= after && p.date < before && ART_WORDS.test(`${p.title} ${p.text}`)));
      if (parsed.last) return { posts, error: null };
    } catch (err) {
      if (await retry()) {
        page--;
        continue;
      }
      return { posts, error: (err as Error).name === "AbortError" ? "sin respuesta a tiempo" : (err as Error).message.slice(0, 80) };
    } finally {
      clearTimeout(timeout);
    }
  }
  return { posts, error: null };
}
