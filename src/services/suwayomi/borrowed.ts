type Row = Record<string, unknown>;
/** Another source's copy of a work that is known to answer. `fill`: its chapters complete the original list. */
export type Loan = { mangaId: number; sourceId: string; source: string; fill?: boolean; failures: number[]; work: { id: number; title: string; sourceId: string; thumbnailUrl: unknown; inLibrary: boolean } };
const HOURS = 12 * 3600000;
const key = (server: string) => "ohara.loans.1:" + server;

export function loans(server: string): Record<string, Loan> {
  try { return JSON.parse(localStorage.getItem(key(server)) || "{}") as Record<string, Loan>; } catch { return {}; }
}
export const loanOf = (server: string, work: unknown): Loan | undefined => loans(server)[String(work)];
export function saveLoan(server: string, work: Row, patch: Partial<Loan> | null) {
  const all = loans(server), id = String(work.id);
  if (patch) all[id] = { ...{ mangaId: 0, sourceId: "", source: "", failures: [] }, ...all[id], ...patch, work: { id: Number(work.id), title: String(work.title || ""), sourceId: String(work.sourceId || ""), thumbnailUrl: work.thumbnailUrl, inLibrary: Boolean(work.inLibrary) } };
  else delete all[id];
  try { localStorage.setItem(key(server), JSON.stringify(all)); } catch { /* optional */ }
}
/** Two failures of the original source in the last hours: start with the one that works. */
export const goesFirst = (loan: Loan | undefined, now = Date.now()) => (loan?.failures || []).filter((at) => now - at < HOURS).length >= 2;
export const noteFailure = (server: string, work: Row, now = Date.now()) => {
  const loan = loanOf(server, work.id);
  if (loan) saveLoan(server, work, { failures: [...loan.failures.filter((at) => now - at < HOURS), now].slice(-4) });
};

export type Range = [number, number];
/** Whole chapters nobody lists: [3, 254] leaves 1–2 and 4–253. */
export function missingRanges(chapters: Row[]): Range[] {
  const numbers = [...new Set(chapters.map((c) => Math.floor(Number(c.chapterNumber))).filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b);
  const ranges: Range[] = [];
  let expected = 1;
  for (const n of numbers) { if (n > expected) ranges.push([expected, n - 1]); expected = Math.max(expected, n + 1); }
  return ranges;
}
export const inRanges = (ranges: Range[], n: number) => ranges.some(([from, to]) => Math.floor(n) >= from && Math.floor(n) <= to);
export const rangeText = (ranges: Range[]) => ranges.slice(0, 4).map(([a, b]) => a === b ? String(a) : `${a}–${b}`).join(", ") + (ranges.length > 4 ? "…" : "");
export const tagged = (chapter: Row, loan: Pick<Loan, "mangaId" | "source">): Row => ({ ...chapter, borrowed: loan.source, mangaId: loan.mangaId });
/** The original list plus the chapters only the other source has: those it skips and those it has not got yet. */
export function completed(own: Row[], other: Row[], loan: Pick<Loan, "mangaId" | "source">): Row[] {
  const original = own.filter((c) => !c.borrowed), missing = missingRanges(original), seen = new Set<number>();
  const last = Math.max(-1, ...original.map((c) => Number(c.chapterNumber)).filter(Number.isFinite));
  return [...original, ...other.filter((c) => {
    const n = Number(c.chapterNumber);
    if (!(inRanges(missing, n) || (last >= 0 && n > last)) || seen.has(n)) return false;
    seen.add(n); return true;
  }).map((c) => tagged(c, loan))];
}
/** Reading history names the other copy; the reader opened the original. */
export function originalWork(server: string, manga: Row): { work: Row; loan: Loan } | null {
  const loan = Object.values(loans(server)).find((l) => l.fill && l.mangaId === Number(manga.id) && l.work.id !== l.mangaId);
  return loan ? { work: { ...loan.work }, loan } : null;
}
