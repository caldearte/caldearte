// Haiku reads the press articles and lists the exhibitions they say opened.
// It never decides whether we had them (match.ts does, deterministically).
import type { PressPost } from "./press.js";

export const MODEL = "claude-haiku-5-5" as const;
const BATCH_SIZE = 8;
const CONCURRENCY = 4;

export interface PressExhibition {
  title: string;
  venue: string | null;
  comuna: string | null;
  artists: string[];
  openingDate: string; // YYYY-MM-DD
  link: string;
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export interface MessagesClient {
  messages: {
    create(params: Record<string, unknown>): Promise<{ content: Array<{ type: string; text?: string }>; usage: Usage }>;
  };
}

// The scope mirrors docs/curation-policy.md closely enough for a sample
// count; it is not the curation prompt and publishes nothing.
export const SYSTEM_PROMPT = `Lees noticias de prensa chilena y listas las exposiciones de artes visuales que inauguran en Chile.

Incluye: exposiciones, muestras, instalaciones, intervenciones y murales de arte visual (pintura, grabado, escultura, fotografía, textil, arte digital, etc.) abiertas al público en un lugar de Chile.

No incluyas:
- muestras de alumnos, escolares o de cierre de un taller o curso (las de egreso universitario sí se incluyen)
- ferias, festivales, conciertos, teatro, danza, cine, charlas, talleres, convocatorias, lanzamientos de libros
- muestras solo históricas, arqueológicas, científicas o patrimoniales, sin obra artística
- muestras religiosas, militares, de extrema derecha o de esoterismo, salvo que sean explícitamente críticas de esa institución
- exposiciones que la noticia solo menciona de pasada, por ejemplo en la biografía del artista

Para cada exposición entrega:
- article: el número de la noticia
- title: el nombre de la exposición, sin la palabra "exposición"; si no tiene nombre, el del artista
- venue: el lugar, o null
- comuna: la comuna de Chile donde está, o null
- artists: los nombres de los artistas (hasta 5)
- openingDate: la fecha de inauguración o de apertura al público, YYYY-MM-DD. Resuelve "este viernes" o "ayer" con la fecha de publicación de la noticia. Si el texto no permite saberla, null. No la inventes.

Responde solo con un arreglo JSON, sin texto alrededor. Si no hay ninguna, responde [].`;

export function buildUserContent(posts: PressPost[]): string {
  return posts.map((p, i) => `<noticia numero="${i + 1}" publicada="${p.date}">\n${p.title}\n${p.text}\n</noticia>`).join("\n\n");
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Drops anything malformed or undated instead of guessing: an exhibition
// without an opening date can't be placed in a month.
export function parseExhibitions(text: string, posts: PressPost[]): PressExhibition[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("la respuesta no trae un arreglo JSON");
  const raw: unknown = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(raw)) throw new Error("la respuesta no es un arreglo");
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return raw.flatMap((r: any) => {
    const post = posts[Number(r?.article) - 1];
    const title = str(r?.title);
    const openingDate = str(r?.openingDate);
    if (!post || !title || !openingDate || !ISO_DATE.test(openingDate)) return [];
    const artists = Array.isArray(r.artists) ? r.artists.map(str).filter((a: string | null): a is string => a !== null) : [];
    return [{ title, venue: str(r.venue), comuna: str(r.comuna), artists, openingDate, link: post.link }];
  });
}

export async function extractExhibitions(
  client: MessagesClient,
  posts: PressPost[],
  onUsage: (usage: Usage) => Promise<void>,
): Promise<{ exhibitions: PressExhibition[]; failedPosts: number }> {
  const exhibitions: PressExhibition[] = [];
  let failedPosts = 0;
  const starts = Array.from({ length: Math.ceil(posts.length / BATCH_SIZE) }, (_, n) => n * BATCH_SIZE);
  const readBatch = async (i: number) => {
    const batch = posts.slice(i, i + BATCH_SIZE);
    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 8000, // thinking counts toward it on Haiku 5.5
        output_config: { effort: "low" },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserContent(batch) }],
      });
      await onUsage(response.usage);
      exhibitions.push(...parseExhibitions(response.content.find((b) => b.type === "text")?.text ?? "", batch));
    } catch (err) {
      failedPosts += batch.length;
      console.error(`[coverage] batch ${i / BATCH_SIZE + 1} failed: ${(err as Error).message}`);
    }
  };
  for (let n = 0; n < starts.length; n += CONCURRENCY) await Promise.all(starts.slice(n, n + CONCURRENCY).map(readBatch));
  return { exhibitions, failedPosts };
}
