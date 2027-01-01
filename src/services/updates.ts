import pkg from "../../package.json";

const KEY = "ohara.update", SKIP = "ohara.update.skip", OFF = "ohara.update.off";
const LATEST = "https://api.github.com/repos/fernandovargaslfgv-prog/ohara-reader/releases/latest";
const DAY = 86400000;
export type Update = { version: string; url: string };

export function newer(candidate: string, current: string) {
  const parts = (v: string) => v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const a = parts(candidate), b = parts(current);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}
export const updatesEnabled = () => localStorage.getItem(OFF) !== "1";
export const setUpdatesEnabled = (on: boolean) => on ? localStorage.removeItem(OFF) : localStorage.setItem(OFF, "1");
export const skipUpdate = (version: string) => localStorage.setItem(SKIP, version);

/** Asks GitHub at most once a day unless forced. Sends nothing about the user or their server. */
export async function checkUpdate(force = false): Promise<Update | null> {
  let saved: (Update & { at: number }) | null = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { /* ask again */ }
  if (force || !saved || !(Date.now() - saved.at < DAY)) {
    const response = await fetch(LATEST, { headers: { Accept: "application/vnd.github+json" }, referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const body = (await response.json()) as { tag_name?: string; html_url?: string };
    if (!/^v?\d+\.\d+\.\d+$/.test(body.tag_name || "") || !body.html_url?.startsWith("https://github.com/")) throw new Error("Invalid release");
    saved = { version: body.tag_name!.replace(/^v/, ""), url: body.html_url, at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(saved));
  }
  if (!newer(saved.version, pkg.version)) return null;
  return !force && localStorage.getItem(SKIP) === saved.version ? null : { version: saved.version, url: saved.url };
}
