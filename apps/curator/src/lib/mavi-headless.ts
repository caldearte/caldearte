// MAVI UC's own exhibition listing (mavi.uc.cl/exposiciones-actuales/) is a
// client-rendered Next.js app whose data comes from a Strapi API
// (api.agenda.uc.cl) that returns 403 Forbidden to a plain fetch()
// (confirmed via curl, with and without browser-like headers) — the only
// way to read it is from inside a real browser session. Rather than
// scraping the rendered DOM, this intercepts the actual JSON response the
// page itself receives: richer and far more robust than regex over
// rendered HTML, and confirmed (2026-07-20, real probe against the live
// API) to already include everything needed — title, a full prose
// description with real exhibition dates, a direct S3 image URL, and the
// slug to build a real per-event uc.cl/agenda/actividad/<slug> URL.
//
// The API's own `dates`/`datesBuilder`/`nextDate` fields are the museum's
// regular VISITING HOURS (open Tue-Sun, same shape every week), never an
// inauguración — this is exactly what got misread as an opening-night
// time in production before (see docs/region-discovery.md's 2026-07-20
// manual-review section). Deliberately not surfaced here at all; real
// exhibition dates live in the prose `content` field instead, same as any
// other source Haiku already curates correctly.
import { chromium } from "playwright";

const MAVI_LISTING_URL = "https://mavi.uc.cl/exposiciones-actuales/";
const MAVI_API_URL_FRAGMENT = "api.agenda.uc.cl/api/activities";

interface StrapiActivity {
  title: string;
  slug: string;
  content: string;
  mainImage?: { url: string } | null;
  place?: { name: string } | null;
}

interface StrapiActivitiesResponse {
  data: StrapiActivity[];
}

export interface MaviActivity {
  title: string;
  content: string;
  detailUrl: string;
  imageUrl: string | null;
  placeName: string | null;
}

// Pure and separately exported so it's unit-testable against a captured
// real response shape without launching a browser.
export function parseMaviActivities(json: StrapiActivitiesResponse): MaviActivity[] {
  return json.data.map((item) => ({
    title: item.title,
    content: item.content,
    detailUrl: `https://www.uc.cl/agenda/actividad/${item.slug}`,
    imageUrl: item.mainImage?.url ?? null,
    placeName: item.place?.name ?? null,
  }));
}

const FETCH_ATTEMPTS = 2;
const TIMEOUT_MS = 30000;

// The slice of Playwright's Page this file uses, so the failure paths are
// testable without launching a browser.
export interface MaviPage {
  waitForResponse(
    predicate: (res: { url(): string }) => boolean,
    options: { timeout: number },
  ): Promise<{ ok(): boolean; status(): number; json(): Promise<unknown> }>;
  goto(url: string, options: { waitUntil: "domcontentloaded"; timeout: number }): Promise<unknown>;
}

// Both waits go through one Promise.all so neither can be left without a
// handler: when goto timed out first, the pending waitForResponse used to
// reject unhandled and crash the process past the caller's try/catch (real
// failures 2026-12-16 and 2026-12-19). It also no longer waits for
// "networkidle" — only the API response matters, and one slow third-party
// request was enough to time the whole page out.
export async function readMaviActivities(page: MaviPage): Promise<MaviActivity[]> {
  const [response] = await Promise.all([
    page.waitForResponse((res) => res.url().includes(MAVI_API_URL_FRAGMENT), { timeout: TIMEOUT_MS }),
    page.goto(MAVI_LISTING_URL, { waitUntil: "domcontentloaded", timeout: TIMEOUT_MS }),
  ]);
  if (!response.ok()) throw new Error(`MAVI API responded ${response.status()}`);
  return parseMaviActivities((await response.json()) as StrapiActivitiesResponse);
}

async function fetchOnce(): Promise<MaviActivity[]> {
  const browser = await chromium.launch();
  try {
    return await readMaviActivities(await browser.newPage());
  } finally {
    await browser.close();
  }
}

// Retries once, then throws. MAVI is this run's only source, so a failed
// fetch must leave the workflow red (cron-watchdog re-dispatches it) rather
// than pass as a green run with nothing new.
export async function fetchMaviActivities(fetchOnceFn: () => Promise<MaviActivity[]> = fetchOnce): Promise<MaviActivity[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchOnceFn();
    } catch (err) {
      console.error(
        `[headless-discovery] MAVI fetch failed (attempt ${attempt}/${FETCH_ATTEMPTS}): ${(err as Error).message}`,
      );
      if (attempt >= FETCH_ATTEMPTS) throw err;
    }
  }
}
