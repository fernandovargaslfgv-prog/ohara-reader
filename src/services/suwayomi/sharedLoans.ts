import type { SuwayomiClient } from "./client";
import { loanOf, saveLoan } from "./borrowed";

type Row = Record<string, unknown>;
type Shared = { mangaId: number; sourceId: string; source: string; fill: boolean };
const KEY = "ohara.loan";

/** What another device saved with the work on the user's own server. */
export function sharedLoan(work: Row): Shared | null {
  const entry = (Array.isArray(work.meta) ? work.meta as Row[] : []).find((m) => m?.key === KEY);
  try {
    const value = JSON.parse(String(entry?.value)) as Shared;
    return Number.isSafeInteger(value.mangaId) && value.mangaId > 0 && /^-?\d{1,32}$/.test(value.sourceId) && typeof value.source === "string"
      ? { mangaId: value.mangaId, sourceId: value.sourceId, source: value.source.slice(0, 120), fill: value.fill === true } : null;
  } catch { return null; }
}
/** Takes over the choices made on other devices. True when something changed here. */
export function adoptLoans(server: string, works: Row[]): boolean {
  let changed = false;
  for (const work of works) {
    const shared = sharedLoan(work), own = loanOf(server, work.id);
    if (!shared || (!own && !shared.fill)) continue;
    if (own && Boolean(own.fill) === shared.fill && (!shared.fill || own.mangaId === shared.mangaId)) continue;
    saveLoan(server, work, shared); changed = true;
  }
  return changed;
}
/** Keeps the choice with the work, so the other devices see the same list. Optional: this device works without it. */
export async function shareLoan(client: SuwayomiClient, server: string, work: unknown): Promise<void> {
  const loan = loanOf(server, work);
  if (!loan?.mangaId) return;
  const value: Shared = { mangaId: loan.mangaId, sourceId: loan.sourceId, source: loan.source.slice(0, 120), fill: Boolean(loan.fill) };
  try { await client.action("manga.loan", { mangaId: Number(work), value: JSON.stringify(value) }); } catch { /* offline or not allowed */ }
}
