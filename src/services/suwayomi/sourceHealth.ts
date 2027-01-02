const HOURS = 12 * 3600000;
const PATIENCE = 2;
export type Fault = { at: number; message: string; times?: number; name?: string };
const key = (server: string) => "ohara.source-health.1:" + server;

/** Problems of the connection or the account say nothing about one source. */
export const isSourceFault = (message: string) =>
  navigator.onLine && !/conectar con Suwayomi|connect to Suwayomi|autenticaci|sign.?in|sesi[oó]n|session|permiso|not allowed to|failed to fetch|networkerror|load failed|abort/i.test(message);
/** A wrong certificate does not mend itself between two searches. */
const hopeless = (message: string) => /certificat|PKIX|not verified|UnknownHost|unable to resolve host/i.test(message);

/** Nothing of the source can work, whatever is asked. */
export const unreachable = (message: string) => hopeless(message) || /name or service not known|no address associated/i.test(message);

export function faults(server: string): Record<string, Fault> {
  try {
    const all = JSON.parse(localStorage.getItem(key(server)) || "{}") as Record<string, Fault>;
    return Object.fromEntries(Object.entries(all).filter(([, fault]) => Date.now() - fault.at < HOURS));
  } catch { return {}; }
}
const store = (server: string, all: Record<string, Fault>) => { try { localStorage.setItem(key(server), JSON.stringify(all)); } catch { /* optional */ } };
export function reportSource(server: string, id: string, problem?: string, name?: string) {
  const all = faults(server);
  if (problem === undefined) { if (!all[id]) return; delete all[id]; }
  else {
    if (!isSourceFault(problem)) return;
    all[id] = { at: Date.now(), message: problem.slice(0, 160), times: (all[id]?.times || 0) + 1, name: name || all[id]?.name };
  }
  store(server, all);
}
/** Sources left out of searches for some hours: they failed twice in a row, or cannot work at all. */
export const resting = (server: string) => Object.fromEntries(Object.entries(faults(server)).filter(([, fault]) => (fault.times || 1) >= PATIENCE || hopeless(fault.message)));
/** Gives every resting source another chance. */
export function wakeSources(server: string) {
  const all = faults(server);
  for (const id of Object.keys(resting(server))) delete all[id];
  store(server, all);
}
/** Working sources, those with a recent failure last and the resting ones left out. */
export function worthAsking<T extends { id: string }>(sources: T[], server: string): T[] {
  const out = resting(server);
  return healthyFirst(sources.filter((s) => !out[s.id]), faults(server));
}
/** Stable order with failing sources at the end. */
export const healthyFirst = <T extends { id: string }>(sources: T[], broken: Record<string, Fault>) =>
  [...sources].sort((a, b) => Number(Boolean(broken[a.id])) - Number(Boolean(broken[b.id])));
