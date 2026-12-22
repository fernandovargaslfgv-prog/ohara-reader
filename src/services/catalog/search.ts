export type CatalogPageScanner<T> = {
  pageSize?: number;
  fetchPage: (page: number, pageSize: number) => Promise<unknown>;
  readItems: (response: unknown) => T[];
  matches: (item: T, normalizedQuery: string) => boolean;
  onPage?: (page: number, matches: T[]) => void;
};

/**
 * Scans a paginated catalog sequentially after an explicit search action.
 * Stops on a short page; it never fans out concurrent provider requests.
 */
export async function scanCatalogPages<T>(
  query: string,
  scanner: CatalogPageScanner<T>,
): Promise<T[]> {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) return [];
  const pageSize = scanner.pageSize ?? 500;
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error("Invalid page size");
  const matches: T[] = [];
  for (let page = 1; ; page += 1) {
    const response = await scanner.fetchPage(page, pageSize);
    const items = scanner.readItems(response);
    const pageMatches = items.filter(item => scanner.matches(item, normalizedQuery));
    matches.push(...pageMatches);
    scanner.onPage?.(page, pageMatches);
    if (items.length < pageSize) return matches;
  }
}

export type SerialSearchCallbacks<TSource, TResult> = {
  onStart?: (source: TSource, index: number, total: number) => void;
  onResult?: (source: TSource, index: number, total: number, result: TResult) => void;
  onError?: (source: TSource, index: number, total: number, error: unknown) => void;
};

/** Queries a small selected source set serially and keeps successful partial results. */
export async function searchSourcesSerial<TSource, TResult>(
  sources: TSource[],
  search: (source: TSource) => Promise<TResult>,
  callbacks: SerialSearchCallbacks<TSource, TResult> = {},
  limit = 4,
): Promise<void> {
  const selected = sources.slice(0, Math.max(0, Math.min(4, limit)));
  for (let index = 0; index < selected.length; index += 1) {
    const source = selected[index];
    callbacks.onStart?.(source, index, selected.length);
    try {
      const result = await search(source);
      callbacks.onResult?.(source, index, selected.length, result);
    } catch (error) {
      callbacks.onError?.(source, index, selected.length, error);
    }
  }
}
