import { tr } from "@/i18n";
import type { SuwayomiClient } from "./client";
import { loanOf, tagged } from "./borrowed";

type Row = Record<string, unknown>;
/** `next` is null when nothing newer is out; `unread` counts earlier chapters that were skipped. */
export type Following = { next: Row | null; unread: number };
export const upToDate = (unread: number) => tr("Al día", "Up to date") + (unread > 0 ? tr(` · ${unread} sin leer`, ` · ${unread} unread`) : "");
const LIMIT = 20;

/** For works whose last chapter is finished: what comes after it. */
export async function upNext(client: SuwayomiClient, server: string, works: Row[]): Promise<Record<string, Following>> {
  const finished = works.flatMap((work) => {
    const last = work.lastReadChapter as Row | undefined, id = Number(work.id), number = Number(last?.chapterNumber);
    return last?.isRead && Number.isSafeInteger(id) && id > 0 && Number.isFinite(number) && number >= 0 ? [{ id, number, loan: loanOf(server, id) }] : [];
  }).slice(0, LIMIT);
  if (!finished.length) return {};
  // Chapters borrowed from another source live under that copy's id.
  const part = (name: string, id: number, number: number) => `${name}:chapters(first:1,filter:{mangaId:{equalTo:${id}},isRead:{equalTo:false},chapterNumber:{greaterThan:${number}}},order:[{by:CHAPTER_NUMBER,byType:ASC}]){nodes{id name chapterNumber pageCount lastPageRead isRead}}`;
  const parts = finished.flatMap(({ id, number, loan }) => [part("m" + id, id, number), loan?.fill ? part("c" + id, Number(loan.mangaId), number) : `u${id}:chapters(first:1,filter:{mangaId:{equalTo:${id}},isRead:{equalTo:false}}){totalCount}`]);
  const data = await client.graphql<Record<string, { nodes?: Row[]; totalCount?: number } | undefined>>(`query OharaUpNext{${parts.join(" ")}}`);
  return Object.fromEntries(finished.flatMap(({ id, loan }) => {
    const nodes = data["m" + id]?.nodes;
    if (!nodes) return [];
    const own = nodes[0], other = loan && data["c" + id]?.nodes?.[0];
    return [[id, { next: other && (!own || Number(other.chapterNumber) < Number(own.chapterNumber)) ? tagged(other, loan) : own || null, unread: Number(data["u" + id]?.totalCount) || 0 }]];
  }));
}
