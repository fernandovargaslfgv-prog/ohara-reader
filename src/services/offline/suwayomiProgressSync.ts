import { acknowledgeOfflineProgress, getOfflineChapter, listOfflineChapters, markOfflineProgressConflict, type OfflineChapter } from "@/services/offline/storage";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { loadSuwayomiServers, normalizeSuwayomiUrl, type SuwayomiServer } from "@/services/suwayomi/servers";

type ReconcileResult = "synced" | "conflict" | "pending" | "skipped";
const inFlight = new Map<string, Promise<ReconcileResult>>();

/** Reconcile one owner-scoped offline position, acknowledging only after a read-back confirms it. */
export function reconcileSuwayomiOfflineProgress(ownerId: string, id: string, server: SuwayomiServer, client = new SuwayomiClient(server)): Promise<ReconcileResult> {
  const key = `${ownerId}\u001f${server.url}\u001f${id}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const task = reconcile(ownerId, id, server, client).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

async function reconcile(ownerId: string, id: string, server: SuwayomiServer, client: SuwayomiClient): Promise<ReconcileResult> {
  if (!ownerId) return "skipped";
  const local = await getOfflineChapter(id, ownerId);
  if (!local || local.ownerId !== ownerId || local.provider !== "suwayomi" || local.status !== "complete" || !local.pendingProgress || local.lastPage == null) return "skipped";
  if (!sameServer(local, server)) return "skipped";
  if (!Number.isInteger(local.lastPage) || local.lastPage < 0 || local.lastPage >= local.pageCount) return "pending";

  await client.status();
  let { chapter, borrowed } = await remoteChapter(client, local);
  if (!chapter) return "pending";
  let remotePage = Number(chapter.lastPageRead ?? 0);
  if (!Number.isInteger(remotePage) || remotePage < 0) return "pending";
  // Marked unread after finishing it: reading again from the start is not a conflict.
  if (chapter.isRead === false && remotePage >= local.pageCount - 1 && remotePage > local.lastPage) remotePage = -1;
  if (remotePage > local.lastPage) return ahead(local);
  const completed = local.readerCompleted ?? (local.lastPage >= local.pageCount - 1);
  if (remotePage < local.lastPage || (completed && chapter.isRead === false)) {
    await client.saveProgress(Number(local.chapterId), local.lastPage, completed || Boolean(chapter.isRead));
    ({ chapter, borrowed } = await remoteChapter(client, local));
    if (!chapter) return "pending";
    remotePage = Number(chapter.lastPageRead ?? 0);
    if (!Number.isInteger(remotePage) || remotePage < 0) return "pending";
    if (remotePage > local.lastPage) return ahead(local);
    if (remotePage !== local.lastPage || (completed && chapter.isRead === false)) return "pending";
  }
  // Equality is a valid read-back confirmation, including an idempotent retry after a lost response.
  if (!await acknowledgeOfflineProgress(id, local)) return "pending";
  if (completed) void client.trackRead(Number(local.workId), borrowed);
  return "synced";
}

/** The reader may have moved on while the server answered: then its newer page is our own and the next pass confirms it. */
async function ahead(local: OfflineChapter): Promise<ReconcileResult> {
  const now = await getOfflineChapter(local.id, local.ownerId);
  if (!now || now.lastPage !== local.lastPage || now.progressUpdatedAt !== local.progressUpdatedAt) return "skipped";
  await markOfflineProgressConflict(local.id);
  return "conflict";
}

/** A chapter borrowed from another source is not in the work's own list: ask for it by id. */
async function remoteChapter(client: SuwayomiClient, local: OfflineChapter): Promise<{ chapter?: Record<string, unknown>; borrowed?: number }> {
  const listed = ((await client.fetchManga(Number(local.workId))).fetchMangaAndChapters?.chapters || []).find(item => String(item.id) === local.chapterId);
  if (listed) return { chapter: listed };
  const chapter = (await client.graphql<{ chapter?: Record<string, unknown> }>("query OharaOneChapter($id:Int!){chapter(id:$id){id chapterNumber lastPageRead isRead}}", { id: Number(local.chapterId) })).chapter;
  return chapter ? { chapter, borrowed: Number(chapter.chapterNumber) } : {};
}

function sameServer(chapter: OfflineChapter, server: SuwayomiServer): boolean {
  try { return normalizeSuwayomiUrl(chapter.serverId) === normalizeSuwayomiUrl(server.url); }
  catch { return false; }
}

/** Retry owner-isolated pending positions for configured Suwayomi servers. */
export async function syncPendingSuwayomiProgress(ownerId: string): Promise<{ examined: number; synced: number; conflicts: number; pending: number }> {
  const [chapters, servers] = await Promise.all([listOfflineChapters(ownerId), Promise.resolve(loadSuwayomiServers().slice(0,1))]);
  const candidates = chapters.filter(item => item.provider === "suwayomi" && item.status === "complete" && item.pendingProgress);
  let synced = 0, conflicts = 0, pending = 0;
  for (const item of candidates) {
    const server = servers.find(value => sameServer(item, value));
    if (!server) { pending++; continue; }
    try {
      let result: ReconcileResult = "pending";
      // Suwayomi may acknowledge a mutation before its chapter query reflects it. Re-read
      // and retry the same idempotent position a few times before leaving it pending.
      for (let attempt = 0; attempt < 4; attempt++) {
        result = await reconcileSuwayomiOfflineProgress(ownerId, item.id, server);
        if (result !== "pending" || attempt === 3 || !navigator.onLine) break;
        await new Promise(resolve => window.setTimeout(resolve, 300 * (attempt + 1)));
      }
      if (result === "synced") synced++;
      else if (result === "conflict") conflicts++;
      else if (result === "pending") pending++;
    } catch { pending++; }
  }
  return { examined: candidates.length, synced, conflicts, pending };
}
