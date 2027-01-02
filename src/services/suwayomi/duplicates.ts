import { plain } from "@/services/catalog/titles";
import type { SuwayomiClient } from "./client";
import { loanOf, missingRanges, saveLoan } from "./borrowed";
import { allLibrary, libraryChapters } from "./libraryChapters";
import { numbersIn } from "./libraryGaps";
import { applyPlan, planMigration } from "./migrate";
import { adoptLoans, shareLoan } from "./sharedLoans";
import { offSources } from "./retired";
import { resting } from "./sourceHealth";

type Row = Record<string, unknown>;
export type Copy = { work: Row; source: string; chapters: Row[]; read: number; /** Its source does not answer. */ down: boolean };
export type Repeated = { key: string; title: string; copies: Copy[] };
const whole = (c: Row) => Number(c.chapterNumber);

/** The same title more than once in the same language. Spin-offs and colour editions have other names and never match. */
export function groupRepeated(works: Row[], chapters: Map<string, Row[]>, down: Record<string, unknown> = {}): Repeated[] {
  const groups = new Map<string, Copy[]>();
  for (const work of works) {
    const source = (work.source || {}) as Row, name = plain(work.title);
    if (!name) continue;
    const key = String(source.lang || "").toLowerCase().split("-")[0] + ":" + name, list = chapters.get(String(work.id)) || [];
    groups.set(key, [...(groups.get(key) || []), { work, source: String(source.name || work.sourceId), chapters: list, read: list.filter((c) => c.isRead).length, down: Boolean(down[String(work.sourceId)]) }]);
  }
  // First the copy that loses least: one that answers, with more chapters, then the one read further.
  return [...groups].flatMap(([key, copies]) => copies.length < 2 ? [] : [{ key, title: String(copies[0].work.title), copies: copies.sort((a, b) => Number(a.down) - Number(b.down) || b.chapters.length - a.chapters.length || b.read - a.read) }]);
}
export async function repeatedWorks(client: SuwayomiClient, server: string, signal: AbortSignal): Promise<Repeated[]> {
  const works = await allLibrary(client, signal);
  adoptLoans(server, works);
  return groupRepeated(works, await libraryChapters(client, signal), { ...offSources(server), ...resting(server) });
}
/** Which copy can complete the kept one, and how many chapters would be left out. */
export function afterMerge(keep: Copy, others: Copy[]): { filler?: Copy; lost: number } {
  const own = new Set(keep.chapters.map(whole)), last = Math.max(0, ...own);
  const extra = (copy: Copy) => new Set(copy.chapters.map(whole).filter((n) => n >= 0 && !own.has(n)));
  const gaps = new Set(numbersIn(missingRanges(keep.chapters)));
  const useful = (copy: Copy) => [...extra(copy)].filter((n) => gaps.has(Math.floor(n)) || n > last);
  const reachable = others.filter((copy) => !copy.down), filler = [...reachable].sort((a, b) => useful(b).length - useful(a).length)[0];
  const filled = new Set(filler ? useful(filler) : []), all = new Set(reachable.flatMap((copy) => [...extra(copy)]));
  return { filler: filled.size ? filler : undefined, lost: [...all].filter((n) => !filled.has(n)).length };
}
/** One entry with everybody's progress. Nothing leaves the library until the rest is safe, and no source is asked. */
export async function mergeWorks(client: SuwayomiClient, server: string, keep: Copy, others: Copy[]) {
  const id = Number(keep.work.id), { filler } = afterMerge(keep, others);
  const linked = new Set((await client.trackRecords(id)).map((r) => Number(r.trackerId)));
  let bound = false;
  for (const other of others) {
    await applyPlan(client, id, planMigration(other.chapters, keep.chapters), (other.work.categories as { nodes?: Row[] } | undefined)?.nodes || []);
    // What was read in a third copy also counts in the one that fills the gaps.
    if (filler && other !== filler) await applyPlan(client, Number(filler.work.id), planMigration(other.chapters, filler.chapters), []);
    for (const record of await client.trackRecords(Number(other.work.id))) {
      if (linked.has(Number(record.trackerId)) || !record.remoteId) continue;
      await client.action("track.bind", { mangaId: id, trackerId: Number(record.trackerId), remoteId: String(record.remoteId) });
      linked.add(Number(record.trackerId)); bound = true;
    }
  }
  if (bound || others.some((o) => o.read)) void client.trackRead(id);
  if (filler && !loanOf(server, id)?.fill) {
    saveLoan(server, keep.work, { mangaId: Number(filler.work.id), sourceId: String(filler.work.sourceId), source: filler.source, fill: true });
    await shareLoan(client, server, id);
  }
  for (const other of others) await client.updateLibrary(Number(other.work.id), false);
}
