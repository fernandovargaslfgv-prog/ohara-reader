import { setWidget, hasWidget } from "@/services/appBridge";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { upNext, upToDate } from "@/services/suwayomi/upNext";
import { chapterText, imagePath } from "@/services/workText";

type Row = Record<string, unknown>;
async function smallCover(client: SuwayomiClient, path: string | null) {
  if (!path) return "";
  const bitmap = await createImageBitmap(await client.image(path, undefined, true)), canvas = document.createElement("canvas");
  canvas.width = 144; canvas.height = 204;
  const scale = Math.max(144 / bitmap.width, 204 / bitmap.height);
  canvas.getContext("2d")?.drawImage(bitmap, (144 - bitmap.width * scale) / 2, 0, bitmap.width * scale, bitmap.height * scale);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82).split(",")[1] || "";
}
/** Hands the Android widget the chapter to carry on with. */
export async function refreshWidget(client: SuwayomiClient, url: string, work: Row) {
  const last = work.lastReadChapter as Row | undefined;
  if (!hasWidget() || !last) return;
  const following = last.isRead ? (await upNext(client, url, [work]))[String(work.id)] : undefined;
  const chapter = following?.next || last, done = following?.next === null;
  setWidget({
    title: String(work.title || ""), chapter: done ? upToDate(following!.unread) : chapterText(chapter),
    manga: String(work.id), source: String(work.sourceId || ""), chapterId: done ? "" : String(chapter.id),
    cover: await smallCover(client, imagePath(work.thumbnailUrl, url)).catch(() => ""),
  });
}
