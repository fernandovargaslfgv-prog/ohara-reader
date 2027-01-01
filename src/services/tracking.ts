import { tr } from "@/i18n";
import { canOpenLinks, openExternal } from "@/services/appBridge";
import type { SuwayomiClient } from "@/services/suwayomi/client";

export type Tracker = { id: number; name: string; icon: string; authUrl?: string | null; isLoggedIn: boolean; isTokenExpired?: boolean; scores?: string[]; statuses?: { name: string; value: number }[] };
const PENDING = "ohara.tracker-login", RETURNED = "ohara.tracker-return";
const LIFETIME = 10 * 60000;

/** Opens the site's own sign-in page. suwayomi.org, the registered return address, sends the answer back here. */
export function startLogin(tracker: Tracker) {
  if (!tracker.authUrl?.startsWith("https://")) return;
  const nonce = [...crypto.getRandomValues(new Uint8Array(24))].map((n) => n.toString(16).padStart(2, "0")).join("");
  // localStorage: Android may close the app while the browser is in front.
  localStorage.setItem(PENDING, JSON.stringify({ nonce, trackerId: tracker.id, until: Date.now() + LIFETIME }));
  const redirectUrl = canOpenLinks() ? "ohara-reader://tracker-oauth" : location.origin + "/tracker-oauth";
  const url = tracker.authUrl + "&state=" + encodeURIComponent(JSON.stringify({ redirectUrl, trackerId: tracker.id, trackerName: tracker.name, nonce }));
  if (canOpenLinks()) openExternal(url); else location.assign(url);
}

/** Moves a sign-in answer out of the address bar or the Android link. True when there is one to finish. */
export function collectReturn(link = "") {
  const url = link || (location.pathname === "/tracker-oauth" ? location.href : "");
  if (!url) return false;
  sessionStorage.setItem(RETURNED, url);
  return true;
}

/** Where a tap on the home screen widget leads; empty for any other link. */
export function widgetRoute(link: string): string {
  if (!link.startsWith("ohara-reader://read?")) return "";
  const asked = new URLSearchParams(link.split("?")[1]), digits = (name: string) => { const v = asked.get(name) || ""; return /^\d{1,32}$/.test(v) ? v : ""; };
  const manga = digits("manga"), source = digits("source"), chapter = digits("chapter");
  if (!manga || !source) return "/";
  return chapter ? `/?mangaId=${manga}&sourceId=${source}&chapterId=${chapter}` : `/?view=explore&sourceId=${source}&mangaId=${manga}`;
}
// AniList answers in the fragment, the others in the query.
const answer = (url: string) => { const { search, hash } = new URL(url); return new URLSearchParams(search.slice(1) + "&" + hash.slice(1)); };
export function readReturn(url: string, pending: string | null, now = Date.now()): number | null {
  try {
    const state = JSON.parse(answer(url).get("state") || "") as { nonce?: string; trackerId?: number };
    const wanted = JSON.parse(pending || "") as { nonce: string; trackerId: number; until: number };
    return wanted.nonce && state.nonce === wanted.nonce && state.trackerId === wanted.trackerId && now < wanted.until ? wanted.trackerId : null;
  } catch { return null; }
}
/** Hands the answer to the user's own server, which keeps the session. Only a sign-in started here is accepted. */
export async function finishLogin(client: SuwayomiClient): Promise<boolean> {
  const callbackUrl = sessionStorage.getItem(RETURNED);
  if (!callbackUrl) return false;
  const trackerId = readReturn(callbackUrl, localStorage.getItem(PENDING));
  sessionStorage.removeItem(RETURNED);
  localStorage.removeItem(PENDING);
  if (trackerId === null) throw new Error(tr("El acceso caducó o no se inició desde aquí. Vuelve a intentarlo.", "The sign-in expired or was not started here. Try again."));
  await client.action("track.loginOAuth", { trackerId, callbackUrl });
  return true;
}
