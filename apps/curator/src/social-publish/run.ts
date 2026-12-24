// Instagram automated-post cron (docs/roadmap.md, Fase 4 — redesigned
// 2026-08-31 into a single "agenda" carousel, Camila's "bitácora" request:
// no repeats, mixed inauguraciones+visitas guiadas, short non-overlapping
// date windows instead of one big weekly dump). Since 2026-10-16 it posts
// the evening BEFORE each window — Sunday, Tuesday and Thursday (the
// weekend, as two carousels: Santiago and regiones, since 2026-10-23), see
// postingPlanFor — and only if that window actually has something
// eligible. Wires together the single pure selector
// (./selection.ts), the flyer renderer (apps/web's /api/social/flyer,
// deployed and publicly reachable — Instagram's Graph API fetches
// image_url itself server-side, so no image upload step is needed here),
// the static closing-slide asset, and the Graph API publish flow
// (./instagram.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables } from "@caldearte/shared-types";
import { getSupabaseClient } from "../lib/supabase-client.js";
import { shortRegionName } from "../lib/regionNames.js";
import { santiagoDate, selectUpcoming, type SocialEvent } from "./selection.js";
import { publishInstagramCarousel, verifyInstagramAccount, type InstagramClientConfig } from "./instagram.js";
import { publishFacebookPost, verifyFacebookPage, type FacebookClientConfig } from "./facebook.js";

const SITE_URL = "https://www.caldearte.com";
const CLOSING_SLIDE_URL = `${SITE_URL}/social/ig-post-cierre.png`;
// Carousels cap at 10 slides on Instagram's side (Graph API, not the app's
// 20), and one is always the closing slide.
const MAX_EVENT_SLIDES = 9;
// A posting evening starts at this Santiago hour and lasts until the same
// hour the next day. Any run in that span covers the same window, so once
// its carousels are out every later run is a no-op. Without that a retry
// (watchdog, manual dispatch, GitHub's late schedule after Supabase's clock
// already started one) would happily post a SECOND carousel with the
// leftovers, since social_post_log already excludes everything the first
// one showed. It used to be "in the last 12h", too short: GitHub's schedule
// has published at 09:09 the next morning, 13h40 after 19:30 (2026-12-11).
// With the weekend's two carousels, the posts already out count off the
// plan's carousels in order — a retry after Santiago posts only regiones.
const EVENING_START_HOUR = 14;
// The weekend's regiones carousel goes out this long after Santiago's, so
// the two don't land in the feed together and split each other's reach.
// publish-social.yml's wait cap leaves room for it under GitHub's 6h limit.
const ZONE_GAP_MS = 40 * 60_000;

// Keyword-first opener (2026-08-23) — Instagram's own discovery model reads
// caption text (the first line especially) to decide who a post is for,
// now that hashtags are mostly a categorization signal rather than a real
// discovery lever (Mosseri, 2026). "Chile" stays fixed since every
// carousel is nationwide, not comuna-specific — which comunas show up
// changes carousel to carousel (diversifyByComuna), so a caption can't
// name one without being wrong most days. The opener names the exact days
// the carousel covers ("Mañana", "Este miércoles y jueves", 2026-10-16).
// The weekend's two carousels say which one they are from the first line
// on, and on the cover slide (Daniel 2026-10-23: "que se
// entienda que uno es de Santiago y otro de regiones, para que no hayan
// dudas").
function captionFor(opener: string, zone: Zone | null): string {
  if (zone === "santiago") {
    return `${opener} en Santiago: inauguraciones y visitas guiadas en la Región Metropolitana. Lo de regiones va en el post siguiente. Desliza para verlas todas — la agenda completa está en el link de la bio.`;
  }
  if (zone === "regiones") {
    return `${opener} en regiones: inauguraciones y visitas guiadas fuera de Santiago, de norte a sur. Lo de Santiago va en el post anterior. Desliza para verlas todas — la agenda completa, por región, está en el link de la bio.`;
  }
  return `${opener} hay arte en Chile: inauguraciones y visitas guiadas en Santiago y regiones. Desliza para verlas todas — la agenda completa, por región, está en el link de la bio.`;
}

// `when` keys the "+N eventos más" closing slide's wording (/api/social/cierre).
type When = "hoy" | "manana" | "finde" | "proximos";
// Santiago = the Región Metropolitana; regiones = everything else.
type Zone = "santiago" | "regiones";
// `zones` set: one carousel per zone, in that order, each opening with its
// own cover slide instead of ending on the closing one. Unset: one
// nationwide carousel, closing slide.
// `postedSince`: carousels published from then on belong to this plan.
// `sameDay` set: the carousel can also open with that day's own openings.
type SameDay = { date: string; opener: string };
type PostingPlan = { start: string; end: string; when: When; opener: string; postedSince: Date; zones?: Zone[]; sameDay?: SameDay };

const METROPOLITANA = "Región Metropolitana de Santiago";

type EventRow = Tables<"events">;
type EventWithRegion = EventRow & { comunaName: string | null };

function todayInSantiago(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(now);
}

// Santiago is UTC-3 or UTC-4 depending on the date: start from -3 and
// correct by whatever hour that instant really reads there.
function santiagoHourToUtc(dateStr: string, hour: number): Date {
  const guess = new Date(`${dateStr}T${String(hour + 3).padStart(2, "0")}:00:00.000Z`);
  return new Date(guess.getTime() + (hour - santiagoHour(guess)) * 3600_000);
}

function santiagoHour(at: Date): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", hour: "numeric", hourCycle: "h23" }).format(at));
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

// Only used for instagram_posts/social_post_log's week_start column
// (kept for historical-record consistency with pre-redesign rows and
// instagram-insights' weekly grouping) — the actual posting-window logic
// above never needs "which Monday" at all anymore.
function mondayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const isoDow = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay(); // Mon=1..Sun=7
  dt.setUTCDate(dt.getUTCDate() - (isoDow - 1));
  return dt.toISOString().slice(0, 10);
}

// Daniel 2026-10-16, replacing the Mon/Wed/Fri windows (Camila's 2026-08-31
// "bitácora"): each carousel goes out the evening BEFORE the days it covers,
// so people can plan, and noon openings are announced before they happen.
// Measured before the change: 25 of 40 Saturday openings are before 14:00,
// the old 09:05 cron really ran 4-9 hours late (GitHub schedule delay), and
// 13 of 125 posted events had already started when the post went out.
//
// Posting evening → window (days ahead):
//   Sunday   → Monday + Tuesday    (~4.6 eligible events a week)
//   Tuesday  → Wednesday + Thursday (~9; Thursday is the busiest day)
//   Thursday → Friday to Sunday, as two carousels: Santiago, then regiones
// Fewer, fuller posts instead of one a day — a daily post was mostly tiny
// carousels (Monday ~0.4 events, Wednesday ~2.2).
//
// The weekend moved from Thursday (Friday) + Friday (Saturday + Sunday) to
// one Thursday post per zone on 2026-10-23 (Camila: Saturday's openings,
// half of them before 14:00, were announced barely 16h ahead). Fri–Sun
// is ~15 events a week, too many for one 9-slide carousel; split by zone,
// measured Aug–Oct: Santiago 4–14, regiones 1–12 — 9 each (the cover
// replaces the closing slide) holds everything 5 and 6 of those 8 weeks;
// the cover says "+N más en caldearte.com" for the rest.
//
// The run starts at 17:00 Santiago (Supabase's clock, or GitHub's schedule
// waiting inside publish-social.yml), so "from 14:00" is the normal one. A
// run before 14:00 is a late catch-up (watchdog retry of a failed evening
// run, a manual dispatch): it posts YESTERDAY evening's window, from today
// on — run() drops whatever already started. Any other day is a no-op, and
// an empty window still results in no post at all, by design.
//
// 2026-12-19 (Daniel): 17:00 instead of 19:30, before people leave work, and
// Tuesday's and Thursday's carousels also take in THAT evening's openings
// not announced yet — venues often post the same day. Measured over two
// months: 20 such openings from 18:00 on (18 of them Thursdays), when 62 of
// those two days' 75 openings start. Sunday had none, so it's left out.
// Captions name the weekday, never "hoy": the feed can show a post a day late.
const SAME_DAY_POSTING_DOWS = [2, 4];
const SAME_DAY_FROM_HOUR = 18;
// Too close to its opening to be useful. Regiones counts from its own
// publishing time, 40 min after Santiago's.
const SAME_DAY_MIN_LEAD_MS = 45 * 60_000;
const WINDOW_DAYS_BY_POSTING_DOW: Record<number, number> = { 0: 2, 2: 2, 4: 3 }; // Sun=0..Sat=6
const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function dowOf(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function postingPlanFor(now: Date): PostingPlan | null {
  const today = todayInSantiago(now);
  const evening = santiagoHour(now) >= EVENING_START_HOUR;
  const postingDay = evening ? today : addDays(today, -1);
  const windowDays = WINDOW_DAYS_BY_POSTING_DOW[dowOf(postingDay)];
  if (!windowDays) return null;
  const start = addDays(postingDay, 1);
  const end = addDays(start, windowDays - 1);
  const postedSince = santiagoHourToUtc(postingDay, EVENING_START_HOUR);
  const weekend = dowOf(start) === 5;
  const days = `${WEEKDAY_NAMES[dowOf(start)]} y ${WEEKDAY_NAMES[dowOf(end)]}`;
  const postingDayName = WEEKDAY_NAMES[dowOf(postingDay)];
  const sameDay =
    evening && SAME_DAY_POSTING_DOWS.includes(dowOf(postingDay))
      ? { date: postingDay, opener: weekend ? `Este ${postingDayName} y fin de semana` : `Este ${postingDayName}, ${days}` }
      : undefined;
  if (weekend) return { start, end, postedSince, when: "finde", opener: "Este fin de semana", zones: ["santiago", "regiones"], sameDay };
  return { start, end, postedSince, when: "proximos", opener: evening ? `Este ${days}` : "Hoy y mañana", sameDay };
}

function toSocialEvent(e: EventWithRegion): SocialEvent {
  return {
    id: e.id,
    title: e.title,
    artist: e.artist,
    placeName: e.place_name,
    comunaName: e.comunaName,
    imageUrl: e.image_url,
    description: e.description,
    sensitivityTags: e.sensitivity_tags,
    openingDatetime: e.opening_datetime,
    openingTimeConfirmed: e.opening_time_confirmed,
    runStartDate: e.run_start_date,
    runEndDate: e.run_end_date,
    // Same fallback posture as discover.ts's own eventType default — a
    // row with a real event_type always wins; this only covers a stale
    // row somehow missing the column value.
    eventType: (e.event_type as SocialEvent["eventType"] | null) ?? (e.opening_datetime ? "inauguracion" : "exposicion"),
    sourceAccount: e.source_account,
    artistInstagramHandle: e.artist_instagram_handle,
  };
}

// Instagram's own cap on @mentions in a caption; a post takes the same
// number of photo tags.
const MAX_HANDLES = 20;
const INSTAGRAM_HANDLE = /^[a-z0-9._]{1,30}$/;

// The accounts behind each event — the venue's first, then the artists' —
// one list per event, same order. Daniel 2026-08-23 (venue), extended
// 2026-08-25 to artists after a real signal: a tagged venue resshared and
// got a real reply, and the post's ARTIST (never tagged) still liked and
// thanked it publicly, unprompted. Both give the account a real incentive
// to reshare to their own audience.
//
// 2026-12-24 (Daniel): also tagged on their own slide, not just named in the
// caption, and the handles come from the catalog too — of 158 events posted
// since November the event row had the artist's for 32, the catalog for 52.
//
// Each account appears once per carousel (its first event), and when there
// are more than MAX_HANDLES every event keeps its first ones: a group show
// must not use up the room of the slides after it.
export function handlesByEvent(events: SocialEvent[], catalog: CatalogHandles): string[][] {
  const candidates = events.map((e) => {
    const venue = e.sourceAccount ?? catalog.venueByEvent.get(e.id);
    return [venue, e.artistInstagramHandle, ...(catalog.artistsByEvent.get(e.id) ?? [])]
      .filter((h): h is string => Boolean(h))
      .map((h) => h.trim().replace(/^@/, "").toLowerCase())
      .filter((h) => INSTAGRAM_HANDLE.test(h) && !catalog.hidden.has(h));
  });
  const result: string[][] = events.map(() => []);
  const seen = new Set<string>();
  const longest = Math.max(0, ...candidates.map((c) => c.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const [i, handles] of candidates.entries()) {
      const handle = handles[rank];
      if (!handle || seen.has(handle) || seen.size >= MAX_HANDLES) continue;
      seen.add(handle);
      result[i].push(handle);
    }
  }
  return result;
}

export interface CatalogHandles {
  venueByEvent: Map<string, string>;
  artistsByEvent: Map<string, string[]>;
  // Accounts whose artist/venue page is hidden from the site: never named.
  hidden: Set<string>;
}

// Best-effort: without the catalog the carousel still goes out with the
// handles the event rows carry.
async function loadCatalogHandles(supabase: SupabaseClient<Database>, events: SocialEvent[], rows: EventRow[]): Promise<CatalogHandles> {
  const catalog: CatalogHandles = { venueByEvent: new Map(), artistsByEvent: new Map(), hidden: new Set() };
  const ids = events.map((e) => e.id);
  const venueIdByEvent = new Map(rows.filter((r) => ids.includes(r.id) && r.venue_id).map((r) => [r.id, r.venue_id as string]));
  try {
    const linksRes = await supabase.from("event_artists").select("event_id, artist_id").in("event_id", ids);
    if (linksRes.error) throw new Error(linksRes.error.message);
    const links = linksRes.data ?? [];
    const [artistsRes, venuesRes] = await Promise.all([
      supabase.from("artists").select("id, instagram_handle, public_hidden_at").in("id", [...new Set(links.map((l) => l.artist_id))]),
      supabase.from("venues").select("id, instagram_handle, public_hidden_at").in("id", [...new Set(venueIdByEvent.values())]),
    ]);
    if (artistsRes.error) throw new Error(artistsRes.error.message);
    if (venuesRes.error) throw new Error(venuesRes.error.message);
    const handleById = new Map<string, string>();
    for (const row of [...(artistsRes.data ?? []), ...(venuesRes.data ?? [])]) {
      if (!row.instagram_handle) continue;
      if (row.public_hidden_at) catalog.hidden.add(row.instagram_handle.toLowerCase());
      else handleById.set(row.id, row.instagram_handle);
    }
    for (const { event_id, artist_id } of links) {
      const handle = handleById.get(artist_id);
      if (handle) catalog.artistsByEvent.set(event_id, [...(catalog.artistsByEvent.get(event_id) ?? []), handle]);
    }
    for (const [eventId, venueId] of venueIdByEvent) {
      const handle = handleById.get(venueId);
      if (handle) catalog.venueByEvent.set(eventId, handle);
    }
  } catch (err) {
    console.warn(`[social-publish] couldn't read the catalog's handles, using the events' own: ${err instanceof Error ? err.message : String(err)}`);
  }
  return catalog;
}

function withMentions(caption: string, handles: string[]): string {
  if (handles.length === 0) return caption;
  return `${caption}\n\nCon: ${handles.map((h) => `@${h}`).join(" ")}`;
}

// `type` comes from the EVENT's own eventType, not a post-level concept —
// a single carousel now mixes inauguracion and visita_guiada slides, so
// each needs its own flyer label rather than sharing one for the whole post.
function buildFlyerUrl(e: SocialEvent, comunaAndRegion: { comuna: string | null; region: string }): string {
  const flyerType = e.eventType === "visita_guiada" ? "visita_guiada" : "inauguracion";
  const params = new URLSearchParams({
    type: flyerType,
    title: e.title,
    region: comunaAndRegion.region,
    imageUrl: e.imageUrl ?? "",
  });
  if (comunaAndRegion.comuna) params.set("comuna", comunaAndRegion.comuna);
  if (e.artist) params.set("artist", e.artist);
  if (e.placeName) params.set("placeName", e.placeName);
  if (e.openingDatetime) params.set("openingDatetime", e.openingDatetime);
  params.set("openingTimeConfirmed", String(e.openingTimeConfirmed));
  if (e.runEndDate) params.set("runEndDate", e.runEndDate);
  return `${SITE_URL}/api/social/flyer?${params.toString()}`;
}

// Every inauguración/visita guiada in the window the site shows but this
// carousel doesn't — including ones without a photo, flagged sensitive or
// already posted earlier, all of which are still on caldearte.com. The
// closing slide turns that number into the reason to open the site
// (Daniel 2026-10-16: IG is the short version, the web the full one).
function countLeftOut(events: SocialEvent[], window: { start: string; end: string }, shown: SocialEvent[]): number {
  const shownIds = new Set(shown.map((e) => e.id));
  return events.filter(
    (e) =>
      (e.eventType === "inauguracion" || e.eventType === "visita_guiada") &&
      !shownIds.has(e.id) &&
      e.openingDatetime &&
      santiagoDate(e.openingDatetime) >= window.start &&
      santiagoDate(e.openingDatetime) <= window.end,
  ).length;
}

// The static slide when nothing was left out; otherwise the rendered
// "y N más" variant (apps/web's /api/social/cierre).
function closingSlideUrl(leftOut: number, when: When): string {
  if (leftOut === 0) return CLOSING_SLIDE_URL;
  return `${SITE_URL}/api/social/cierre?${new URLSearchParams({ mas: String(leftOut), cuando: when }).toString()}`;
}

// The weekend carousels' first slide (apps/web's /api/social/portada):
// "ESTE FINDE EN SANTIAGO" / "EN REGIONES" and the dates — it's also the
// thumbnail the feed shows, so the two posts never look alike. It also
// carries the "+N más en caldearte.com" the closing slide says elsewhere
// (Daniel 2026-10-23), so these carousels have no closing slide and that
// slot holds a 9th event.
function coverSlideUrl(zone: Zone, window: { start: string; end: string }, leftOut: number): string {
  const params = new URLSearchParams({ zona: zone, desde: window.start, hasta: window.end });
  if (leftOut > 0) params.set("mas", String(leftOut));
  return `${SITE_URL}/api/social/portada?${params.toString()}`;
}

// Whether an opening on the posting day itself can still be announced: a
// confirmed hour, from 18:00 on, with time left to get there.
function isSameDayAnnounceable(e: SocialEvent, date: string, publishAt: Date): boolean {
  if (!e.openingDatetime || !e.openingTimeConfirmed) return false;
  const earliest = Math.max(santiagoHourToUtc(date, SAME_DAY_FROM_HOUR).getTime(), publishAt.getTime() + SAME_DAY_MIN_LEAD_MS);
  return new Date(e.openingDatetime).getTime() >= earliest;
}

export interface RunDeps {
  supabase?: SupabaseClient<Database>;
  now?: Date;
  instagramConfig?: InstagramClientConfig;
  publishInstagramCarouselFn?: typeof publishInstagramCarousel;
  verifyInstagramAccountFn?: typeof verifyInstagramAccount;
  // Facebook is optional, unlike Instagram — added 2026-09-25 (Daniel:
  // the +10-year-old Caldearte Page, reviving it). FACEBOOK_PAGE_ID/
  // FACEBOOK_PAGE_ACCESS_TOKEN unset simply skips it (logged, not
  // thrown), so this stays backwards-compatible with every existing
  // deployment/test that only knows about Instagram.
  facebookConfig?: FacebookClientConfig;
  publishFacebookPostFn?: typeof publishFacebookPost;
  verifyFacebookPageFn?: typeof verifyFacebookPage;
  // The pause between the weekend's two carousels (ZONE_GAP_MS) — tests
  // skip it.
  sleepFn?: (ms: number) => Promise<void>;
  // Test-and-verify support, 2026-08-23: lets a manual workflow_dispatch
  // run the full real pipeline (real Supabase query, real selection, real
  // flyer URLs against production data, real Instagram credentials
  // checked) WITHOUT actually calling the Graph API's publish step or
  // writing social_post_log rows — so the setup can be verified end to
  // end on a day that wouldn't otherwise post anything, without risking a
  // real post going out wrong. Defaults straight from env so the
  // workflow's own inputs can drive it without needing a code change to
  // exercise.
  dryRun?: boolean;
  // Manual-testing escape hatch (env FORCE_WINDOW_START/FORCE_WINDOW_END) —
  // lets a workflow_dispatch dry run exercise the full pipeline (real
  // query, real selection, real flyer URLs, real credentials checked) on a
  // day that wouldn't otherwise post anything, without needing a code
  // change. Replaces the old forceTypes mechanism now that there's only
  // one carousel "type" — what used to vary was WHICH type posted, now
  // it's WHICH WINDOW is being tested.
  forceWindow?: { start: string; end: string };
}

export async function run(deps: RunDeps = {}): Promise<void> {
  const now = deps.now ?? new Date();
  const today = todayInSantiago(now);
  const publish = deps.publishInstagramCarouselFn ?? publishInstagramCarousel;
  const dryRun = deps.dryRun ?? process.env.DRY_RUN === "true";
  const forceWindow =
    deps.forceWindow ??
    (process.env.FORCE_WINDOW_START && process.env.FORCE_WINDOW_END
      ? { start: process.env.FORCE_WINDOW_START, end: process.env.FORCE_WINDOW_END }
      : undefined);

  // Checked before touching Supabase or Instagram credentials at all —
  // most days are a no-op by design (see postingPlanFor), and neither
  // needs to be configured/reachable just to determine that. Real bug,
  // found writing this test: getSupabaseClient() used to run first
  // unconditionally, so a no-op day still required SUPABASE_URL/
  // SUPABASE_SERVICE_ROLE_KEY to be set or it would throw before ever
  // reaching the "nothing scheduled" check.
  const window: PostingPlan | null = forceWindow
    ? { ...forceWindow, when: "proximos", opener: "En los próximos días", postedSince: new Date(now.getTime() - 24 * 3600_000) }
    : postingPlanFor(now);
  if (!window) {
    console.log(`[social-publish] ${today} — nothing scheduled today, exiting.`);
    return;
  }

  const supabase = deps.supabase ?? getSupabaseClient();

  const igBusinessAccountId = deps.instagramConfig?.igBusinessAccountId ?? process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const accessToken = deps.instagramConfig?.accessToken ?? process.env.INSTAGRAM_ACCESS_TOKEN;
  if (!igBusinessAccountId || !accessToken) {
    throw new Error("INSTAGRAM_BUSINESS_ACCOUNT_ID and INSTAGRAM_ACCESS_TOKEN must be set.");
  }
  const instagramConfig: InstagramClientConfig = { igBusinessAccountId, accessToken };

  const facebookPageId = deps.facebookConfig?.pageId ?? process.env.FACEBOOK_PAGE_ID;
  const facebookAccessToken = deps.facebookConfig?.accessToken ?? process.env.FACEBOOK_PAGE_ACCESS_TOKEN;
  const facebookConfig: FacebookClientConfig | null =
    facebookPageId && facebookAccessToken ? { pageId: facebookPageId, accessToken: facebookAccessToken } : null;

  if (dryRun) {
    const verify = deps.verifyInstagramAccountFn ?? verifyInstagramAccount;
    const account = await verify(instagramConfig);
    console.log(`[social-publish] DRY RUN — Instagram credentials verified: @${account.username} (${account.mediaCount} posts).`);
    if (facebookConfig) {
      const verifyFacebook = deps.verifyFacebookPageFn ?? verifyFacebookPage;
      const page = await verifyFacebook(facebookConfig);
      console.log(`[social-publish] DRY RUN — Facebook credentials verified: "${page.name}".`);
    } else {
      console.log("[social-publish] DRY RUN — FACEBOOK_PAGE_ID/FACEBOOK_PAGE_ACCESS_TOKEN not set, Facebook posting will be skipped.");
    }
  }

  // Retried a few times with backoff (2026-09-02: a scheduled run failed
  // outright on a transient "JWT issued at future" error from Supabase's
  // auth validation — same service role key worked fine hours earlier and
  // hours later, so it wasn't a real credential problem). Safe to retry
  // here specifically because nothing has been written or posted to
  // Instagram yet at this point in the run.
  const loadEvents = () =>
    Promise.all([
      supabase.from("events").select("*").eq("curation_status", "approved").is("removed_at", null),
      supabase.from("regions").select("id, name, admin_region_name"),
      // Every row ever logged, regardless of which post_type wrote it
      // (including the old 'no_te_la_pierdas'/'destacada' rows from before
      // this redesign) — an event already shown once should never repeat,
      // full stop, so there's no "this week only" scoping anymore.
      supabase.from("social_post_log").select("event_id"),
      supabase
        .from("instagram_posts")
        .select("published_at")
        .eq("post_type", "agenda")
        .gte("published_at", window.postedSince.toISOString()),
    ]);

  let [eventsRes, regionsRes, logRes, recentPostsRes] = await loadEvents();
  for (
    let attempt = 1;
    attempt <= 3 && (eventsRes.error || regionsRes.error || logRes.error || recentPostsRes.error);
    attempt++
  ) {
    const err = eventsRes.error ?? regionsRes.error ?? logRes.error ?? recentPostsRes.error;
    console.warn(`[social-publish] Supabase read failed (attempt ${attempt}/3): ${err?.message}. Retrying...`);
    await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    [eventsRes, regionsRes, logRes, recentPostsRes] = await loadEvents();
  }
  if (eventsRes.error) throw new Error(`Failed to load events: ${eventsRes.error.message}`);
  if (regionsRes.error) throw new Error(`Failed to load regions: ${regionsRes.error.message}`);
  if (logRes.error) throw new Error(`Failed to load social_post_log: ${logRes.error.message}`);
  if (recentPostsRes.error) throw new Error(`Failed to load instagram_posts: ${recentPostsRes.error.message}`);

  const carousels: (Zone | null)[] = window.zones ?? [null];
  const alreadyOut = (recentPostsRes.data ?? []).length;
  if (alreadyOut >= carousels.length) {
    if (!dryRun) {
      console.log(`[social-publish] ${today}: this window's carousel(s) already went out, skipping.`);
      return;
    }
    console.log(`[social-publish] DRY RUN — this window's carousel(s) already went out; a real run would skip here.`);
  }
  const pending = dryRun ? carousels : carousels.slice(alreadyOut);

  const regionById = new Map((regionsRes.data ?? []).map((r) => [r.id, r]));
  const events: EventWithRegion[] = ((eventsRes.data ?? []) as EventRow[]).map((e) => {
    const region = e.region_id ? regionById.get(e.region_id) : undefined;
    return { ...e, comunaName: region?.name ?? null };
  });
  // Split, not pre-joined into one "Providencia, Santiago" string — the
  // flyer renders comuna as plain text and región as its own highlighted
  // badge (Daniel 2026-08-23), so they need to travel as separate fields.
  // No región at all (a stray row) counts as Santiago, where most are.
  const zoneById = new Map<string, Zone>(
    events.map((e) => {
      const region = e.region_id ? regionById.get(e.region_id) : undefined;
      return [e.id, !region || region.admin_region_name === METROPOLITANA ? "santiago" : "regiones"];
    }),
  );
  const comunaAndRegionById = new Map<string, { comuna: string | null; region: string }>(
    events.map((e) => {
      const region = e.region_id ? regionById.get(e.region_id) : undefined;
      const comuna = region?.name ?? null;
      const regionLabel = region?.admin_region_name ? shortRegionName(region.admin_region_name) : null;
      return [e.id, { comuna, region: regionLabel ?? comuna ?? e.freeform_location ?? "" }];
    }),
  );
  // An event that already started can't be announced — only reachable on
  // a morning catch-up run (postingPlanFor), never on the evening one.
  const nowIso = now.toISOString();
  const socialEvents = events.map(toSocialEvent).filter((e) => !e.openingDatetime || e.openingDatetime > nowIso);

  const alreadyPostedIds = new Set((logRes.data ?? []).map((r) => r.event_id));
  const sleep = deps.sleepFn ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let publishedBefore = false;
  for (const zone of pending) {
    const { sameDay } = window;
    const publishAt = new Date(now.getTime() + (publishedBefore ? ZONE_GAP_MS : 0));
    const zoneEvents = socialEvents
      .filter((e) => !zone || zoneById.get(e.id) === zone)
      .filter((e) => !sameDay || !e.openingDatetime || santiagoDate(e.openingDatetime) !== sameDay.date || isSameDayAnnounceable(e, sameDay.date, publishAt));
    const label = zone ? ` (${zone})` : "";
    const selected = selectUpcoming(zoneEvents, { start: sameDay?.date ?? window.start, end: window.end }, alreadyPostedIds);
    if (selected.length === 0) {
      console.log(`[social-publish] ${today}: nothing eligible for ${window.start}..${window.end}${label}, skipping.`);
      continue;
    }
    // Only a carousel that really shows something from today says so on its
    // cover and caption. Sorted by date, so today's always come first.
    const withSameDay = sameDay && santiagoDate(selected[0].openingDatetime!) === sameDay.date;
    const shown = withSameDay ? { start: sameDay.date, end: window.end } : { start: window.start, end: window.end };

    // A zone's carousel swaps the closing slide for its cover (first), same
    // 9 events either way.
    const dynamicSlides = selected.slice(0, MAX_EVENT_SLIDES);
    const leftOut = countLeftOut(zoneEvents, shown, dynamicSlides);
    const flyers = dynamicSlides.map((e) => buildFlyerUrl(e, comunaAndRegionById.get(e.id) ?? { comuna: null, region: "" }));
    const imageUrls = zone ? [coverSlideUrl(zone, shown, leftOut), ...flyers] : [...flyers, closingSlideUrl(leftOut, window.when)];
    const caption = captionFor(withSameDay ? sameDay.opener : window.opener, zone);
    // Instagram-only — the "Con: @handle" line names Instagram accounts
    // (venue/artist), which don't correspond to any real Facebook page or
    // profile. Posting that same text to Facebook would just show up as
    // inert, unlinked "@handle" text with no account behind it — Daniel
    // 2026-09-25, right after the first real Facebook post went out.
    const eventHandles = handlesByEvent(dynamicSlides, await loadCatalogHandles(supabase, dynamicSlides, events));
    const instagramCaption = withMentions(caption, eventHandles.flat());
    // Lined up with imageUrls: the cover and closing slides carry no tags.
    const tagsByImage = zone ? [[], ...eventHandles] : [...eventHandles, []];

    if (dryRun) {
      console.log(
        `[social-publish] DRY RUN — would publish a carousel${label} with ${dynamicSlides.length} event(s) + ${zone ? "cover" : "closing"} slide (window ${shown.start}..${shown.end}).\n` +
          `  Instagram caption: ${instagramCaption}\n` +
          `  Facebook caption: ${caption}\n` +
          imageUrls.map((url, i) => `  [${i + 1}/${imageUrls.length}] ${url}${tagsByImage[i].length > 0 ? ` (tags: ${tagsByImage[i].map((h) => `@${h}`).join(" ")})` : ""}`).join("\n"),
      );
      continue;
    }

    if (publishedBefore) {
      console.log(`[social-publish] waiting ${ZONE_GAP_MS / 60_000} min before the next carousel.`);
      await sleep(ZONE_GAP_MS);
    }
    console.log(`[social-publish] publishing a carousel${label} with ${dynamicSlides.length} event(s) + ${zone ? "cover" : "closing"} slide (window ${shown.start}..${shown.end}).`);
    const publishedId = await publish(instagramConfig, imageUrls, instagramCaption, undefined, undefined, tagsByImage);
    publishedBefore = true;
    console.log(`[social-publish] published, Instagram media id ${publishedId}.`);

    // Same images, base caption (no Instagram-only venue mentions — see
    // above) — best-effort: a Facebook failure is logged and never thrown,
    // since by this point the Instagram post (the primary channel) has
    // already gone out and its de-dup rows are about to be written
    // regardless of what happens here.
    if (facebookConfig) {
      try {
        const publishFacebook = deps.publishFacebookPostFn ?? publishFacebookPost;
        const facebookPostId = await publishFacebook(facebookConfig, imageUrls, caption);
        console.log(`[social-publish] published to Facebook too, post id ${facebookPostId}.`);
      } catch (err) {
        console.error(`[social-publish] Instagram published fine, but the Facebook post failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Real engagement data (reach/saved/likes/comments) is filled in later by
    // a separate weekly cron (instagram-insights/run.ts) — this just records
    // that the post exists at all. 'agenda' is the single post_type every
    // publish writes now (see the migration widening this column's check
    // constraint) — the old 3-value distinction doesn't apply once there's
    // only one carousel shape; which events it contained is still visible
    // per-event via social_post_log. The guard above counts these rows,
    // so each zone's carousel writes its own.
    const weekStart = mondayOfWeek(window.start);
    const { error: postLogError } = await supabase
      .from("instagram_posts")
      .insert({ media_id: publishedId, post_type: "agenda", week_start: weekStart, published_at: now.toISOString() });
    if (postLogError) console.error(`[social-publish] published successfully but failed to record instagram_posts row: ${postLogError.message}`);

    // Always logged now — no repeats for anything, so there's no "except
    // inauguracion" carve-out anymore (that carve-out is exactly what made
    // the old inauguracion type repeat weekly, which is the behavior this
    // redesign removes). post_type/week_start are kept (columns are NOT
    // NULL) for historical-record consistency with older rows, even though
    // the exclusion check above no longer reads either field.
    const rows = dynamicSlides.map((e) => ({ event_id: e.id, post_type: "agenda", week_start: weekStart }));
    const { error } = await supabase.from("social_post_log").insert(rows);
    if (error) console.error(`[social-publish] published successfully but failed to log de-dup rows: ${error.message}`);
  }
}
