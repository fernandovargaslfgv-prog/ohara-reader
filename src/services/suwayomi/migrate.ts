import type { SuwayomiClient } from "@/services/suwayomi/client";

type Row = Record<string, unknown>;
const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const number = (chapter: Row) => { const value = Number(chapter.chapterNumber); return Number.isFinite(value) && value >= 0 ? value : null; };

/** Which chapters of the new source must be marked to match the old reading state. */
export function planMigration(oldChapters: Row[], newChapters: Row[]) {
  const read = new Set(oldChapters.filter(c => c.isRead).map(number));
  const bookmarked = new Set(oldChapters.filter(c => c.isBookmarked).map(number));
  const started = new Map(oldChapters.filter(c => !c.isRead && Number(c.lastPageRead) > 0).map(c => [number(c), Number(c.lastPageRead)]));
  const ids = (set: Set<number | null>) => newChapters.filter(c => number(c) !== null && set.has(number(c))).map(c => Number(c.id));
  return {
    read: ids(read),
    bookmarked: ids(bookmarked),
    started: newChapters.filter(c => number(c) !== null && started.has(number(c)) && !c.isRead && !(Number(c.lastPageRead) > started.get(number(c))!)).map(c => ({ id: Number(c.id), page: started.get(number(c))!, counted: Number(c.pageCount) > 0 })),
  };
}

/** Marks the chapters of the kept entry like the other one, categories included. */
export async function applyPlan(client: SuwayomiClient, toId: number, plan: ReturnType<typeof planMigration>, groups: Row[]) {
  const categories = groups.map(c => Number(c.id)).filter(id => id > 0);
  if (categories.length) await client.action("manga.categories", { id: toId, patch: { addToCategories: categories } });
  for (const ids of chunks(plan.read, 500)) await client.action("chapters.update", { ids, patch: { isRead: true } });
  for (const ids of chunks(plan.bookmarked, 500)) await client.action("chapters.update", { ids, patch: { isBookmarked: true } });
  for (const item of plan.started) {
    // The server cuts the page to the ones it knows, none until the chapter is opened once.
    if (!item.counted) await client.chapterPages(item.id).catch(() => undefined);
    await client.action("chapters.update", { ids: [item.id], patch: { lastPageRead: item.page } });
  }
}

/** Copy library entry, categories and reading state. The old entry is removed only on request and only at the end. */
export async function migrateManga(client: SuwayomiClient, fromId: number, toId: number, removeOld: boolean) {
  if (fromId === toId) throw new Error("same");
  const from = (await client.fetchManga(fromId)).fetchMangaAndChapters;
  const to = (await client.fetchManga(toId)).fetchMangaAndChapters;
  if (!to.chapters.length) throw new Error("empty");
  const plan = planMigration(from.chapters, to.chapters);
  await client.updateLibrary(toId, true);
  await applyPlan(client, toId, plan, (from.manga.categories as { nodes?: Row[] } | undefined)?.nodes || []);
  if (removeOld) await client.updateLibrary(fromId, false);
  return { read: plan.read.length, total: to.chapters.length };
}
