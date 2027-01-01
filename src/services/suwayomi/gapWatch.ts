import type { SuwayomiClient } from "./client";
import { libraryGaps } from "./libraryGaps";
import { findFilling, type Filling } from "./rescue";

type Entry = { title: string; missing: number; at: number; found: Filling | null; dismissed?: boolean };
type State = { at: number; works: Record<string, Entry> };
const DAY = 86400000, AGAIN = 7 * DAY, AT_ONCE = 3;
const key = (server: string) => "ohara.gap-watch.1:" + server;

function read(server: string): State {
  try { const value = JSON.parse(localStorage.getItem(key(server)) || "") as State; return value.works ? value : { at: 0, works: {} }; } catch { return { at: 0, works: {} }; }
}
const write = (server: string, state: State) => { try { localStorage.setItem(key(server), JSON.stringify(state)); } catch { /* optional */ } };
/** Alternatives already found, ready to be confirmed. */
export const foundGaps = (server: string) => Object.fromEntries(Object.entries(read(server).works).flatMap(([id, e]) => e.found ? [[id, { ...e, found: e.found }]] : []));
export const freshGaps = (server: string) => Object.values(foundGaps(server)).filter((e) => !e.dismissed);
/** Hidden until more chapters go missing. */
export function dismissGaps(server: string) {
  const state = read(server);
  for (const entry of Object.values(state.works)) if (entry.found) entry.dismissed = true;
  write(server, state);
}
export function settleGap(server: string, id: unknown) {
  const state = read(server);
  delete state.works[String(id)];
  write(server, state);
}
/** Once a day: looks for titles that lost chapters and, for a few of them, a source that still has them. Changes nothing in the library. */
export async function watchGaps(client: SuwayomiClient, server: string, signal: AbortSignal, onFound: () => void): Promise<void> {
  const state = read(server);
  if (!navigator.onLine || Date.now() - state.at < DAY) return;
  const gaps = await libraryGaps(client, server, signal);
  if (signal.aborted) return;
  const works: State["works"] = {}, due = [];
  for (const gap of gaps) {
    const id = String(gap.work.id), old = state.works[id];
    if (old && old.missing === gap.missing.length) works[id] = old;
    if (!works[id] || (!works[id].found && Date.now() - works[id].at > AGAIN)) due.push(gap);
  }
  state.works = works; write(server, state);
  onFound();
  for (const gap of due.slice(0, AT_ONCE)) {
    const found = await findFilling(client, server, { title: String(gap.work.title), sourceId: String(gap.work.sourceId) }, gap.missing, signal).catch(() => null);
    if (signal.aborted) return;
    works[String(gap.work.id)] = { title: String(gap.work.title), missing: gap.missing.length, at: Date.now(), found };
    write(server, state);
    onFound();
  }
  // The rest waits for the next start instead of a whole day.
  if (due.length <= AT_ONCE) { state.at = Date.now(); write(server, state); }
}
