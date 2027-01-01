import { tr } from "@/i18n";

type Row = Record<string, unknown>;
const STATUS: Record<string, [string, string]> = {
  ONGOING: ["En publicación", "Ongoing"], COMPLETED: ["Finalizado", "Completed"], LICENSED: ["Licenciado", "Licensed"],
  PUBLISHING_FINISHED: ["Publicación terminada", "Publishing finished"], CANCELLED: ["Cancelado", "Cancelled"], ON_HIATUS: ["En pausa", "On hiatus"],
};
/** Empty when the source does not say. */
export const statusText = (status: unknown) => { const names = STATUS[String(status)]; return names ? tr(...names) : ""; };

const GENRES: Record<string, string> = {
  action: "Acción", adventure: "Aventura", comedy: "Comedia", drama: "Drama", fantasy: "Fantasía", horror: "Terror", mystery: "Misterio",
  psychological: "Psicológico", romance: "Romance", "sci-fi": "Ciencia ficción", "science fiction": "Ciencia ficción", "slice of life": "Vida cotidiana",
  sports: "Deportes", supernatural: "Sobrenatural", tragedy: "Tragedia", historical: "Histórico", "school life": "Vida escolar", school: "Escolar",
  "martial arts": "Artes marciales", "super power": "Superpoderes", superhero: "Superhéroes", mature: "Maduro", adult: "Adulto", crime: "Crimen",
  military: "Militar", music: "Música", cooking: "Cocina", magic: "Magia", "magical girls": "Chicas mágicas", monsters: "Monstruos", demons: "Demonios",
  vampires: "Vampiros", vampire: "Vampiros", zombies: "Zombis", ghosts: "Fantasmas", animals: "Animales", reincarnation: "Reencarnación", survival: "Supervivencia",
  "time travel": "Viajes en el tiempo", "video games": "Videojuegos", "virtual reality": "Realidad virtual", medical: "Medicina", philosophical: "Filosófico",
  "post-apocalyptic": "Postapocalíptico", aliens: "Extraterrestres", police: "Policías", "office workers": "Oficina", villainess: "Villana", war: "Guerra",
  "gender bender": "Cambio de género", "full color": "A color", "web comic": "Webcómic", "long strip": "Tira larga", "award winning": "Premiado",
  harem: "Harem", "reverse harem": "Harem inverso", ecchi: "Ecchi", shounen: "Shounen", shonen: "Shounen", seinen: "Seinen", shoujo: "Shoujo", josei: "Josei", isekai: "Isekai", mecha: "Mecha",
  "romantic comedy": "Comedia romántica", "battle / action": "Acción", "action / adventure": "Acción y aventura", adaptation: "Adaptación", anthology: "Antología", kids: "Infantil", family: "Familiar", parody: "Parodia", delinquents: "Delincuentes", thriller: "Suspense",
};
// Sources write them their own way: "accion", "Acción", "ACTION".
const genreKey = (genre: string) => genre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const KNOWN = new Map<string, [string, string]>();
for (const [en, es] of Object.entries(GENRES)) { const key = genreKey(es); if (!KNOWN.has(key)) KNOWN.set(key, [es, capital(en)]); }
for (const [en, es] of Object.entries(GENRES)) KNOWN.set(en, KNOWN.get(genreKey(es))!);
/** One name per genre, in the reader's language. */
export const genreText = (genre: string) => { const names = KNOWN.get(genreKey(genre)); return names ? tr(...names) : capital(genre.trim()); };
export function metadataValues(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).flatMap((item) => typeof item === "string" ? item.split(",") : []).map((item) => item.trim()).filter(Boolean);
}
export const genreNames = (value: unknown) => [...new Set(metadataValues(value).map(genreText))];

export function imagePath(value: unknown, base: string): string | null {
  if (typeof value !== "string" || !value) return null;
  try { const u = new URL(value, base); return ["http:", "https:"].includes(u.protocol) ? u.pathname : null; } catch { return null; }
}
/** Where to open a chapter. Unread but left on its last page means it was marked unread: it starts over.
 * The server keeps the old page because changing it there would make this the last chapter read. */
export const startPage = (c: Row) => { const page = Number(c.lastPageRead) || 0; return !c.isRead && Number(c.pageCount) > 0 && page >= Number(c.pageCount) - 1 ? 0 : page; };
export function percent(c: Row) {
  if (c.isRead) return 100;
  if (!(Number(c.pageCount) > 0) || c.lastPageRead == null) return null;
  return Math.max(0, Math.min(100, Math.round((startPage(c) + 1) * 100 / Number(c.pageCount))));
}
export const chapterText = (c: Row) => c.chapterNumber != null && Number(c.chapterNumber) >= 0 ? tr("Cap. ", "Ch. ") + c.chapterNumber : String(c.name || "");
