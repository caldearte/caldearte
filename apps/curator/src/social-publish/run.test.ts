import { test } from "node:test";
import assert from "node:assert/strict";
import { run, handlesByEvent, type CatalogHandles } from "./run.js";
import type { SocialEvent } from "./selection.js";

const hasLocalSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

test("run(): a Saturday-evening run (target Sunday, already covered by Thursday's weekend posts) exits without touching Instagram or Supabase", async () => {
  let publishCalled = false;
  await run({
    now: new Date("2026-08-08T22:30:00.000Z"), // Saturday 18:30 in Santiago
    supabase: undefined,
    instagramConfig: { igBusinessAccountId: "unused", accessToken: "unused" },
    publishInstagramCarouselFn: async () => {
      publishCalled = true;
      return "unused";
    },
  });
  assert.equal(publishCalled, false);
});

// Minimal fake Supabase client — just enough chainable surface for the 3
// selects run.ts actually makes (.from().select()[.eq()][.is()]), each
// resolving via the thenable `then` the same way the real client's query
// builder does when awaited directly.
function fakeSupabase(tables: Record<string, unknown[]>) {
  return {
    from(table: string) {
      const data = tables[table] ?? [];
      const builder = {
        select: () => builder,
        eq: () => builder,
        is: () => builder,
        gte: () => builder,
        in: () => builder,
        insert: async () => ({ error: new Error("dry run should never insert") }),
        then: (resolve: (v: { data: unknown[]; error: null }) => void) => resolve({ data, error: null }),
      };
      return builder;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double, not the real typed client
  } as any;
}

// A table's first select() fails `failCount` times (e.g. simulating the
// real "JWT issued at future" transient Supabase error seen 2026-09-02)
// before succeeding, to exercise run()'s retry loop.
function flakySupabase(tables: Record<string, unknown[]>, failingTable: string, failCount: number) {
  let calls = 0;
  return {
    from(table: string) {
      const data = tables[table] ?? [];
      const builder = {
        select: () => builder,
        eq: () => builder,
        is: () => builder,
        gte: () => builder,
        in: () => builder,
        insert: async () => ({ error: new Error("dry run should never insert") }),
        then: (resolve: (v: { data: unknown[] | null; error: Error | null }) => void) => {
          if (table === failingTable && calls < failCount) {
            calls++;
            resolve({ data: null, error: new Error("JWT issued at future") });
            return;
          }
          resolve({ data, error: null });
        },
      };
      return builder;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double, not the real typed client
  } as any;
}

test("run(): retries a transient Supabase read failure and still publishes", async () => {
  let publishCalled = false;
  const supabase = flakySupabase(
    {
      events: [
        {
          id: "e1",
          title: "Evento de prueba",
          artist: null,
          place_name: null,
          region_id: null,
          image_url: "https://example.com/a.jpg",
          description: null,
          sensitivity_tags: [],
          opening_datetime: "2026-08-04T20:00:00.000Z",
          opening_time_confirmed: true,
          run_start_date: null,
          run_end_date: null,
          freeform_location: "Santiago",
          source_type: "web",
          curation_status: "approved",
          removed_at: null,
        },
      ],
      regions: [],
      social_post_log: [],
    },
    "events",
    2,
  );
  await run({
    now: new Date("2026-08-04T12:00:00.000Z"),
    supabase,
    forceWindow: { start: "2026-08-04", end: "2026-08-04" },
    instagramConfig: { igBusinessAccountId: "unused", accessToken: "unused" },
    publishInstagramCarouselFn: async () => {
      publishCalled = true;
      return "unused";
    },
  });
  assert.equal(publishCalled, true);
});

test("run(): dry run + forceWindow exercises the real pipeline (selection, flyer URLs, credential check) without publishing or logging", async () => {
  let publishCalled = false;
  let verifyCalled = false;
  const supabase = fakeSupabase({
    events: [
      {
        id: "e1",
        title: "Evento de prueba",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/a.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-04T20:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        event_type: "inauguracion",
      },
    ],
    regions: [],
    social_post_log: [],
  });

  await run({
    supabase,
    now: new Date("2026-08-04T12:00:00.000Z"), // a Tuesday — would normally be a no-op
    forceWindow: { start: "2026-08-04", end: "2026-08-04" },
    dryRun: true,
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    verifyInstagramAccountFn: async () => {
      verifyCalled = true;
      return { username: "caldearte.oficial", mediaCount: 0 };
    },
    publishInstagramCarouselFn: async () => {
      publishCalled = true;
      return "should-not-be-called";
    },
  });

  assert.equal(verifyCalled, true, "dry run should still verify real Instagram credentials");
  assert.equal(publishCalled, false, "dry run should never actually publish");
});

test("run(): Sunday evening posts Monday+Tuesday — excludes Sunday (before) and Wednesday (after)", async () => {
  const supabase = fakeSupabase({
    events: [
      {
        id: "sunday-before",
        title: "Evento del domingo anterior",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/a.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-30T20:00:00.000Z", // Sunday
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        event_type: "inauguracion",
      },
      {
        id: "monday-in-window",
        title: "Evento del lunes",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/b.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T20:00:00.000Z", // Monday
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        event_type: "inauguracion",
      },
      {
        id: "tuesday-in-window",
        title: "Recorrido del martes",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/c.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-09-01T20:00:00.000Z", // Tuesday
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        event_type: "visita_guiada",
      },
      {
        id: "wednesday-after",
        title: "Evento del miércoles siguiente",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/d.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-09-02T20:00:00.000Z", // Wednesday
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        event_type: "inauguracion",
      },
    ],
    regions: [],
    social_post_log: [],
  });

  const published: { imageUrls: string[] }[] = [];
  await run({
    supabase,
    now: new Date("2026-08-30T22:30:00.000Z"), // Sunday 18:30 in Santiago
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    publishInstagramCarouselFn: async (_config, imageUrls) => {
      published.push({ imageUrls });
      return "fake-media-id";
    },
  });

  assert.equal(published.length, 1);
  const dynamicSlides = published[0].imageUrls.slice(0, -1); // last slide is always the fixed closing image
  assert.equal(dynamicSlides.length, 2, "only Monday+Tuesday events should be selected");
  assert.match(dynamicSlides[0], /title=Evento\+del\+lunes/);
  // Each slide carries its OWN event's flyer type — a mixed carousel.
  assert.match(dynamicSlides[0], /type=inauguracion/);
  assert.match(dynamicSlides[1], /title=Recorrido\+del\+martes/);
  assert.match(dynamicSlides[1], /type=visita_guiada/);
});


test("run(): @mentions each distinct Instagram-sourced venue in the caption, deduped, in first-seen order — Daniel 2026-08-23: gives the venue a direct incentive to reshare", async () => {
  const supabase = fakeSupabase({
    events: [
      {
        id: "e1",
        title: "Evento uno",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/a.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T20:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        source_account: "galeria_uno",
        event_type: "inauguracion",
      },
      {
        id: "e2",
        title: "Evento dos",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/b.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-09-01T20:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Providencia",
        source_account: null, // bright_source event — no Instagram handle at all
        event_type: "inauguracion",
      },
      {
        id: "e3",
        title: "Evento tres",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/c.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T20:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Valparaíso",
        source_account: "galeria_uno", // same account as e1 — must not be mentioned twice
        event_type: "inauguracion",
      },
    ],
    regions: [],
    social_post_log: [],
  });

  let capturedCaption = "";
  await run({
    supabase,
    now: new Date("2026-08-31T12:00:00.000Z"), // a Monday
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    publishInstagramCarouselFn: async (_config, _imageUrls, caption) => {
      capturedCaption = caption;
      return "fake-media-id";
    },
  });

  assert.match(capturedCaption, /Con: @galeria_uno$/);
  assert.equal(capturedCaption.match(/@galeria_uno/g)?.length, 1, "same account mentioned only once");
});

// Real signal, 2026-08-25: a tagged venue resshared and got a real reply,
// and the post's ARTIST (never tagged) still liked and thanked it
// publicly, unprompted, on their own — extended venue tagging to artists.
test("run(): @mentions the artist too when the source caption named one, combined with venue mentions in one deduped list", async () => {
  const supabase = fakeSupabase({
    events: [
      {
        id: "e1",
        title: "Evento uno",
        artist: "Artista Uno",
        place_name: null,
        region_id: null,
        image_url: "https://example.com/a.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T20:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        source_account: "galeria_uno",
        artist_instagram_handle: "artistauno",
        event_type: "inauguracion",
      },
      {
        id: "e2",
        title: "Evento dos",
        artist: "Artista Dos",
        place_name: null,
        region_id: null,
        image_url: "https://example.com/b.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T21:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Providencia",
        source_account: "galeria_dos",
        artist_instagram_handle: "galeria_dos", // same handle as the venue — must not repeat
        event_type: "inauguracion",
      },
    ],
    regions: [],
    social_post_log: [],
  });

  let capturedCaption = "";
  await run({
    supabase,
    now: new Date("2026-08-31T12:00:00.000Z"), // a Monday
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    publishInstagramCarouselFn: async (_config, _imageUrls, caption) => {
      capturedCaption = caption;
      return "fake-media-id";
    },
  });

  assert.match(capturedCaption, /@artistauno/);
  assert.match(capturedCaption, /@galeria_uno/);
  assert.match(capturedCaption, /@galeria_dos/);
  assert.equal(capturedCaption.match(/@galeria_dos/g)?.length, 1, "handle shared by venue and artist mentioned only once");
});

function oneEventSupabase(id: string) {
  return fakeSupabase({
    events: [
      {
        id,
        title: "Evento de prueba",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/a.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T20:00:00.000Z", // Monday
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        event_type: "inauguracion",
      },
    ],
    regions: [],
    social_post_log: [],
  });
}

test("run(): dry run verifies Facebook credentials too when configured, alongside Instagram", async () => {
  let facebookVerifyCalled = false;
  await run({
    supabase: oneEventSupabase("e1"),
    now: new Date("2026-08-31T12:00:00.000Z"), // a Monday
    dryRun: true,
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    verifyInstagramAccountFn: async () => ({ username: "caldearte.oficial", mediaCount: 0 }),
    facebookConfig: { pageId: "fake-page", accessToken: "fake-token" },
    verifyFacebookPageFn: async () => {
      facebookVerifyCalled = true;
      return { name: "Caldearte" };
    },
  });
  assert.equal(facebookVerifyCalled, true);
});

test("run(): dry run skips Facebook verification entirely when no Facebook config is present — stays backwards-compatible", async () => {
  let facebookVerifyCalled = false;
  await run({
    supabase: oneEventSupabase("e1"),
    now: new Date("2026-08-31T12:00:00.000Z"),
    dryRun: true,
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    verifyInstagramAccountFn: async () => ({ username: "caldearte.oficial", mediaCount: 0 }),
    verifyFacebookPageFn: async () => {
      facebookVerifyCalled = true;
      return { name: "Caldearte" };
    },
  });
  assert.equal(facebookVerifyCalled, false);
});

test("run(): publishes the same images to Facebook right after Instagram, when configured", async () => {
  let facebookImageUrls: string[] = [];
  let instagramImageUrls: string[] = [];
  await run({
    supabase: oneEventSupabase("e1"),
    now: new Date("2026-08-31T12:00:00.000Z"),
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    publishInstagramCarouselFn: async (_config, imageUrls) => {
      instagramImageUrls = imageUrls;
      return "fake-media-id";
    },
    facebookConfig: { pageId: "fake-page", accessToken: "fake-token" },
    publishFacebookPostFn: async (_config, imageUrls) => {
      facebookImageUrls = imageUrls;
      return "fake-facebook-post-id";
    },
  });
  assert.deepEqual(facebookImageUrls, instagramImageUrls);
});

// Daniel 2026-09-25, right after the first real Facebook post: the "Con:
// @handle" line names Instagram accounts (venue/artist) that don't exist
// on Facebook — posting it there would just be inert, unlinked "@handle"
// text with no real account behind it.
test("run(): Facebook's caption never includes Instagram's venue/artist @mentions, even when Instagram's does", async () => {
  const supabase = fakeSupabase({
    events: [
      {
        id: "e1",
        title: "Evento con fuente de Instagram",
        artist: null,
        place_name: null,
        region_id: null,
        image_url: "https://example.com/a.jpg",
        description: null,
        sensitivity_tags: [],
        opening_datetime: "2026-08-31T20:00:00.000Z",
        opening_time_confirmed: true,
        run_start_date: null,
        run_end_date: null,
        freeform_location: "Santiago",
        source_account: "galeria_uno",
        event_type: "inauguracion",
      },
    ],
    regions: [],
    social_post_log: [],
  });

  let instagramCaption = "";
  let facebookCaption = "";
  await run({
    supabase,
    now: new Date("2026-08-31T12:00:00.000Z"),
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    publishInstagramCarouselFn: async (_config, _imageUrls, caption) => {
      instagramCaption = caption;
      return "fake-media-id";
    },
    facebookConfig: { pageId: "fake-page", accessToken: "fake-token" },
    publishFacebookPostFn: async (_config, _imageUrls, caption) => {
      facebookCaption = caption;
      return "fake-facebook-post-id";
    },
  });

  assert.match(instagramCaption, /Con: @galeria_uno/);
  assert.doesNotMatch(facebookCaption, /@galeria_uno/);
  assert.doesNotMatch(facebookCaption, /Con:/);
});

test("run(): a Facebook posting failure is logged, not thrown — Instagram already published by that point and must not be undone", async () => {
  let instagramPublished = false;
  await assert.doesNotReject(
    run({
      supabase: oneEventSupabase("e1"),
      now: new Date("2026-08-31T12:00:00.000Z"),
      instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
      publishInstagramCarouselFn: async () => {
        instagramPublished = true;
        return "fake-media-id";
      },
      facebookConfig: { pageId: "fake-page", accessToken: "fake-token" },
      publishFacebookPostFn: async () => {
        throw new Error("Facebook Graph API error: something went wrong");
      },
    }),
  );
  assert.equal(instagramPublished, true);
});

test(
  "run(): publishes a mixed carousel for Monday, logs every published event (including what used to be exempt as 'inauguracion'), and a second run the same day doesn't repeat it",
  { skip: !hasLocalSupabase },
  async () => {
    const { getSupabaseClient } = await import("../lib/supabase-client.js");
    const client = getSupabaseClient();
    const TEST_REGION = "Comuna de Prueba Social Publish";
    const TEST_ADMIN_REGION = "Región de Prueba Social Publish";

    const { data: region, error: regionError } = await client
      .from("regions")
      .insert({ name: TEST_REGION, country: "Testland", language: "es", status: "active", admin_region_name: TEST_ADMIN_REGION })
      .select("id")
      .single();
    if (regionError) throw new Error(`Failed to seed test region: ${regionError.message}`);
    const regionId = region.id;

    try {
      const { error: eventsError } = await client.from("events").insert([
        {
          title: "Inauguración de prueba",
          freeform_location: TEST_REGION,
          region_id: regionId,
          curation_status: "approved",
          source: "discovered",
          event_type: "inauguracion",
          opening_datetime: "2026-08-31T20:00:00.000Z", // Monday — inside Monday's window (posted Sunday evening)
          image_url: "https://example.com/a.jpg",
        },
        {
          title: "Visita guiada de prueba",
          freeform_location: TEST_REGION,
          region_id: regionId,
          curation_status: "approved",
          source: "discovered",
          event_type: "visita_guiada",
          opening_datetime: "2026-08-31T15:00:00.000Z", // Monday noon — inside Monday's window
          image_url: "https://example.com/b.jpg",
        },
        {
          title: "Exposición fuera de alcance",
          freeform_location: TEST_REGION,
          region_id: regionId,
          curation_status: "approved",
          source: "discovered",
          event_type: "exposicion",
          run_start_date: "2026-08-01",
          run_end_date: "2026-09-01",
          image_url: "https://example.com/c.jpg",
        },
      ]);
      if (eventsError) throw new Error(`Failed to seed test events: ${eventsError.message}`);

      const published: { imageUrls: string[]; caption: string }[] = [];
      const now = new Date("2026-08-30T22:30:00.000Z"); // Sunday evening — posts Monday
      await run({
        supabase: client,
        now,
        instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
        publishInstagramCarouselFn: async (_config, imageUrls, caption) => {
          published.push({ imageUrls, caption });
          return `fake-media-id-${published.length}`;
        },
      });

      assert.equal(published.length, 1, "exactly one carousel, mixing both eligible event types");
      const dynamicSlides = published[0].imageUrls.slice(0, -1);
      assert.equal(dynamicSlides.length, 2, "inauguracion + visita_guiada, exposicion excluded");
      assert.equal(published[0].imageUrls.at(-1), "https://www.caldearte.com/social/ig-post-cierre.png");

      const { data: logRows, error: logError } = await client.from("social_post_log").select("post_type").eq("week_start", "2026-08-31");
      if (logError) throw new Error(`Failed to read social_post_log: ${logError.message}`);
      // Both events logged now, unlike the old scheme's "inauguracion never
      // logs, so it can repeat weekly" carve-out — that's exactly the
      // behavior this redesign removes.
      assert.deepEqual((logRows ?? []).map((r) => r.post_type).sort(), ["agenda", "agenda"]);

      // Running again the same day must not re-publish the same events —
      // permanent de-dup, not scoped to a single run.
      const secondRunPublished: unknown[] = [];
      await run({
        supabase: client,
        now,
        instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
        publishInstagramCarouselFn: async (_config, imageUrls, caption) => {
          secondRunPublished.push({ imageUrls, caption });
          return "should-not-happen";
        },
      });
      assert.equal(secondRunPublished.length, 0, "both events already logged — nothing left to post");
    } finally {
      await client.from("social_post_log").delete().eq("week_start", "2026-08-31");
      await client.from("instagram_posts").delete().eq("week_start", "2026-08-31");
      await client.from("events").delete().eq("region_id", regionId);
      await client.from("regions").delete().eq("id", regionId);
    }
  },
);

function eventRow(id: string, openingDatetime: string, eventType = "inauguracion", extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `Evento ${id}`,
    artist: null,
    place_name: null,
    region_id: null,
    image_url: `https://example.com/${id}.jpg`,
    description: null,
    sensitivity_tags: [],
    opening_datetime: openingDatetime,
    opening_time_confirmed: true,
    run_start_date: null,
    run_end_date: null,
    freeform_location: "Santiago",
    event_type: eventType,
    ...extra,
  };
}

async function publishOnce(supabase: unknown, now: Date) {
  const published: { imageUrls: string[]; caption: string }[] = [];
  await run({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double
    supabase: supabase as any,
    now,
    instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
    publishInstagramCarouselFn: async (_config, imageUrls, caption) => {
      published.push({ imageUrls, caption });
      return "fake-media-id";
    },
    sleepFn: async () => {},
  });
  return published;
}

test("run(): a carousel already published this evening makes a second run a no-op — a retry must never post the leftovers as a 2nd carousel", async () => {
  const supabase = fakeSupabase({
    events: [eventRow("e1", "2026-10-16T22:30:00.000Z")],
    regions: [],
    social_post_log: [],
    instagram_posts: [{ published_at: "2026-10-15T22:31:00.000Z" }],
  });
  const published = await publishOnce(supabase, new Date("2026-10-15T23:30:00.000Z")); // Thursday 20:30
  assert.equal(published.length, 0);
});




// fakeSupabase ignores filters; this one applies instagram_posts' gte, which
// is what decides whether an earlier carousel counts.
function supabaseWithPostsFrom(publishedAt: string[], events: unknown[]) {
  const base = fakeSupabase({ events, regions: ZONE_REGIONS, social_post_log: [] });
  return {
    from(table: string) {
      if (table !== "instagram_posts") return base.from(table);
      let rows = publishedAt;
      const builder = {
        select: () => builder,
        eq: () => builder,
        gte: (_column: string, since: string) => {
          rows = rows.filter((p) => p >= since);
          return builder;
        },
        insert: async () => ({ error: null }),
        then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
          resolve({ data: rows.map((published_at) => ({ published_at })), error: null }),
      };
      return builder;
    },
  };
}

test("run(): GitHub's schedule arriving the next morning, over 12h after the carousels went out on time, posts nothing", async () => {
  const events = [eventRow("rm", "2026-12-12T22:00:00.000Z", "inauguracion", inRm), eventRow("valpo", "2026-12-12T22:00:00.000Z", "inauguracion", inValpo)];
  const late = new Date("2026-12-11T12:09:52.000Z"); // Friday 09:09, when the real late run published
  const onTime = ["2026-12-10T22:30:10.000Z", "2026-12-10T23:10:30.000Z"]; // Thursday 19:30 and 20:10
  assert.equal((await publishOnce(supabaseWithPostsFrom(onTime, events), late)).length, 0);
  assert.equal((await publishOnce(supabaseWithPostsFrom(onTime.slice(0, 1), events), late)).length, 1, "regiones still missing → only that one");
});

test("run(): a late carousel from the previous window doesn't block this evening's, in summer or winter time", async () => {
  const summer = await publishOnce(
    supabaseWithPostsFrom(["2026-12-15T16:59:00.000Z"], [eventRow("a", "2026-12-16T22:00:00.000Z")]), // Tuesday 13:59
    new Date("2026-12-15T22:30:00.000Z"), // Tuesday 19:30 (UTC-3)
  );
  assert.equal(summer.length, 1);
  const winter = await publishOnce(
    supabaseWithPostsFrom(["2026-07-14T17:59:00.000Z"], [eventRow("b", "2026-07-15T23:00:00.000Z")]), // Tuesday 13:59
    new Date("2026-07-14T23:30:00.000Z"), // Tuesday 19:30 (UTC-4)
  );
  assert.equal(winter.length, 1);
});

test("run(): Tuesday evening posts Wednesday+Thursday and names both days in the caption", async () => {
  const supabase = fakeSupabase({
    events: [
      eventRow("miercoles", "2026-10-14T22:00:00.000Z"),
      eventRow("jueves", "2026-10-15T22:00:00.000Z"),
      eventRow("viernes", "2026-10-16T22:00:00.000Z"), // Thursday evening's window, not this one
    ],
    regions: [],
    social_post_log: [],
  });
  const published = await publishOnce(supabase, new Date("2026-10-13T22:30:00.000Z")); // Tuesday 19:30
  assert.equal(published.length, 1);
  assert.equal(published[0].imageUrls.length, 3);
  assert.match(published[0].caption, /^Este miércoles y jueves hay arte en Chile/);
});

test("run(): Monday, Wednesday, Friday and Saturday evenings are no-ops", async () => {
  for (const now of ["2026-10-12T22:30:00.000Z", "2026-10-14T22:30:00.000Z", "2026-10-16T22:30:00.000Z", "2026-10-17T22:30:00.000Z"]) {
    let publishCalled = false;
    await run({
      now: new Date(now),
      instagramConfig: { igBusinessAccountId: "unused", accessToken: "unused" },
      publishInstagramCarouselFn: async () => {
        publishCalled = true;
        return "unused";
      },
    });
    assert.equal(publishCalled, false, now);
  }
});

test("run(): a Monday-morning catch-up posts Sunday evening's Monday+Tuesday window", async () => {
  const supabase = fakeSupabase({
    events: [eventRow("lunes", "2026-10-12T22:00:00.000Z"), eventRow("martes", "2026-10-13T22:00:00.000Z")],
    regions: [],
    social_post_log: [],
  });
  const published = await publishOnce(supabase, new Date("2026-10-12T12:00:00.000Z")); // Monday 09:00
  assert.equal(published.length, 1);
  assert.equal(published[0].imageUrls.length, 3);
  assert.match(published[0].caption, /^Hoy y mañana hay arte en Chile/);
});

// The weekend's zones: region "rm" is the Región Metropolitana, "valpo" not.
const ZONE_REGIONS = [
  { id: "rm", name: "Providencia", admin_region_name: "Región Metropolitana de Santiago" },
  { id: "valpo", name: "Valparaíso", admin_region_name: "Valparaíso" },
];
const inRm = { region_id: "rm" };
const inValpo = { region_id: "valpo" };

test("run(): Thursday evening posts Friday to Sunday as two carousels — Santiago first, then regiones — each opening with its own cover, no closing slide", async () => {
  const supabase = fakeSupabase({
    events: [
      eventRow("jueves", "2026-10-15T23:00:00.000Z", "inauguracion", inRm), // Thursday 20:00 — 30 min away, too late to announce
      eventRow("viernes-rm", "2026-10-16T22:00:00.000Z", "inauguracion", inRm),
      eventRow("sabado-valpo", "2026-10-17T15:00:00.000Z", "visita_guiada", inValpo),
      eventRow("domingo-rm", "2026-10-18T19:00:00.000Z", "inauguracion", inRm),
      eventRow("lunes-valpo", "2026-10-19T22:00:00.000Z", "inauguracion", inValpo), // Sunday evening's window
    ],
    regions: ZONE_REGIONS,
    social_post_log: [],
  });
  const published = await publishOnce(supabase, new Date("2026-10-15T22:30:00.000Z")); // Thursday 19:30
  assert.equal(published.length, 2);
  const [santiago, regiones] = published;

  assert.equal(santiago.imageUrls[0], "https://www.caldearte.com/api/social/portada?zona=santiago&desde=2026-10-16&hasta=2026-10-18");
  assert.equal(santiago.imageUrls.length, 3, "cover + 2 events");
  assert.match(santiago.imageUrls[1], /title=Evento\+viernes-rm/);
  assert.match(santiago.imageUrls[2], /title=Evento\+domingo-rm/);
  assert.match(santiago.caption, /^Este fin de semana en Santiago:/);

  assert.equal(regiones.imageUrls[0], "https://www.caldearte.com/api/social/portada?zona=regiones&desde=2026-10-16&hasta=2026-10-18");
  assert.equal(regiones.imageUrls.length, 2, "cover + 1 event");
  assert.match(regiones.imageUrls[1], /title=Evento\+sabado-valpo/);
  assert.match(regiones.caption, /^Este fin de semana en regiones:/);
});

test("run(): the weekend carousels wait between each other, and a zone with nothing eligible is skipped without waiting", async () => {
  const waits: number[] = [];
  const publishedAt: number[] = [];
  const run2 = async (events: unknown[]) =>
    run({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double
      supabase: fakeSupabase({ events, regions: ZONE_REGIONS, social_post_log: [] }) as any,
      now: new Date("2026-10-15T22:30:00.000Z"),
      instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
      publishInstagramCarouselFn: async () => {
        publishedAt.push(waits.length);
        return "fake-media-id";
      },
      sleepFn: async (ms) => {
        waits.push(ms);
      },
    });

  await run2([eventRow("rm", "2026-10-17T22:00:00.000Z", "inauguracion", inRm), eventRow("valpo", "2026-10-17T22:00:00.000Z", "inauguracion", inValpo)]);
  assert.deepEqual(waits, [40 * 60_000]);
  assert.deepEqual(publishedAt, [0, 1], "the wait sits between the two posts");

  waits.length = 0;
  publishedAt.length = 0;
  await run2([eventRow("valpo", "2026-10-17T22:00:00.000Z", "inauguracion", inValpo)]);
  assert.deepEqual(waits, [], "nothing in Santiago — regiones goes out right away");
  assert.equal(publishedAt.length, 1);
});

test("run(): a retry after Santiago's weekend carousel went out posts only regiones; after both, nothing", async () => {
  const events = [eventRow("rm", "2026-10-17T22:00:00.000Z", "inauguracion", inRm), eventRow("valpo", "2026-10-17T22:00:00.000Z", "inauguracion", inValpo)];
  const now = new Date("2026-10-15T23:30:00.000Z"); // Thursday 20:30

  const one = await publishOnce(
    fakeSupabase({ events, regions: ZONE_REGIONS, social_post_log: [], instagram_posts: [{ published_at: "2026-10-15T22:31:00.000Z" }] }),
    now,
  );
  assert.equal(one.length, 1);
  assert.match(one[0].imageUrls[0], /zona=regiones/);

  const none = await publishOnce(
    fakeSupabase({
      events,
      regions: ZONE_REGIONS,
      social_post_log: [],
      instagram_posts: [{ published_at: "2026-10-15T22:31:00.000Z" }, { published_at: "2026-10-15T23:11:00.000Z" }],
    }),
    now,
  );
  assert.equal(none.length, 0);
});

test("run(): a Friday-morning catch-up posts Thursday evening's weekend window and drops events that already started", async () => {
  const supabase = fakeSupabase({
    events: [
      eventRow("mediodia", "2026-10-16T15:00:00.000Z", "inauguracion", inRm), // Friday 12:00 Santiago — already started at 13:00
      eventRow("tarde", "2026-10-16T22:30:00.000Z", "inauguracion", inRm), // Friday 19:30
    ],
    regions: ZONE_REGIONS,
    social_post_log: [],
  });
  const published = await publishOnce(supabase, new Date("2026-10-16T16:00:00.000Z")); // Friday 13:00
  assert.equal(published.length, 1);
  assert.equal(published[0].imageUrls.length, 2, "cover + 1 event");
  assert.match(published[0].imageUrls[1], /title=Evento\+tarde/);
});

test("run(): more than 9 weekend events in a zone → the cover says '+N más', counting every left-out event the site shows (no photo, sensitive, already posted too)", async () => {
  const saturday = (i: number) => `2026-10-17T${String(12 + i).padStart(2, "0")}:00:00.000Z`;
  const supabase = fakeSupabase({
    events: [
      ...Array.from({ length: 11 }, (_, i) => eventRow(`s${i}`, saturday(i), "inauguracion", { ...inRm, freeform_location: `Comuna ${i}` })),
      eventRow("sin-foto", "2026-10-18T18:00:00.000Z", "visita_guiada", { ...inRm, image_url: null }),
      eventRow("sensible", "2026-10-18T19:00:00.000Z", "inauguracion", { ...inRm, sensitivity_tags: ["memoria_dictadura"] }),
      eventRow("ya-posteado", "2026-10-18T20:00:00.000Z", "inauguracion", inRm),
      eventRow("lunes", "2026-10-19T22:00:00.000Z", "inauguracion", inRm), // outside the weekend window — not counted
      eventRow("expo", "2026-10-17T22:00:00.000Z", "exposicion", inRm), // not an opening/visita — not counted
      eventRow("valpo-sin-foto", "2026-10-17T22:00:00.000Z", "inauguracion", { ...inValpo, image_url: null }), // the other zone's — not counted
    ],
    regions: ZONE_REGIONS,
    social_post_log: [{ event_id: "ya-posteado" }],
  });
  const published = await publishOnce(supabase, new Date("2026-10-15T22:30:00.000Z")); // Thursday 19:30
  assert.equal(published.length, 1, "regiones has nothing postable");
  assert.equal(published[0].imageUrls.length, 10, "cover + 9 events");
  // 11 Saturday events − 9 shown = 2, + sin-foto + sensible + ya-posteado = 5
  assert.equal(published[0].imageUrls[0], "https://www.caldearte.com/api/social/portada?zona=santiago&desde=2026-10-16&hasta=2026-10-18&mas=5");
  assert.match(published[0].imageUrls.at(-1)!, /api\/social\/flyer/, "no closing slide");
});

test("run(): an event at 21:00 Santiago (00:00Z next day) belongs to its Santiago day, and one with no región goes in Santiago's carousel", async () => {
  const supabase = fakeSupabase({
    events: [
      eventRow("jueves-21h", "2026-10-16T00:00:00.000Z"), // Thursday 21:00 Santiago
      eventRow("domingo-21h", "2026-10-19T00:00:00.000Z"), // Sunday 21:00 Santiago
    ],
    regions: ZONE_REGIONS,
    social_post_log: [],
  });
  const published = await publishOnce(supabase, new Date("2026-10-15T22:30:00.000Z")); // Thursday 19:30
  assert.equal(published.length, 1);
  assert.match(published[0].imageUrls[0], /zona=santiago&desde=2026-10-15&hasta=2026-10-18/);
  assert.equal(published[0].imageUrls.length, 3);
  assert.match(published[0].imageUrls[1], /title=Evento\+jueves-21h/, "counted as that same Thursday evening, not as Friday");
  assert.match(published[0].imageUrls[2], /title=Evento\+domingo-21h/);
});

test("run(): Tuesday 17:00 opens with that evening's unannounced openings from 18:00, and the caption names the day", async () => {
  const events = [
    eventRow("martes-1730", "2026-12-22T20:30:00.000Z"), // 17:30 — before 18:00
    eventRow("martes-1800", "2026-12-22T21:00:00.000Z"),
    eventRow("martes-1900", "2026-12-22T22:00:00.000Z"),
    eventRow("sin-hora", "2026-12-22T22:00:00.000Z", "inauguracion", { opening_time_confirmed: false }),
    eventRow("ya-anunciada", "2026-12-22T23:00:00.000Z"),
    eventRow("miercoles", "2026-12-23T22:00:00.000Z"),
  ];
  const tables = { events, regions: [], social_post_log: [{ event_id: "ya-anunciada" }] };
  const [post] = await publishOnce(fakeSupabase(tables), new Date("2026-12-22T20:01:00.000Z")); // 17:01
  const titles = post.imageUrls.map((u) => new URL(u).searchParams.get("title")).filter(Boolean);
  assert.deepEqual(titles, ["Evento martes-1800", "Evento martes-1900", "Evento miercoles"]);
  assert.match(post.caption, /^Este martes, miércoles y jueves hay arte en Chile/);

  // Late fallback at 18:30: 18:00 is gone and 19:00 is too close.
  const [late] = await publishOnce(fakeSupabase(tables), new Date("2026-12-22T21:30:00.000Z"));
  assert.match(late.caption, /^Este miércoles y jueves hay arte en Chile/);
  assert.equal(late.imageUrls.length, 2, "Wednesday's event + closing slide, nothing from today");
});

test("run(): Thursday 17:00 adds that evening to the cover dates and caption, per zone — regiones counts from its own later publishing time", async () => {
  const thursday = (hourUtc: string) => `2026-12-17T${hourUtc}:00.000Z`;
  const published = await publishOnce(
    fakeSupabase({
      events: [
        eventRow("rm-18", thursday("21:00"), "inauguracion", inRm),
        eventRow("rm-sabado", "2026-12-19T22:00:00.000Z", "inauguracion", inRm),
        eventRow("valpo-18", thursday("21:00"), "inauguracion", inValpo), // 20 min after regiones goes out
        eventRow("valpo-sabado", "2026-12-19T22:00:00.000Z", "inauguracion", inValpo),
      ],
      regions: ZONE_REGIONS,
      social_post_log: [],
    }),
    new Date(thursday("20:00")),
  );
  assert.equal(published.length, 2);
  assert.match(published[0].imageUrls[0], /zona=santiago&desde=2026-12-17&hasta=2026-12-20$/);
  assert.match(published[0].imageUrls[1], /title=Evento\+rm-18/);
  assert.match(published[0].caption, /^Este jueves y fin de semana en Santiago:/);
  assert.match(published[1].imageUrls[0], /zona=regiones&desde=2026-12-18&hasta=2026-12-20$/);
  assert.equal(published[1].imageUrls.length, 2, "cover + Saturday only");
  assert.match(published[1].caption, /^Este fin de semana en regiones:/);
});

test("run(): Sunday's carousel and a next-morning catch-up never take in the posting day itself", async () => {
  const sunday = await publishOnce(
    fakeSupabase({ events: [eventRow("domingo", "2026-12-20T22:00:00.000Z"), eventRow("lunes", "2026-12-21T22:00:00.000Z")], regions: [], social_post_log: [] }),
    new Date("2026-12-20T20:00:00.000Z"),
  );
  assert.equal(sunday[0].imageUrls.length, 2);
  assert.match(sunday[0].caption, /^Este lunes y martes/);
  const catchUp = await publishOnce(
    fakeSupabase({ events: [eventRow("miercoles", "2026-12-23T22:00:00.000Z")], regions: [], social_post_log: [] }),
    new Date("2026-12-23T12:00:00.000Z"),
  );
  assert.match(catchUp[0].caption, /^Hoy y mañana/);
});

function handlesEvent(id: string, sourceAccount: string | null, artistInstagramHandle: string | null = null): SocialEvent {
  return { id, sourceAccount, artistInstagramHandle } as SocialEvent;
}
const catalogOf = (c: Partial<CatalogHandles> = {}): CatalogHandles => ({ venueByEvent: new Map(), artistsByEvent: new Map(), hidden: new Set(), ...c });

test("handlesByEvent: adds the catalog's artists, and its venue only when the event came from the web", () => {
  const events = [handlesEvent("ig", "cuenta_origen", "artista_uno"), handlesEvent("web", null)];
  const catalog = catalogOf({
    venueByEvent: new Map([["ig", "otro_espacio"], ["web", "galeria_web"]]),
    artistsByEvent: new Map([["ig", ["Artista_Uno", "artista_dos"]]]),
  });
  assert.deepEqual(handlesByEvent(events, catalog), [["cuenta_origen", "artista_uno", "artista_dos"], ["galeria_web"]]);
});

test("handlesByEvent: leaves out hidden accounts and malformed handles", () => {
  const catalog = catalogOf({ artistsByEvent: new Map([["e", ["oculta", "con espacio", "ok.artista"]]]), hidden: new Set(["oculta"]) });
  assert.deepEqual(handlesByEvent([handlesEvent("e", "galeria", "oculta")], catalog), [["galeria", "ok.artista"]]);
});

test("handlesByEvent: stops at 20, and a big group show doesn't use up the other events' room", () => {
  const many = Array.from({ length: 30 }, (_, i) => `colectiva${i}`);
  const result = handlesByEvent([handlesEvent("a", "galeria_a"), handlesEvent("b", "galeria_b", "artista_b")], catalogOf({ artistsByEvent: new Map([["a", many]]) }));
  assert.equal(result.flat().length, 20);
  assert.deepEqual(result[1], ["galeria_b", "artista_b"]);
});

test("run(): each slide carries its own event's tags; cover and closing slides carry none", async () => {
  const cases = [
    { now: "2026-10-13T22:30:00.000Z", opening: "2026-10-14T22:00:00.000Z", expected: [["galeria"], []] }, // Tuesday: closing slide last
    { now: "2026-10-15T22:30:00.000Z", opening: "2026-10-16T22:30:00.000Z", expected: [[], ["galeria"]] }, // Thursday: cover first
  ];
  for (const { now, opening, expected } of cases) {
    let tags: string[][] | undefined;
    let slides = 0;
    await run({
      supabase: fakeSupabase({ events: [eventRow("e1", opening, "inauguracion", { source_account: "galeria" })], regions: [], social_post_log: [] }),
      now: new Date(now),
      instagramConfig: { igBusinessAccountId: "fake-account", accessToken: "fake-token" },
      publishInstagramCarouselFn: async (_config, imageUrls, _caption, _poll, _retry, tagsByImage) => {
        slides = imageUrls.length;
        tags = tagsByImage;
        return "fake-media-id";
      },
      sleepFn: async () => {},
    });
    assert.deepEqual(tags, expected);
    assert.equal(slides, expected.length);
  }
});
