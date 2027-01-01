import type { SuwayomiClient } from "./client";

type Row = Record<string, unknown>;
const PAGE = 100, WORKERS = 4;

export async function allLibrary(client: SuwayomiClient, signal: AbortSignal): Promise<Row[]> {
  const works: Row[] = [];
  while (!signal.aborted) {
    const { mangas } = await client.libraryPage(works.length, PAGE, { sort: "title" });
    works.push(...mangas.nodes);
    if (!mangas.nodes.length || works.length >= mangas.totalCount) break;
  }
  return works;
}
/** The chapters of every library title, by title. Only what the server already knows: no source is asked. */
export async function libraryChapters(client: SuwayomiClient, signal: AbortSignal): Promise<Map<string, Row[]>> {
  const found = new Map<string, Row[]>();
  const read = async (offset: number) => {
    const { chapters } = await client.graphql<{ chapters: { totalCount: number; nodes: Row[] } }>("query OharaLibraryNumbers($offset:Int!){chapters(first:100,offset:$offset,filter:{inLibrary:{equalTo:true}},order:[{by:ID,byType:ASC}]){totalCount nodes{id mangaId chapterNumber isRead isBookmarked lastPageRead}}}", { offset });
    for (const c of chapters.nodes) { const id = String(c.mangaId), list = found.get(id); if (list) list.push(c); else found.set(id, [c]); }
    return chapters.totalCount;
  };
  const total = await read(0);
  let next = PAGE;
  await Promise.all(Array.from({ length: WORKERS }, async () => { while (next < total && !signal.aborted) { const offset = next; next += PAGE; await read(offset); } }));
  return found;
}
