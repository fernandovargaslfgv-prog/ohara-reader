import type { SuwayomiClient } from "./client";
import { loanOf, missingRanges, type Range } from "./borrowed";
import { adoptLoans } from "./sharedLoans";

type Row = Record<string, unknown>;
export type Gap = { work: Row; ranges: Range[]; missing: number[] };
const PAGE = 100, WORKERS = 4;

/** Every library title whose list skips chapters and is not completed yet. Reads only what the server already knows. */
export async function libraryGaps(client: SuwayomiClient, server: string, signal: AbortSignal): Promise<Gap[]> {
  const works: Row[] = [];
  for (let offset = 0; !signal.aborted;) {
    const { mangas } = await client.libraryPage(offset, 100, { sort: "title" });
    works.push(...mangas.nodes); offset += mangas.nodes.length;
    if (!mangas.nodes.length || offset >= mangas.totalCount) break;
  }
  adoptLoans(server, works);
  const numbers = new Map<string, Row[]>();
  const read = async (offset: number) => {
    const { chapters } = await client.graphql<{ chapters: { totalCount: number; nodes: Row[] } }>("query OharaLibraryNumbers($offset:Int!){chapters(first:100,offset:$offset,filter:{inLibrary:{equalTo:true}},order:[{by:ID,byType:ASC}]){totalCount nodes{mangaId chapterNumber}}}", { offset });
    for (const c of chapters.nodes) { const id = String(c.mangaId), list = numbers.get(id); if (list) list.push(c); else numbers.set(id, [c]); }
    return chapters.totalCount;
  };
  const total = await read(0);
  let next = PAGE;
  await Promise.all(Array.from({ length: WORKERS }, async () => { while (next < total && !signal.aborted) { const offset = next; next += PAGE; await read(offset); } }));
  return works.flatMap((work) => {
    if (loanOf(server, work.id)?.fill) return [];
    const ranges = missingRanges(numbers.get(String(work.id)) || []);
    return ranges.length ? [{ work, ranges, missing: ranges.flatMap(([a, b]) => Array.from({ length: Math.min(3000, b - a + 1) }, (_, i) => a + i)) }] : [];
  });
}
