const HOURS = 12 * 3600000;
type Fault = { at: number; message: string };
const key = (server: string) => "ohara.source-health.1:" + server;

/** Problems of the connection or the account say nothing about one source. */
export const isSourceFault = (message: string) =>
  navigator.onLine && !/conectar con Suwayomi|connect to Suwayomi|autenticaci|sign.?in|sesi[oó]n|session|permiso|not allowed to|failed to fetch|networkerror|load failed|abort/i.test(message);

export function faults(server: string): Record<string, Fault> {
  try {
    const all = JSON.parse(localStorage.getItem(key(server)) || "{}") as Record<string, Fault>;
    return Object.fromEntries(Object.entries(all).filter(([, fault]) => Date.now() - fault.at < HOURS));
  } catch { return {}; }
}
export function reportSource(server: string, id: string, problem?: string) {
  const all = faults(server);
  if (problem === undefined) { if (!all[id]) return; delete all[id]; }
  else { if (!isSourceFault(problem)) return; all[id] = { at: Date.now(), message: problem.slice(0, 160) }; }
  try { localStorage.setItem(key(server), JSON.stringify(all)); } catch { /* optional */ }
}
/** Stable order with failing sources at the end. */
export const healthyFirst = <T extends { id: string }>(sources: T[], broken: Record<string, Fault>) =>
  [...sources].sort((a, b) => Number(Boolean(broken[a.id])) - Number(Boolean(broken[b.id])));
