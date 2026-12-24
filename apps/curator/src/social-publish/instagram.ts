// Thin wrapper around the 3-call Instagram Graph API carousel-publish
// flow (create each item -> create the carousel container from those
// item ids -> publish the container). Plain fetch, matching the rest of
// this package's style (lib/notify.ts's Resend/GitHub calls) rather than
// pulling in an SDK for 3 endpoints.
//
// graph.instagram.com, not graph.facebook.com — real bug, found
// 2026-08-23 testing against the real account: the app was set up via
// "Instagram API with Instagram Login" (the instagram.com/consent OAuth
// flow, not Facebook Login for Business), which issues "IGAA..."-prefixed
// tokens meant for Instagram's own Graph API host. Pointing those tokens
// at graph.facebook.com (the classic Facebook Graph API, for "EAA..."
// tokens from the Facebook Login flow) fails with a generic "Cannot parse
// access token" error that gives no hint the host itself is wrong.
const GRAPH_API_BASE = "https://graph.instagram.com/v21.0";

export interface InstagramClientConfig {
  igBusinessAccountId: string;
  accessToken: string;
}

const NETWORK_RETRY_ATTEMPTS = 3;
const NETWORK_RETRY_DELAY_MS = 5000;

// Errno codes where the TCP connection was never established, so the
// request provably never reached Instagram and re-sending it can't
// double-act. Deliberately excludes ECONNRESET / UND_ERR_SOCKET /
// response timeouts: those can happen AFTER the request was sent, and
// retrying a POST there could e.g. publish the carousel twice.
const CONNECT_PHASE_ERROR_CODES = new Set(["ETIMEDOUT", "ENETUNREACH", "ECONNREFUSED", "EHOSTUNREACH", "ENOTFOUND", "EAI_AGAIN"]);

function isConnectPhaseError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const cause = (err as Error & { cause?: { code?: string; errors?: { code?: string }[] } }).cause;
  if (!cause) return false;
  // Node's happy-eyeballs connect (IPv4 + IPv6) wraps both attempts in an
  // AggregateError with the per-address errors in `errors`.
  const codes = cause.errors?.length ? cause.errors.map((e) => e.code) : [cause.code];
  return codes.length > 0 && codes.every((c) => c !== undefined && CONNECT_PHASE_ERROR_CODES.has(c));
}

// Real bug found 2026-10-09: the Friday scheduled run died on a single
// `connect ETIMEDOUT` to graph.instagram.com (GitHub runner <-> Meta
// network blip, nothing wrong with the carousel); the next run, minutes
// later, connected fine. Retries only connect-phase failures — see
// CONNECT_PHASE_ERROR_CODES for why that makes it safe for POSTs.
export async function fetchRetryingConnectErrors(url: URL, init?: RequestInit, retryDelayMs = NETWORK_RETRY_DELAY_MS): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      if (!isConnectPhaseError(err) || attempt === NETWORK_RETRY_ATTEMPTS) throw err;
      await sleep(retryDelayMs);
    }
  }
}

async function graphPost(path: string, params: Record<string, string>, networkRetryDelayMs = NETWORK_RETRY_DELAY_MS): Promise<{ id: string }> {
  const url = new URL(`${GRAPH_API_BASE}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  const res = await fetchRetryingConnectErrors(url, { method: "POST" }, networkRetryDelayMs);
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`Instagram Graph API error on POST ${path}: ${JSON.stringify(body)}`);
  }
  return body as { id: string };
}

// Read-only sanity check — confirms the token/account id actually work
// (right permissions, not expired) without touching anything. Used by the
// dry-run path (RunDeps.dryRun in run.ts) so a manual test run gives real
// confidence the credentials work, not just that they're present.
export async function verifyInstagramAccount(config: InstagramClientConfig): Promise<{ username: string; mediaCount: number }> {
  const url = new URL(`${GRAPH_API_BASE}/${config.igBusinessAccountId}`);
  url.searchParams.set("fields", "username,media_count");
  url.searchParams.set("access_token", config.accessToken);
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok) throw new Error(`Instagram Graph API error verifying account: ${JSON.stringify(body)}`);
  return { username: body.username, mediaCount: body.media_count };
}

const MEDIA_DOWNLOAD_RETRY_ATTEMPTS = 3;
const MEDIA_DOWNLOAD_RETRY_DELAY_MS = 5000;

// Real bug found 2026-08-23: a carousel item failed with code 9004
// ("Only photo or video can be accepted as media type" / "Media download
// has failed") on an image URL that had published fine one minute earlier
// in the very same run — Instagram fetches image_url itself, and that
// fetch is occasionally flaky on their end rather than a real problem
// with our image. Retrying just this error code (not e.g. auth or param
// errors, which won't fix themselves) turns a transient blip into a
// no-op instead of failing the whole carousel.
function isMediaDownloadError(message: string): boolean {
  return message.includes('"code":9004');
}

// Step 1 (per image): register one carousel item, returns its creation_id.
export async function createCarouselItem(
  config: InstagramClientConfig,
  imageUrl: string,
  retryDelayMs = MEDIA_DOWNLOAD_RETRY_DELAY_MS,
  tags: string[] = [],
): Promise<string> {
  for (let attempt = 1; attempt <= MEDIA_DOWNLOAD_RETRY_ATTEMPTS; attempt++) {
    try {
      const { id } = await graphPost(`${config.igBusinessAccountId}/media`, {
        image_url: imageUrl,
        is_carousel_item: "true",
        ...(tags.length > 0 ? { user_tags: JSON.stringify(userTags(tags)) } : {}),
        access_token: config.accessToken,
      }, retryDelayMs);
      return id;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!isMediaDownloadError(message) || attempt === MEDIA_DOWNLOAD_RETRY_ATTEMPTS) throw err;
      await sleep(retryDelayMs);
    }
  }
  throw new Error("unreachable");
}

// Photo tags need a position. They only show when someone taps the slide,
// so they just line up along the bottom, clear of each other.
function userTags(handles: string[]): { username: string; x: number; y: number }[] {
  return handles.map((username, i) => ({ username, x: Number(((i + 1) / (handles.length + 1)).toFixed(2)), y: 0.9 }));
}

// Errors a tag can't have caused: a failed image download, Meta's throttle,
// a bad token. Trying again with fewer tags would only repeat them.
function isUnrelatedToTags(message: string): boolean {
  return isMediaDownloadError(message) || isActivityThrottleError(message) || message.includes('"code":190');
}

// Instagram refuses the whole item when one tag is bad (private account,
// renamed or closed handle). A tag is a nice-to-have, so it must never cost
// the post: find which ones pass, one by one, and publish with those.
export async function createTaggedCarouselItem(
  config: InstagramClientConfig,
  imageUrl: string,
  tags: string[],
  retryDelayMs = MEDIA_DOWNLOAD_RETRY_DELAY_MS,
): Promise<string> {
  const attempt = async (handles: string[]): Promise<string | null> => {
    try {
      return await createCarouselItem(config, imageUrl, retryDelayMs, handles);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (handles.length === 0 || isUnrelatedToTags(message)) throw err;
      console.warn(`[social-publish] Instagram refused the tags ${handles.map((h) => `@${h}`).join(" ")}: ${message}`);
      return null;
    }
  };

  const allTags = await attempt(tags);
  if (allTags) return allTags;
  let accepted: string[] = [];
  let itemId: string | null = null;
  if (tags.length > 1) {
    for (const tag of tags) {
      const id = await attempt([...accepted, tag]);
      if (!id) continue;
      accepted = [...accepted, tag];
      itemId = id;
    }
  }
  return itemId ?? createCarouselItem(config, imageUrl, retryDelayMs);
}

// Step 2: bundle the item creation_ids into one carousel container,
// returns ITS creation_id (not yet visible on the profile).
export async function createCarouselContainer(config: InstagramClientConfig, itemCreationIds: string[], caption: string): Promise<string> {
  const { id } = await graphPost(`${config.igBusinessAccountId}/media`, {
    media_type: "CAROUSEL",
    children: itemCreationIds.join(","),
    caption,
    access_token: config.accessToken,
  });
  return id;
}

// Real bug found 2026-08-23: media_publish threw "Application request
// limit reached" (code 4, subcode 2207051 — Meta's own activity/abuse
// throttling, not a per-item media-download issue) on a run that had
// already posted once earlier that day plus several manual test
// dispatches. The post was actually LIVE on the real Instagram account
// minutes later — Meta's throttle rejected the RESPONSE, not the
// underlying action, which had already gone through server-side. Left
// as a thrown error, this both reports a false failure AND — worse —
// skips run.ts's social_post_log insert (which only runs after a
// successful publish() return), so the de-dup log silently drifts from
// reality. Confirmed manually that day by reconstructing the actual
// selection and cross-checking titles against the real post.
function isActivityThrottleError(message: string): boolean {
  return message.includes('"code":4');
}

// Best-effort recovery for isActivityThrottleError: check the account's
// own recent media for a CAROUSEL_ALBUM with this exact caption posted
// in the last couple of minutes. An exact-caption match within a tight
// recency window is specific enough that a false positive is
// effectively impossible (every caption here is generated per-run, not
// static). Returns null (never throws) on any ambiguity — a real
// failure should still surface as a real failure, not get silently
// swallowed on a guess.
async function findJustPublishedCarousel(config: InstagramClientConfig, caption: string, withinMs = 120_000): Promise<string | null> {
  try {
    const url = new URL(`${GRAPH_API_BASE}/${config.igBusinessAccountId}/media`);
    url.searchParams.set("fields", "id,caption,timestamp,media_type");
    url.searchParams.set("limit", "5");
    url.searchParams.set("access_token", config.accessToken);
    const res = await fetch(url);
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { id: string; caption?: string; timestamp: string; media_type: string }[] };
    const cutoff = Date.now() - withinMs;
    const match = (body.data ?? []).find(
      (m) => m.media_type === "CAROUSEL_ALBUM" && m.caption === caption && new Date(m.timestamp).getTime() >= cutoff,
    );
    return match?.id ?? null;
  } catch {
    return null;
  }
}

// Step 3: publishes the container — this is the call that actually makes
// the post go live on the profile. `caption` is only used for the
// isActivityThrottleError recovery path above — not sent to the API
// here (the container already carries it, set in createCarouselContainer).
// Real bug found 2026-11-10 (Tuesday 19:30 carousel, 6 events):
// waitUntilContainerReady saw FINISHED, yet media_publish still answered
// "Media ID is not available" / "The media is not ready for publishing"
// (code 9007, subcode 2207027) ~40s later. The run failed, nothing was
// posted, and the watchdog only re-dispatched it at 04:03 — the carousel
// went out at 4 AM instead of 19:30. Meta's own message says "please
// wait for a moment", so retry media_publish a few times with a growing
// delay instead of failing the whole run.
function isMediaNotReadyError(message: string): boolean {
  return message.includes("2207027");
}

const NOT_READY_RETRY_DELAYS_MS = [10_000, 20_000, 40_000];

export async function publishCarousel(
  config: InstagramClientConfig,
  containerCreationId: string,
  caption?: string,
  notReadyRetryDelaysMs: number[] = NOT_READY_RETRY_DELAYS_MS,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const { id } = await graphPost(`${config.igBusinessAccountId}/media_publish`, {
        creation_id: containerCreationId,
        access_token: config.accessToken,
      });
      return id;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (caption && isActivityThrottleError(message)) {
        const existingId = await findJustPublishedCarousel(config, caption);
        if (existingId) return existingId;
      }
      if (isMediaNotReadyError(message) && attempt < notReadyRetryDelaysMs.length) {
        await sleep(notReadyRetryDelaysMs[attempt]);
        // Never double-post: if a previous attempt actually went through
        // server-side, return that post instead of publishing again.
        if (caption) {
          const existingId = await findJustPublishedCarousel(config, caption, 300_000);
          if (existingId) return existingId;
        }
        continue;
      }
      throw err;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CONTAINER_POLL_INTERVAL_MS = 3000;
const CONTAINER_POLL_MAX_ATTEMPTS = 30; // ~90s ceiling

// Real bug found 2026-08-23 publishing a real 10-image carousel
// (no_te_la_pierdas): media_publish failed with "Media ID is not
// available" / "The media is not ready for publishing" (code 9007,
// subcode 2207027) — Instagram processes each carousel item
// asynchronously after createCarouselContainer, and a bigger carousel can
// outrun a naive create-then-publish sequence. A 6-image carousel
// (inauguracion, published successfully earlier the same day) only
// worked because it happened to finish processing in time. Polling the
// container's own status_code until FINISHED (Meta's documented pattern
// for this) makes publishing reliable regardless of carousel size.
export async function waitUntilContainerReady(
  config: InstagramClientConfig,
  containerCreationId: string,
  pollIntervalMs = CONTAINER_POLL_INTERVAL_MS,
): Promise<void> {
  for (let attempt = 0; attempt < CONTAINER_POLL_MAX_ATTEMPTS; attempt++) {
    const url = new URL(`${GRAPH_API_BASE}/${containerCreationId}`);
    url.searchParams.set("fields", "status_code");
    url.searchParams.set("access_token", config.accessToken);
    const res = await fetchRetryingConnectErrors(url);
    const body = await res.json();
    if (!res.ok) throw new Error(`Instagram Graph API error checking container status: ${JSON.stringify(body)}`);
    if (body.status_code === "FINISHED") return;
    if (body.status_code === "ERROR" || body.status_code === "EXPIRED") {
      throw new Error(`Instagram carousel container failed to process (status_code: ${body.status_code})`);
    }
    await sleep(pollIntervalMs);
  }
  throw new Error(`Instagram carousel container still not ready after ${CONTAINER_POLL_MAX_ATTEMPTS} status checks`);
}

// Full flow for one carousel post. Instagram creates each item
// sequentially server-side (it fetches image_url itself), so these run
// one at a time rather than in parallel — matches how the API is meant to
// be driven and keeps a failure on item N from firing extra requests for
// items after it.
export async function publishInstagramCarousel(
  config: InstagramClientConfig,
  imageUrls: string[],
  caption: string,
  pollIntervalMs = CONTAINER_POLL_INTERVAL_MS,
  mediaRetryDelayMs = MEDIA_DOWNLOAD_RETRY_DELAY_MS,
  // Handles to tag on each image, same order as imageUrls.
  tagsByImage: string[][] = [],
): Promise<string> {
  if (imageUrls.length < 2 || imageUrls.length > 10) {
    throw new Error(`Instagram carousels need 2-10 images, got ${imageUrls.length}`);
  }
  const itemIds: string[] = [];
  for (const [i, imageUrl] of imageUrls.entries()) {
    itemIds.push(await createTaggedCarouselItem(config, imageUrl, tagsByImage[i] ?? [], mediaRetryDelayMs));
  }
  const containerId = await createCarouselContainer(config, itemIds, caption);
  await waitUntilContainerReady(config, containerId, pollIntervalMs);
  return publishCarousel(config, containerId, caption);
}
