// Lives in sessionStorage on purpose: closing the app always goes back to normal reading.
const KEY = "ohara.incognito";

export const incognito = () => { try { return sessionStorage.getItem(KEY) === "1"; } catch { return false; } };
export function setIncognito(on: boolean) {
  try { if (on) sessionStorage.setItem(KEY, "1"); else sessionStorage.removeItem(KEY); } catch { /* storage may be disabled */ }
  window.dispatchEvent(new Event("ohara:incognito"));
}
export function onIncognito(change: () => void) {
  window.addEventListener("ohara:incognito", change);
  return () => window.removeEventListener("ohara:incognito", change);
}
