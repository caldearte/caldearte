import { test } from "node:test";
import assert from "node:assert/strict";
import { rehostImage, isBlankJpeg, jpegDimensions, type ImageFetchLike } from "./image-rehost.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@caldearte/shared-types";

function stubFetch(opts: { ok?: boolean; contentType?: string; bytes?: number }): ImageFetchLike {
  const { ok = true, contentType = "image/jpeg", bytes = 1024 } = opts;
  return async () => ({
    ok,
    headers: { get: (name: string) => (name === "content-type" ? contentType : null) },
    arrayBuffer: async () => new ArrayBuffer(bytes),
  });
}

function stubClient(opts: { uploadError?: string; publicUrl?: string } = {}): {
  client: SupabaseClient<Database>;
  uploadCalls: Array<{ path: string; contentType: string | undefined }>;
} {
  const uploadCalls: Array<{ path: string; contentType: string | undefined }> = [];
  const storage = {
    from: (_bucket: string) => ({
      upload: async (path: string, _buffer: ArrayBuffer, options: { contentType?: string }) => {
        uploadCalls.push({ path, contentType: options.contentType });
        if (opts.uploadError) return { error: { message: opts.uploadError } };
        return { error: null };
      },
      getPublicUrl: (path: string) => ({
        data: { publicUrl: opts.publicUrl ?? `https://project.supabase.co/storage/v1/object/public/event-images/${path}` },
      }),
    }),
  };
  return { client: { storage } as unknown as SupabaseClient<Database>, uploadCalls };
}

test("rehostImage uploads a valid image and returns its new public URL", async () => {
  const { client, uploadCalls } = stubClient();
  const result = await rehostImage("https://scontent.cdninstagram.com/afiche.jpg", client, stubFetch({}));
  assert.match(result ?? "", /^https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/event-images\/.+\.jpg$/);
  assert.equal(uploadCalls.length, 1);
  assert.equal(uploadCalls[0].contentType, "image/jpeg");
});

test("rehostImage returns null on a non-2xx response, without attempting an upload", async () => {
  const { client, uploadCalls } = stubClient();
  const result = await rehostImage("https://scontent.cdninstagram.com/gone.jpg", client, stubFetch({ ok: false }));
  assert.equal(result, null);
  assert.equal(uploadCalls.length, 0);
});

test("rehostImage returns null for an unrecognized content type — never guesses an extension", async () => {
  const { client, uploadCalls } = stubClient();
  const result = await rehostImage("https://scontent.cdninstagram.com/video.mp4", client, stubFetch({ contentType: "video/mp4" }));
  assert.equal(result, null);
  assert.equal(uploadCalls.length, 0);
});

test("rehostImage returns null for an empty or oversized body, without uploading", async () => {
  const { client: emptyClient, uploadCalls: emptyCalls } = stubClient();
  assert.equal(await rehostImage("https://x.com/a.jpg", emptyClient, stubFetch({ bytes: 0 })), null);
  assert.equal(emptyCalls.length, 0);

  const { client: hugeClient, uploadCalls: hugeCalls } = stubClient();
  assert.equal(await rehostImage("https://x.com/a.jpg", hugeClient, stubFetch({ bytes: 9 * 1024 * 1024 })), null);
  assert.equal(hugeCalls.length, 0);
});

test("rehostImage returns null when the Storage upload itself fails", async () => {
  const { client } = stubClient({ uploadError: "bucket not found" });
  const result = await rehostImage("https://x.com/a.jpg", client, stubFetch({}));
  assert.equal(result, null);
});

test("rehostImage returns null when the fetch itself throws, never bubbling the error", async () => {
  const { client } = stubClient();
  const throwing: ImageFetchLike = async () => {
    throw new Error("network error");
  };
  const result = await rehostImage("https://x.com/a.jpg", client, throwing);
  assert.equal(result, null);
});

// A JPEG header with only a start-of-frame segment, padded to `totalBytes`.
function fakeJpeg(width: number, height: number, totalBytes: number): Uint8Array {
  const bytes = new Uint8Array(totalBytes);
  bytes.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc2, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff]);
  return bytes;
}

test("isBlankJpeg flags a single-color frame by its bytes per pixel, as measured on real ones", () => {
  // The real black reel cover from 2026-12-20: 640x1136, 2,619 bytes.
  assert.deepEqual(jpegDimensions(fakeJpeg(640, 1136, 2619)), { width: 640, height: 1136 });
  assert.equal(isBlankJpeg(fakeJpeg(640, 1136, 2619)), true);
  assert.equal(isBlankJpeg(fakeJpeg(1080, 1920, 7113)), true);
  // The lightest real images in the bucket: a dark 640x640 flyer and a 234x234 thumbnail.
  assert.equal(isBlankJpeg(fakeJpeg(640, 640, 13754)), false);
  assert.equal(isBlankJpeg(fakeJpeg(234, 234, 11745)), false);
  // Not a JPEG at all: kept, as before.
  assert.equal(isBlankJpeg(new Uint8Array(1024)), false);
});

test("rehostImage skips a blank frame without uploading it", async () => {
  const { client, uploadCalls } = stubClient();
  const blank = fakeJpeg(640, 1136, 2619);
  const fetchBlank: ImageFetchLike = async () => ({
    ok: true,
    headers: { get: (name: string) => (name === "content-type" ? "image/jpeg" : null) },
    arrayBuffer: async () => blank.buffer as ArrayBuffer,
  });
  assert.equal(await rehostImage("https://scontent.cdninstagram.com/reel-cover.jpg", client, fetchBlank), null);
  assert.equal(uploadCalls.length, 0);
});
