import { invoke, isTauri } from "@tauri-apps/api/core";

type Bridge = { schedule: (enabled: boolean) => void; checkNow: () => void };
const bridge = () => (window as unknown as { OharaReaderAlerts?: Bridge }).OharaReaderAlerts;
const KEY = "ohara.alerts";

export const alertsAvailable = () => isTauri() && Boolean(bridge());
export const alertsEnabled = () => localStorage.getItem(KEY) === "1";

/** Hands the background check its session (natively, never through this page) and schedules it. */
export async function setAlerts(serverUrl: string, enabled: boolean) {
  await invoke("chapter_alerts_session", { serverUrl, enabled });
  localStorage.setItem(KEY, enabled ? "1" : "0");
  bridge()?.schedule(enabled);
}
export const checkAlertsNow = () => bridge()?.checkNow();
