import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBrightSourceBlock, curateBrightSourceItems, isOpeningCalendar, type EventCandidate, type MessagesClient } from "./discover.js";
import type { BrightSourceItem } from "./extractors.js";
import { buildSeenKeys, findExistingMatch, type ExistingEventInfo } from "./run.js";

// A post listing many openings (galería Réplica's degree cycle, 2026-11-26)
// becomes one event per date. Shapes from real posts, artists' names invented.

const CALENDAR = `CICLO DE EXPOSICIONES DE EGRESO 2026–2027

El ciclo contempla 16 exposiciones individuales y colectivas.

// DICIEMBRE

02/12 — Ana Pérez · Luis Soto
04/12 — Eva Díaz
// ENERO 2027
05/01 — Juan Rojas · Marta Vidal

Todas las inauguraciones se realizarán a las 18:00 hrs.`;

test("detects a calendar of openings, in numbers or in words", () => {
  assert.equal(isOpeningCalendar(CALENDAR), true);
  assert.equal(
    isOpeningCalendar("Próximas inauguraciones\n📅 Martes 5 de enero, 19:00 h: Marea baja\n📅 19 de enero: Piedra viva\n• 2 de febrero: Cuerpo textil"),
    true,
  );
});

test("one show's programme or opening days are not a calendar", () => {
  const programme =
    "“La infancia” es la exposición de un coleccionista\n✨ Viernes 11 de diciembre, 18:00 h — Inauguración\n✨ Sábado 12 de diciembre, 16:00 h — Conversatorio\n✨ Domingo 13 de diciembre — Visita guiada";
  const days = "Les invitamos a la exposición\n* Jueves 15 de octubre | 17:00 hrs.\n* Viernes 16 de octubre | 17:00 hrs.\n* Jueves 22 de octubre | 17:00 hrs.";
  assert.equal(isOpeningCalendar(programme), false);
  assert.equal(isOpeningCalendar(days), false);
});

test("several shows on one date, workshops and empty captions are not a calendar", () => {
  assert.equal(isOpeningCalendar("¡Hoy inauguramos cuatro nuevas exposiciones!\nDel 7 al 29 de noviembre\n7 de noviembre: Periplo"), false);
  assert.equal(isOpeningCalendar("TALLERES DE VERANO\n05/01 — Acuarela\n07/01 — Grabado\n12/01 — Cerámica"), false);
  assert.equal(isOpeningCalendar("Visita nuestras exposiciones\n10-12 hrs martes\n11-13 hrs jueves\n10.00 a 18.00 viernes\n15:30 sábado"), false);
  assert.equal(isOpeningCalendar("Conoce las tres exposiciones:\nDesde el 23 de octubre al 28 de noviembre\nDesde el 30 de octubre\nDesde el 27 de octubre"), false);
  assert.equal(isOpeningCalendar(null), false);
});

function item(title: string, description: string): BrightSourceItem {
  return {
    title,
    sourceUrl: `https://www.instagram.com/p/${title}/`,
    imageUrl: null,
    description,
    location: null,
    placeName: null,
    structuredStartDate: null,
    structuredEndDate: null,
    rawDateText: "",
  } as BrightSourceItem;
}

test("only the calendar's own item carries the hint", () => {
  const blocks = buildBrightSourceBlock([item("A", CALENDAR), item("B", "Una exposición")]).split("\n\n[1]");
  assert.match(blocks[0], /Aviso del código/);
  assert.doesNotMatch(blocks[1], /Aviso del código/);
});

const VENUE = "Galería Réplica UACh";
const POST = "https://www.instagram.com/p/calendario/";

function show(title: string, openingDatetime: string | null): EventCandidate {
  return {
    title,
    eventType: "inauguracion",
    placeName: VENUE,
    location: "Valdivia",
    sourceUrl: POST,
    openingDatetime,
    openingTimeConfirmed: true,
    runStartDate: null,
    runEndDate: null,
    status: "approved",
  } as EventCandidate;
}

function afterInserting(c: EventCandidate) {
  const row = { ...c, id: "1" } as unknown as ExistingEventInfo;
  return { seen: buildSeenKeys([row]), batch: new Map([[POST, [row]]]) };
}

test("shows of one calendar share the cycle's words and are still different shows", () => {
  const { seen, batch } = afterInserting(show("Exposición de egreso Artes Visuales UACh: Ana Pérez", "2026-12-02T21:00:00.000Z"));
  const other = show("Exposición de egreso Artes Visuales UACh: Eva Díaz", "2026-12-04T21:00:00.000Z");
  assert.equal(findExistingMatch(other, seen, batch).existingMatch, undefined);
});

test("without a second opening day, shared words still mean the same show", () => {
  const { seen, batch } = afterInserting(show("Paisajes devorados del sur", "2026-12-02T21:00:00.000Z"));
  const sameDay = show("Paisajes devorados: inauguración con la artista", "2026-12-02T21:00:00.000Z");
  const subset = show("Paisajes devorados", "2026-12-04T21:00:00.000Z");
  const talk = { ...show("Paisajes devorados: conversatorio", "2026-12-04T21:00:00.000Z"), eventType: "exposicion" } as EventCandidate;
  for (const c of [sameDay, subset, talk]) assert.ok(findExistingMatch(c, seen, batch).existingMatch, c.title);
});

function row(index: number) {
  return { index, status: "approved", title: `Muestra ${index}`, curationReasoning: "ok", location: "Santiago", runStartDate: "2026-09-01", runEndDate: "2026-09-30" };
}

// Answers in full only when the chunk has at most `fits` items.
function clientThatFits(fits: number, stopReason: string) {
  const sizes: number[] = [];
  const client = {
    messages: {
      create: async (params: { messages: Array<{ content: string }> }) => {
        const count = (params.messages[0].content.match(/^\[\d+\]/gm) ?? []).length;
        sizes.push(count);
        const usage = { input_tokens: 10, output_tokens: 5 };
        if (count > fits) return { content: [{ type: "text", text: "```json\n[{" }], stop_reason: stopReason, usage };
        const rows = Array.from({ length: count }, (_, i) => row(i));
        return { content: [{ type: "text", text: "```json\n" + JSON.stringify(rows) + "\n```" }], stop_reason: "end_turn", usage };
      },
    },
  } as unknown as MessagesClient;
  return { client, sizes };
}

const five = Array.from({ length: 5 }, (_, i) => item(`post${i}`, "Una exposición"));

test("a chunk cut off by max_tokens is retried in two halves, keeping order and cost", async () => {
  const { client, sizes } = clientThatFits(3, "max_tokens");
  const { candidates, usage } = await curateBrightSourceItems(client, five, "enero 2027");
  assert.deepEqual(sizes, [5, 3, 2]);
  assert.deepEqual(candidates.map((c) => c.sourceUrl), five.map((i) => i.sourceUrl));
  assert.equal(usage.inputTokens, 30);
});

test("halves are not split again, and other failures are not retried", async () => {
  const runaway = clientThatFits(0, "max_tokens");
  assert.equal((await curateBrightSourceItems(runaway.client, five, "enero 2027")).candidates.length, 0);
  assert.equal(runaway.sizes.length, 3);
  const malformed = clientThatFits(0, "end_turn");
  await curateBrightSourceItems(malformed.client, five, "enero 2027");
  assert.equal(malformed.sizes.length, 1);
});
