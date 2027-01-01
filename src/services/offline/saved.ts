import type { OfflineChapter } from "@/services/offline/storage";

type Saved = Pick<OfflineChapter, "chapterId" | "title">;
type Listed = { id: string; number?: number };
/** Downloads are named "Title · Cap. 254"; the number is the only thing that survives a change of source. */
export function savedNumber(title: string): number | null {
  const found = /\d+(?:\.\d+)?/.exec(title.split(" · ").pop()!);
  return found ? Number(found[0]) : null;
}
/** The listed chapter a download belongs to. A source may withdraw a chapter that stays saved here: its number still says which one it is. */
export function listedChapter(saved: Saved, rows: Listed[]): string | undefined {
  if (rows.some((row) => row.id === saved.chapterId)) return saved.chapterId;
  const number = savedNumber(saved.title);
  return number === null ? undefined : rows.find((row) => row.number === number)?.id;
}
/** Listed chapter → its download. The chapter's own copy wins over one from before. */
export function matchSaved<T extends Saved>(saved: T[], rows: Listed[]): Map<string, T> {
  const found = new Map<string, T>();
  for (const item of saved) {
    const id = listedChapter(item, rows);
    if (id && (id === item.chapterId || !found.has(id))) found.set(id, item);
  }
  return found;
}
