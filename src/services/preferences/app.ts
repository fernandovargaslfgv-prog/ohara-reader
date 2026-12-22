// Appearance preferences. Everything here is local to this device.
const SHADES = ["781125", "831022", "8c1025", "a20421", "b80024", "bd1d37", "bf1834", "cf092d", "da1635", "dc2626", "df2543", "df2947", "e10839", "e12042", "e20038", "e30933", "e4364f", "e52d49", "e62136", "e76a7e", "ec1039", "ed0737", "ed1036", "ed344d", "ed364b", "ed5365", "ee344e", "ef233c", "f03552", "f0445e", "f08a9a", "f13c57", "f16a7b", "f23a57", "f25668", "f3445e", "f43f5e", "fa0d40", "fb7185", "fc073b", "fc3b55", "fecdd3", "ff2344", "ff2745", "ff2846", "ff2946", "ff2b4c", "ff3046", "ff3347", "ff354a", "ff3553", "ff3755", "ff405a", "ff4354", "ff4567", "ff4663", "ff4d66", "ff5169", "ff6477", "ff6979", "ff6b7c", "ff8291", "ff8696", "ffbec9", "ffc3cc"];
export const ACCENTS = [
  ["red", "#e8123c"], ["orange", "#f97316"], ["yellow", "#d9a406"],
  ["green", "#22c55e"], ["blue", "#3b82f6"], ["purple", "#a855f7"],
] as const;
export const APP_DEFAULTS = { theme: "dark", accent: "red", columns: "default", titles: "default", density: "comfortable", motion: "system" };
export type AppPreference = keyof typeof APP_DEFAULTS;

export function getPreference(key: AppPreference): string {
  try { return localStorage.getItem("ohara.preference." + key) || APP_DEFAULTS[key]; } catch { return APP_DEFAULTS[key]; }
}
export function setPreference(key: AppPreference, value: string) {
  try { localStorage.setItem("ohara.preference." + key, value); } catch { /* storage may be disabled */ }
  applyAppearance();
}
export function resetAppearance() {
  for (const key of Object.keys(APP_DEFAULTS)) localStorage.removeItem("ohara.preference." + key);
  applyAppearance();
}
function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  const h = !d ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l };
}
export function applyAppearance() {
  const root = document.documentElement;
  for (const key of ["columns", "titles", "density", "motion"] as const) root.dataset[key] = getPreference(key);
  const theme = resolveTheme();
  root.dataset.theme = theme;
  (window as unknown as { OharaReaderBars?: { light?: (on: boolean) => void } }).OharaReaderBars?.light?.(theme === "light");
  const accent = ACCENTS.find(([id]) => id === getPreference("accent")) ?? ACCENTS[0];
  const hue = hsl(accent[1]).h;
  // The default accent removes the overrides so the approved red design is untouched.
  const paint = (name: string, color: string) => accent[0] === "red" ? root.style.removeProperty(name) : root.style.setProperty(name, color);
  for (const shade of SHADES) {
    const { s, l } = hsl("#" + shade);
    paint("--a-" + shade, `hsl(${hue} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`);
  }
  for (const [step, l] of [[200, 84], [300, 72], [400, 64], [500, 56], [600, 48], [700, 40]] as const)
    // Pale accent text would vanish on a light background.
    theme === "light" && step <= 400 ? root.style.setProperty("--color-red-" + step, `hsl(${hue} 84% ${l / 2}%)`) : paint("--color-red-" + step, `hsl(${hue} 84% ${l}%)`);
}
const prefersLight = typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: light)") : undefined;
prefersLight?.addEventListener("change", () => applyAppearance());
function resolveTheme(): string {
  // The reader always stays dark.
  if (document.documentElement.dataset.reading) return "dark";
  const choice = getPreference("theme");
  return choice === "system" ? (prefersLight?.matches ? "light" : "dark") : choice;
}
