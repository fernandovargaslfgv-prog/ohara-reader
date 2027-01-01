export type ListEntry = { title: string; read: number; status: string };
const ANILIST: Record<string, string> = { CURRENT: "Reading", REPEATING: "Reading", PLANNING: "Plan to Read", COMPLETED: "Completed", PAUSED: "On-Hold", DROPPED: "Dropped" };
type AniListReply = { data?: { MediaListCollection?: { lists?: { entries?: { progress?: number; status?: string; media?: { title?: { romaji?: string; english?: string } } }[] }[] } | null } };
/** A public AniList manga list. Only the name typed is sent. Throws "user" when there is no such list. */
export async function readAniList(user: string): Promise<ListEntry[]> {
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST", credentials: "omit", referrerPolicy: "no-referrer", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: "query($user:String){MediaListCollection(userName:$user,type:MANGA){lists{entries{progress status media{title{romaji english}}}}}}", variables: { user: user.trim().slice(0, 50) } }),
  });
  if (response.status === 404 || response.status === 400) throw new Error("user");
  if (!response.ok) throw new Error("HTTP " + response.status);
  // A title may also sit in custom lists.
  const entries = new Map<string, ListEntry>();
  for (const list of ((await response.json()) as AniListReply).data?.MediaListCollection?.lists || []) for (const e of list.entries || []) {
    const title = e.media?.title?.romaji || e.media?.title?.english || "";
    if (title) entries.set(title, { title, read: Math.max(0, Math.floor(e.progress || 0)), status: ANILIST[e.status || ""] || "Reading" });
  }
  if (!entries.size) throw new Error("user");
  return [...entries.values()];
}
/** MyAnimeList's own export file: XML, usually compressed. It never leaves the device. */
export async function readMalFile(file: Blob): Promise<ListEntry[]> {
  if (file.size > 20 * 1024 * 1024) throw new Error("size");
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const text = head[0] === 0x1f && head[1] === 0x8b
    ? await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : await file.text();
  const xml = new DOMParser().parseFromString(text, "text/xml");
  const value = (node: Element, name: string) => node.getElementsByTagName(name)[0]?.textContent?.trim() || "";
  const entries = [...xml.getElementsByTagName("manga")].map((node) => ({
    title: value(node, "manga_title"), read: Math.max(0, Math.floor(Number(value(node, "my_read_chapters")) || 0)), status: value(node, "my_status"),
  })).filter((entry) => entry.title);
  if (!entries.length) throw new Error("empty");
  return entries;
}
