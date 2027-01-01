export type ReaderMode = "single" | "double" | "webtoon";
export type ReaderDirection = "rtl" | "ltr";
export type ReaderFit = "contain" | "width" | "height" | "original";
export type ReaderSettings = {
  mode: ReaderMode;
  direction: ReaderDirection;
  fit: ReaderFit;
  zoom: number;
  transition?: "slide" | "curl" | "instant";
  doubleTap?: boolean;
  immersive?: boolean;
  counter?: boolean;
  progressBar?: boolean;
  zoomGestures?: boolean;
  preload?: number;
  dim?: boolean;
  /** On unless turned off. */
  keepAwake?: boolean;
  volumeKeys?: boolean;
  crop?: boolean;
};
export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  mode: "single",
  direction: "rtl",
  fit: "contain",
  zoom: 1,
};
const STORAGE_KEY = "ohara.reader.settings.v1";

function valid(value: unknown): value is Partial<ReaderSettings> {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    (item.mode === undefined ||
      ["single", "double", "webtoon"].includes(String(item.mode))) &&
    (item.direction === undefined ||
      ["rtl", "ltr"].includes(String(item.direction))) &&
    (item.fit === undefined ||
      ["contain", "width", "height", "original"].includes(String(item.fit))) &&
    (item.zoom === undefined ||
      (typeof item.zoom === "number" && item.zoom >= 0.5 && item.zoom <= 3))
  );
}
function merge(value: unknown): ReaderSettings {
  return { ...DEFAULT_READER_SETTINGS, ...(valid(value) ? value : {}) };
}
function readLocal(): Record<string, ReaderSettings> {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) || "{}",
    );
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, ReaderSettings>)
      : {};
  } catch {
    return {};
  }
}
const GLOBAL_KEY = "ohara.reader.global.v1";

export function loadGlobalReaderSettings(): ReaderSettings {
  let stored: unknown;
  try { stored = JSON.parse(localStorage.getItem(GLOBAL_KEY) || "null"); } catch { stored = null; }
  if (stored) return merge(stored);
  // Values written by the previous settings screen.
  return merge({
    direction: localStorage.getItem("ohara.preference.direction") || "rtl",
    fit: localStorage.getItem("ohara.preference.fit") === "width" ? "width" : "contain",
  });
}
export function saveGlobalReaderSettings(patch: Partial<ReaderSettings>) {
  localStorage.setItem(GLOBAL_KEY, JSON.stringify({ ...loadGlobalReaderSettings(), ...patch }));
}
const OVERRIDES_KEY = "ohara.reader.overrides.v2";
// Older versions stored a full copy of the defaults for every opened work (v1).
// Only the entries that differ from the defaults were real choices.
function overrides(): Record<string, Partial<ReaderSettings>> {
  try {
    const current = localStorage.getItem(OVERRIDES_KEY);
    if (current) return JSON.parse(current) as Record<string, Partial<ReaderSettings>>;
  } catch { return {}; }
  return Object.fromEntries(Object.entries(readLocal()).filter(([, value]) =>
    Object.entries(value).some(([name, v]) => name !== "zoom" && v !== DEFAULT_READER_SETTINGS[name as keyof ReaderSettings])));
}
export const countReaderOverrides = () => Object.keys(overrides()).length;
export const clearReaderOverrides = () => localStorage.setItem(OVERRIDES_KEY, "{}");

export function loadLocalReaderSettings(key: string): ReaderSettings {
  return { ...loadGlobalReaderSettings(), ...overrides()[key] };
}
export function saveReaderOverride(key: string, patch: Partial<ReaderSettings>) {
  localStorage.setItem(OVERRIDES_KEY, JSON.stringify({ ...overrides(), [key]: { ...overrides()[key], ...patch } }));
}
