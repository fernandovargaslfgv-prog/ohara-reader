import { enqueue, suwayomiPrepare } from "@/services/offline/queue";
import { chapterKey, currentOfflineOwner, getOfflineLimit, listOfflineChapters, listOfflineJobs, offlineOwnerUsage, removeOfflineChapter, removeOfflineJob, saveOfflineJob, type OfflineDownloadJob } from "@/services/offline/storage";
import { adjacentChapter, type ChapterOption } from "@/components/reader/chapters";
import type { SuwayomiClient } from "@/services/suwayomi/client";

const COUNT = "ohara.downloads.ahead", CLEAN = "ohara.downloads.clean";
export const AHEAD = [0, 1, 3, 5, 10];
export const aheadCount = () => { const n = Number(localStorage.getItem(COUNT)); return AHEAD.includes(n) ? n : 0; };
export const setAheadCount = (n: number) => localStorage.setItem(COUNT, String(n));
export const cleansRead = () => localStorage.getItem(CLEAN) === "1";
export const setCleansRead = (on: boolean) => localStorage.setItem(CLEAN, on ? "1" : "0");

type Chapter = { id: string; isRead: boolean; title: string; pageCount: number };
/** The next unread chapters after the open one. */
export function nextChapters(options: ChapterOption[], read: Set<string>, current: string, count: number): string[] {
  const wanted: string[] = [];
  for (let next = adjacentChapter(options, current, 1); next && wanted.length < count; next = adjacentChapter(options, next.id, 1)) if (!read.has(next.id)) wanted.push(next.id);
  return wanted;
}
/** Removes this work's finished downloads, then saves the next chapters while there is room. */
export async function keepAhead(client: SuwayomiClient, serverId: string, work: { id: string; sourceId: string; title: string }, chapters: Chapter[], options: ChapterOption[], current: string) {
  const ownerId = currentOfflineOwner(), count = aheadCount();
  if (!ownerId || (!count && !cleansRead())) return;
  const identity = { ownerId, provider: "suwayomi" as const, serverId, sourceId: work.sourceId, workId: work.id };
  const read = new Set(chapters.filter((c) => c.isRead).map((c) => c.id));
  const saved = (await listOfflineChapters(ownerId)).filter((c) => c.serverId === serverId && c.workId === work.id);
  if (cleansRead()) for (const c of saved)
    if (c.status === "complete" && c.chapterId !== current && read.has(c.chapterId) && !c.pendingProgress) { await removeOfflineChapter(c.id, ownerId); await removeOfflineJob(c.id, ownerId); }
  if (!count || !navigator.onLine) return;
  // Leave room for the chapter being saved instead of failing halfway.
  if (await offlineOwnerUsage(ownerId) > getOfflineLimit(ownerId) * 0.95) return;
  const jobs = await listOfflineJobs(ownerId, { provider: "suwayomi", serverId, workId: work.id });
  const queued: OfflineDownloadJob[] = [], now = new Date().toISOString();
  for (const chapterId of nextChapters(options, read, current, count)) {
    const id = chapterKey({ ...identity, chapterId }), chapter = chapters.find((c) => c.id === chapterId)!;
    const job = jobs.find((j) => j.id === id);
    // Paused or cancelled by hand stays that way.
    if (saved.some((c) => c.id === id && c.status === "complete") || (job && job.status !== "failed" && job.status !== "complete")) continue;
    const next: OfflineDownloadJob = { id, ...identity, chapterId, title: `${work.title} · ${chapter.title}`, pageCount: chapter.pageCount || null, completedPages: 0, status: "queued", createdAt: now, updatedAt: now };
    await saveOfflineJob(next);
    queued.push(next);
  }
  if (queued.length) enqueue(queued, suwayomiPrepare(client, serverId), true);
}
