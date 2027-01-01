import type { SuwayomiClient } from "@/services/suwayomi/client";
import { otherTitles, sameTitle, searchable } from "@/services/catalog/titles";

type Row = Record<string, unknown>;
export type Proposal = { hits: Row[]; best: Row | null };

/** The library titles this site does not know yet. */
export async function unlinkedWorks(client: SuwayomiClient, trackerId: number): Promise<{ id: number; title: string }[]> {
  const linked = new Set<number>(), works: { id: number; title: string }[] = [];
  for (let offset = 0; ;) {
    const page = (await client.graphql<{ trackRecords: { totalCount: number; nodes: Row[] } }>("query OharaLinked($tracker:Int!,$offset:Int!){trackRecords(filter:{trackerId:{equalTo:$tracker}},first:100,offset:$offset){totalCount nodes{mangaId}}}", { tracker: trackerId, offset })).trackRecords;
    for (const record of page.nodes) linked.add(Number(record.mangaId));
    offset += page.nodes.length;
    if (!page.nodes.length || offset >= page.totalCount) break;
  }
  for (let offset = 0; ;) {
    const { mangas } = await client.libraryPage(offset, 100, { sort: "title" });
    for (const manga of mangas.nodes) if (!linked.has(Number(manga.id))) works.push({ id: Number(manga.id), title: String(manga.title) });
    offset += mangas.nodes.length;
    if (!mangas.nodes.length || offset >= mangas.totalCount) return works;
  }
}
/** Only an identical name is proposed as sure; anything else waits for the reader to choose. */
export async function propose(client: SuwayomiClient, trackerId: number, title: string, signal: AbortSignal): Promise<Proposal> {
  const pick = (hits: Row[], names: string[]) => hits.find((hit) => names.some((name) => sameTitle(hit.title, name))) || null;
  const first = await client.searchTracker(trackerId, title), best = pick(first, [title]);
  if (best || signal.aborted) return { hits: first.slice(0, 6), best };
  const names = await otherTitles(title, signal), again = pick(first, names);
  if (again) return { hits: first.slice(0, 6), best: again };
  const query = searchable(names)[0];
  if (!query || signal.aborted) return { hits: first.slice(0, 6), best: null };
  const second = await client.searchTracker(trackerId, query), known = new Set(first.map((h) => String(h.remoteId)));
  return { hits: [...second.slice(0, 6), ...first.filter((h) => !second.some((x) => String(x.remoteId) === String(h.remoteId))).slice(0, known.size ? 3 : 0)], best: pick(second, [title, ...names]) };
}
