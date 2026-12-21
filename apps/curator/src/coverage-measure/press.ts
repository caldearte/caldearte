import { decodeHtmlEntities } from "../event-discovery/extractors.js";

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

export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function stripHtml(html: string): string {
  return decodeHtmlEntities(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

// WordPress's search is loose ("exposición a la radiación"). An article with
// none of these words isn't about an art show, so it isn't sent to Haiku.
const ART_WORDS = /artista|galer[ií]a|museo|pintur|fotogr[aá]f|escultur|grabado|mural|instalaci[oó]n|artes visuales|acuarela|textil/i;

// One outlet's posts mentioning "exposición" published between `after` and
// `before` (exclusive). Pages until a short page or a 400 (WordPress's
// answer past the last page). A failing outlet returns what it had so far:
// one dead newspaper must not lose the whole measurement.
export async function fetchPressPosts(host: string, after: string, before: string, fetchImpl: FetchLike = fetch, retryWaitMs = RETRY_WAIT_MS): Promise<{ posts: PressPost[]; error: string | null }> {
  const posts: PressPost[] = [];
  let retried = false;
  // A 5xx or a dropped connection gets one second chance per outlet (two of
  // 21 answered a passing 520 on the first real run).
  const retry = async () => {
    if (retried) return false;
    retried = true;
    await new Promise((resolve) => setTimeout(resolve, retryWaitMs));
    return true;
  };
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url =
      `https://${host}/wp-json/wp/v2/posts?search=${encodeURIComponent("exposición")}` +
      `&after=${after}T00:00:00&before=${before}T00:00:00&per_page=${PER_PAGE}&page=${page}&_fields=date,title,link,content`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, { signal: controller.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; CaldearteBot/1.0)" } });
      if (res.status >= 500 && (await retry())) {
        page--;
        continue;
      }
      if (!res.ok) return { posts, error: page > 1 && res.status === 400 ? null : `HTTP ${res.status}` };
      const body = await res.json();
      if (!Array.isArray(body)) return { posts, error: "respuesta inesperada" };
      for (const p of body as Array<Record<string, any>>) {
        const post: PressPost = {
          host,
          link: String(p.link ?? ""),
          date: String(p.date ?? "").slice(0, 10),
          title: stripHtml(String(p.title?.rendered ?? "")),
          text: stripHtml(String(p.content?.rendered ?? "")).slice(0, MAX_TEXT_CHARS),
        };
        if (ART_WORDS.test(`${post.title} ${post.text}`)) posts.push(post);
      }
      if (body.length < PER_PAGE) return { posts, error: null };
    } catch (err) {
      if (await retry()) {
        page--;
        continue;
      }
      return { posts, error: (err as Error).name === "AbortError" ? "sin respuesta a tiempo" : (err as Error).message };
    } finally {
      clearTimeout(timeout);
    }
  }
  return { posts, error: null };
}
