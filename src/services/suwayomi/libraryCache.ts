type LibraryCache = { version: 1; savedAt: number; items: Record<string, unknown>[] };
const MAX_CACHED_ITEMS = 100;
function key(serverUrl: string) {
  try {
    const url = new URL(serverUrl);
    url.pathname = url.pathname.replace(/\/+$/, "").replace(/\/home$/i, "");
    return "ohara.suwayomi-library.v2:" + localStorage.getItem("ohara.offline.owner")+":" + url.toString().replace(/\/$/, "");
  } catch {
    return "ohara.suwayomi-library.v2:" + localStorage.getItem("ohara.offline.owner")+":" + serverUrl.slice(0, 512);
  }
}
export function readLibraryCache(serverUrl: string): LibraryCache | null {
  try {
    const raw = localStorage.getItem(key(serverUrl));
    if (!raw || raw.length > 4_000_000) return null;
    const value = JSON.parse(raw) as Partial<LibraryCache>;
    if (value.version !== 1 || !Array.isArray(value.items)) return null;
    return { version: 1, savedAt: Number(value.savedAt) || 0, items: value.items.slice(0, MAX_CACHED_ITEMS) };
  } catch {
    return null;
  }
}
export function writeLibraryCache(serverUrl: string, items: Record<string, unknown>[]) {
  try {
    localStorage.setItem(key(serverUrl), JSON.stringify({ version: 1, savedAt: Date.now(), items: items.slice(0, MAX_CACHED_ITEMS) }));
  } catch {
    // The Suwayomi response remains authoritative; cache quota failures must not block Home.
  }
}
