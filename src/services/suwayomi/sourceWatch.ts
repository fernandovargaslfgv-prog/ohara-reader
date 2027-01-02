import type { SuwayomiClient } from "./client";
import { faults, isSourceFault, reportSource, unreachable } from "./sourceHealth";
import { forget, readRetired, stillOff, seen, strike, today, works } from "./retired";

const WEEK = 7 * 86400000, SUSPECTS = 4, RETIRED = 2, ROUTINE = 2, PAUSE = 10 * 60000;
/** Asks for real titles: a site that opens but lists nothing does not work either. Empty text means it works. */
export async function probe(client: SuwayomiClient, id: string): Promise<string> {
  let problem = "empty";
  for (const [kind, query] of [["POPULAR"], ["SEARCH", "one"]] as ["POPULAR" | "SEARCH", string?][]) {
    try { if ((await client.browse(id, kind, 1, query)).fetchSourceManga.mangas?.length) return ""; }
    catch (error) {
      problem = error instanceof Error ? error.message : String(error);
      // Ours, not theirs: nothing can be said about the source.
      if (!isSourceFault(problem)) throw error;
      if (unreachable(problem)) return problem;
    }
  }
  return problem;
}
const last = new Map<string, number>();
/** Checks the sources that failed lately, once a day each, and all the others once a week: an empty site gives no error when used. */
export async function watchSources(client: SuwayomiClient, server: string, signal: AbortSignal, changed: () => void): Promise<void> {
  if (!navigator.onLine || Date.now() - (last.get(server) || 0) < PAUSE) return;
  last.set(server, Date.now());
  const all = await client.sources(true), installed = new Set(all.ids);
  forget(server, (id) => !installed.has(id));
  const sources = all.sources.nodes.map((s) => ({ id: String(s.id), name: String(s.displayName || s.name) })).filter((s) => s.id !== "0");
  const { days, off, seen: checked } = readRetired(server), failing = faults(server), date = today();
  const suspects = sources.filter((s) => !off[s.id] && (failing[s.id] || days[s.id]) && !days[s.id]?.dates.includes(date)).slice(0, SUSPECTS);
  const retired = sources.filter((s) => off[s.id] && Date.now() - off[s.id].checked > WEEK).slice(0, RETIRED);
  const fine = sources.filter((s) => !off[s.id] && !failing[s.id] && !days[s.id]);
  const routine = fine.filter((s) => Date.now() - (checked[s.id] || 0) > WEEK).sort((a, b) => (checked[a.id] || 0) - (checked[b.id] || 0)).slice(0, ROUTINE);
  const healthy = [...fine.filter((s) => !routine.includes(s)), ...routine].slice(0, 3);
  // When nothing else answers the problem is the server's connection, and no source is to blame.
  let connected: Promise<boolean> | undefined;
  const serverConnected = () => (connected ??= (async () => { for (const s of healthy) if (!await probe(client, s.id)) return true; return false; })());
  for (const source of [...suspects, ...retired, ...routine]) {
    const problem = await probe(client, source.id);
    if (signal.aborted) return;
    if (!problem) { works(server, source.id); reportSource(server, source.id); connected ??= Promise.resolve(true); }
    else if (!await serverConnected()) return;
    else if (off[source.id]) stillOff(server, source.id, problem);
    else strike(server, source.id, source.name, problem);
    if (signal.aborted) return;
    seen(server, source.id);
    changed();
  }
}
