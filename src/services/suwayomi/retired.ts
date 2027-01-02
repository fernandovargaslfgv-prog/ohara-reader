import { tr } from "@/i18n";

/** Sources that failed on several days: nothing asks them until they work again. Kept on this device. */
export type Off = { name: string; reason: string; since: number; checked: number; told?: boolean; asked?: number };
type Days = { name: string; dates: string[]; since: number };
type State = { days: Record<string, Days>; off: Record<string, Off>; back: string[]; seen: Record<string, number> };
const STRIKES = 3, MONTH = 30 * 86400000;
const key = (server: string) => "ohara.retired-sources.1:" + server;
export const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join("-"); };

export function readRetired(server: string): State {
  const empty: State = { days: {}, off: {}, back: [], seen: {} };
  try { return { ...empty, ...JSON.parse(localStorage.getItem(key(server)) || "{}") as Partial<State> }; } catch { return empty; }
}
function change(server: string, edit: (state: State) => void) {
  const state = readRetired(server);
  edit(state);
  try { localStorage.setItem(key(server), JSON.stringify(state)); } catch { /* optional */ }
}
export const offSources = (server: string) => readRetired(server).off;

/** One strike per day; the third one turns the source off. */
export function strike(server: string, id: string, name: string, reason: string) {
  change(server, (state) => {
    const now = Date.now(), days = state.days[id] ||= { name, dates: [], since: now }, date = today();
    if (!days.dates.includes(date)) days.dates.push(date);
    if (days.dates.length < STRIKES) return;
    delete state.days[id];
    state.off[id] = { name, reason, since: days.since, checked: now };
  });
}
/** Notes when a source was last checked. */
export const seen = (server: string, id: string) => change(server, (state) => { state.seen[id] = Date.now(); });
/** It answers: strikes are forgotten, and a source that was off comes back. */
export function works(server: string, id: string, tell = true) {
  change(server, (state) => {
    delete state.days[id];
    const off = state.off[id];
    if (!off) return;
    delete state.off[id];
    if (tell) state.back.push(off.name);
  });
}
export const stillOff = (server: string, id: string, reason: string) => change(server, (state) => { if (state.off[id]) Object.assign(state.off[id], { checked: Date.now(), reason }); });
/** Uninstalled sources leave no trace. */
export const forget = (server: string, gone: (id: string) => boolean) => change(server, (state) => {
  for (const list of [state.days, state.off, state.seen]) for (const id of Object.keys(list)) if (gone(id)) delete list[id];
});

export type Notice = { kind: "off" | "back" | "old"; names: string[] };
/** What is worth saying on Home, one thing at a time. */
export function retiredNotice(server: string): Notice | null {
  const { off, back } = readRetired(server), all = Object.values(off), now = Date.now();
  const names = (list: Off[]) => list.map((o) => o.name);
  const fresh = all.filter((o) => !o.told), old = all.filter((o) => now - o.since > MONTH && now - (o.asked || 0) > MONTH);
  return fresh.length ? { kind: "off", names: names(fresh) } : back.length ? { kind: "back", names: back } : old.length ? { kind: "old", names: names(old) } : null;
}
export const dismissNotice = (server: string, kind: Notice["kind"]) => change(server, (state) => {
  if (kind === "back") state.back = [];
  else for (const o of Object.values(state.off)) { if (kind === "off") o.told = true; else if (Date.now() - o.since > MONTH) o.asked = Date.now(); }
});

/** The server's own message, in words that help to decide. */
export function whyOff(message: string) {
  if (/certificat|PKIX|not verified/i.test(message)) return tr("el certificado de su web no es válido", "its site has an invalid certificate");
  if (/UnknownHost|resolve host|name or service not known|no address associated/i.test(message)) return tr("no se encuentra su web", "its site cannot be found");
  if (/\b403\b|cloudflare|captcha/i.test(message)) return tr("su web bloquea el acceso", "its site blocks access");
  if (/^empty$/.test(message)) return tr("responde, pero sin ninguna obra", "it answers, but without any titles");
  if (/\b404\b|\b410\b/i.test(message)) return tr("su web ha cambiado y la extensión ya no la entiende", "its site changed and the extension no longer understands it");
  if (/\b5\d\d\b|tard[oó]|timeout|timed out|connect|refused|reset/i.test(message)) return tr("su web no contesta", "its site does not answer");
  return tr("da error al pedirle obras", "it fails when asked for titles");
}
