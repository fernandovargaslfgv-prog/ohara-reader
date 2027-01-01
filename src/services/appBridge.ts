/** Small Android features the WebView cannot do alone. Everything is a no-op on the web. */
type Bars = { reading?: (keepOn: boolean, volume: boolean) => void };
type App = { open: (url: string) => void; takeLink: () => string; widget?: (json: string) => void; canPinWidget?: () => boolean; pinWidget?: () => void };
const scope = globalThis as unknown as { OharaReaderBars?: Bars; OharaReaderApp?: App };

export const hasVolumeKeys = () => Boolean(scope.OharaReaderBars?.reading);
export const hasWidget = () => Boolean(scope.OharaReaderApp?.widget);
export const setWidget = (work: Record<string, string>) => scope.OharaReaderApp?.widget?.(JSON.stringify(work));
export const canPinWidget = () => Boolean(scope.OharaReaderApp?.canPinWidget?.());
export const pinWidget = () => scope.OharaReaderApp?.pinWidget?.();
export const canOpenLinks = () => Boolean(scope.OharaReaderApp);

let reading = {};
let lock: { release: () => Promise<void> } | undefined;
/** Keeps the screen awake and hands over the volume keys while a chapter is open. */
export function setReading(keepOn: boolean, volume: boolean) {
  if (scope.OharaReaderBars?.reading) return scope.OharaReaderBars.reading(keepOn, volume);
  void lock?.release().catch(() => undefined);
  lock = undefined;
  const api = (navigator as unknown as { wakeLock?: { request: (kind: "screen") => Promise<typeof lock> } }).wakeLock;
  if (!keepOn || !api) return;
  const wanted = (reading = {});
  void api.request("screen").then((held) => {
    if (reading === wanted) lock = held;
    else void held?.release();
  }).catch(() => undefined);
}
export function stopReading() {
  reading = {};
  setReading(false, false);
}

export function openExternal(url: string) {
  if (!/^https:\/\//.test(url)) return;
  if (scope.OharaReaderApp) scope.OharaReaderApp.open(url);
  else window.open(url, "_blank", "noopener");
}
/** The ohara-reader:// link that opened the app, once. */
export const takeAppLink = () => scope.OharaReaderApp?.takeLink() || "";
