import type { SuwayomiClient } from "./client";
import { loanOf, saveLoan } from "./borrowed";
import { reportSource, worthAsking } from "./sourceHealth";
import { otherTitles, sameTitle, searchable } from "@/services/catalog/titles";

type Row = Record<string, unknown>;
export type Source = { id: string; name: string; displayName?: string; lang: string };
type Wanted = { title: string; sourceId: string; /** Name of another source that just failed. */ skip?: string };
export type Rescued = { sourceId: string; source: string; mangaId: number; pages: string[] };
export type Filling = { sourceId: string; source: string; mangaId: number; has: number };
const WORKERS = 4;
const language = (lang: string) => lang.toLowerCase().split("-")[0];

/** Finds the same work in one source, also under its other names. */
async function matchIn(client: SuwayomiClient, server: string, source: Source, title: string, others: () => Promise<string[]>, stop: () => boolean): Promise<Row | undefined> {
  const look = async (query: string) => {
    try {
      const { mangas } = (await client.browse(source.id, "SEARCH", 1, query)).fetchSourceManga;
      reportSource(server, source.id);
      return mangas as Row[];
    } catch (error) {
      reportSource(server, source.id, error instanceof Error ? error.message : String(error), source.displayName || source.name);
      throw error;
    }
  };
  const among = (list: Row[], names: string[]) => list.find((m) => names.some((name) => sameTitle(m.title, name)));
  const first = await look(title), exact = among(first, [title]);
  if (exact || stop()) return exact;
  const names = await others(), known = among(first, names);
  if (known) return known;
  for (const query of searchable(names)) {
    if (stop()) return undefined;
    const match = among(await look(query), [title, ...names]);
    if (match) return match;
  }
  return undefined;
}
/** The same work in the given sources, in order of preference. */
export async function findWork(client: SuwayomiClient, server: string, sources: Source[], title: string, signal: AbortSignal): Promise<{ mangaId: number; title: string; source: string; inLibrary: boolean } | null> {
  let names: Promise<string[]> | undefined;
  const others = () => (names ??= otherTitles(title, signal));
  for (let at = 0; at < sources.length && !signal.aborted; at += WORKERS) {
    const hits = await Promise.all(sources.slice(at, at + WORKERS).map(async (source) => {
      const match = await matchIn(client, server, source, title, others, () => signal.aborted).catch(() => undefined);
      return match ? { mangaId: Number(match.id), title: String(match.title), source: source.displayName || source.name, inLibrary: Boolean(match.inLibrary) } : null;
    }));
    const hit = hits.find((h) => h?.inLibrary) || hits.find(Boolean);
    if (hit) return hit;
  }
  return null;
}
/** Visits the other installed sources of the same language. The library is never touched. */
async function visit(client: SuwayomiClient, server: string, wanted: Wanted, signal: AbortSignal, over: () => boolean, check: (source: Source, match: Row) => Promise<void>) {
  const all = (await client.sources(wanted.sourceId)).sources.nodes as unknown as Source[];
  const lang = language(all.find((s) => String(s.id) === wanted.sourceId)?.lang || "");
  if (!lang) return;
  const queue = worthAsking(all.filter((s) => String(s.id) !== wanted.sourceId && (s.displayName || s.name) !== wanted.skip && language(s.lang) === lang && String(s.id) !== "0"), server);
  let names: Promise<string[]> | undefined;
  const others = () => (names ??= otherTitles(wanted.title, signal));
  const worker = async () => {
    for (let source = queue.shift(); source && !over(); source = queue.shift())
      try { const match = await matchIn(client, server, source, wanted.title, others, over); if (match && !over()) await check(source, match); } catch { /* try the next one */ }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
}
/** Some sources list pages they no longer serve, so the first one is really loaded. */
async function servedPages(client: SuwayomiClient, chapterId: number, signal: AbortSignal) {
  const pages = (await client.chapterPages(chapterId)).fetchChapterPages.pages.filter((p) => typeof p === "string" && p);
  if (pages.length) await client.image(pages[0], signal);
  return pages;
}
/** One chapter from a copy already known to work. */
export async function chapterFrom(client: SuwayomiClient, copy: { mangaId: number; sourceId: string; source: string }, number: number, signal: AbortSignal): Promise<Rescued | null> {
  const known = await client.graphql<{ chapters?: { nodes?: Row[] } }>("query OharaCopyChapter($id:Int!,$n:Float!){chapters(first:1,filter:{mangaId:{equalTo:$id},chapterNumber:{equalTo:$n}}){nodes{id chapterNumber}}}", { id: copy.mangaId, n: number }).catch(() => null);
  let chapter = known?.chapters?.nodes?.find((c) => Number(c.chapterNumber) === number);
  if (!chapter) chapter = (await client.fetchManga(copy.mangaId)).fetchMangaAndChapters.chapters.find((c) => Number(c.chapterNumber) === number);
  if (!chapter || signal.aborted) return null;
  const pages = await servedPages(client, Number(chapter.id), signal);
  return pages.length && !signal.aborted ? { mangaId: copy.mangaId, sourceId: copy.sourceId, source: copy.source, pages } : null;
}
/** Looks for one chapter in the other sources. The first that really serves it wins. */
export async function findElsewhere(client: SuwayomiClient, server: string, wanted: Wanted & { number: number }, signal: AbortSignal): Promise<Rescued | null> {
  if (!wanted.title || !Number.isFinite(wanted.number) || wanted.number < 0) return null;
  let found: Rescued | null = null;
  const over = () => Boolean(found) || signal.aborted;
  await visit(client, server, wanted, signal, over, async (source, match) => {
    const { chapters } = (await client.fetchManga(Number(match.id))).fetchMangaAndChapters;
    const chapter = chapters.find((c) => Number(c.chapterNumber) === wanted.number);
    if (!chapter || over()) return;
    const pages = await servedPages(client, Number(chapter.id), signal);
    if (pages.length && !over()) found = { mangaId: Number(match.id), sourceId: source.id, source: source.displayName || source.name, pages };
  });
  return signal.aborted ? null : found;
}
/** The source that has most of the missing chapters; stops early when one has them all. */
export async function findFilling(client: SuwayomiClient, server: string, wanted: Wanted, missing: number[], signal: AbortSignal): Promise<Filling | null> {
  const need = new Set(missing);
  let best: Filling | null = null;
  const has = () => best?.has ?? 0, over = () => signal.aborted || has() >= need.size;
  if (!wanted.title || !need.size) return null;
  await visit(client, server, wanted, signal, over, async (source, match) => {
    const { chapters } = (await client.fetchManga(Number(match.id))).fetchMangaAndChapters;
    const useful = new Map(chapters.filter((c) => need.has(Number(c.chapterNumber))).map((c) => [Number(c.chapterNumber), c]));
    if (useful.size <= has() || over()) return;
    // One broken chapter says nothing about the rest: try a few spread over the list.
    const list = [...useful.values()], samples = [...new Set([0.5, 0.2, 0.8].map((at) => list[Math.floor(list.length * at)]))];
    let works = false;
    for (const sample of samples) {
      if (works || over()) break;
      works = await servedPages(client, Number(sample.id), signal).then((pages) => pages.length > 0, () => false);
    }
    if (works && useful.size > has()) best = { mangaId: Number(match.id), sourceId: source.id, source: source.displayName || source.name, has: useful.size };
  });
  return signal.aborted ? null : best;
}
const RETRY_MS = 30 * 60000;
const nowhere = new Map<string, number>();
/** For downloads: the same chapter from the copy that already worked, or from a source that has it. */
export async function copyOfChapter(client: SuwayomiClient, server: string, chapterId: number): Promise<Rescued | null> {
  const { chapter } = await client.graphql<{ chapter?: { chapterNumber: number; manga: Row } }>("query OharaChapterWork($id:Int!){chapter(id:$id){chapterNumber manga{id title sourceId thumbnailUrl inLibrary}}}", { id: chapterId });
  const number = Number(chapter?.chapterNumber), work = chapter?.manga, { signal } = new AbortController();
  if (!work || !(number >= 0)) return null;
  const loan = loanOf(server, work.id), known = loan && await chapterFrom(client, loan, number, signal).catch(() => null);
  if (known) return known;
  // A whole queue of the same work must not search every source once per chapter.
  const key = server + ":" + work.id;
  if (Date.now() - (nowhere.get(key) || 0) < RETRY_MS) return null;
  const hit = await findElsewhere(client, server, { title: String(work.title), number, sourceId: String(work.sourceId) }, signal);
  if (!hit) { nowhere.set(key, Date.now()); return null; }
  if (!loan?.fill) saveLoan(server, work, { mangaId: hit.mangaId, sourceId: hit.sourceId, source: hit.source });
  return hit;
}
