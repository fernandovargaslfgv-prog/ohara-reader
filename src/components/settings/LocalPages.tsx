import { canPinWidget, pinWidget } from "@/services/appBridge";
import { AHEAD, aheadCount, cleansRead, setAheadCount, setCleansRead } from "@/services/offline/ahead";
import { askNotifications, setWifiOnly, wifiOnly } from "@/services/offline/queue";
import { useCallback, useEffect, useState } from "react";
import { useI18n, type LanguageChoice } from "@/i18n";
import { ACCENTS, getPreference, resetAppearance, setPreference, type AppPreference } from "@/services/preferences/app";
import { clearReaderOverrides, countReaderOverrides, loadGlobalReaderSettings, saveGlobalReaderSettings, type ReaderSettings } from "@/components/reader/preferences";
import { currentOfflineOwner, getOfflineLimit, listOfflineChapters, offlineCapacity, offlineOwnerUsage, removeOfflineChapter, setOfflineLimit } from "@/services/offline/storage";
import { clearMediaCache, mediaCacheSize } from "@/services/suwayomi/deviceCache";
import { hasVolumeKeys } from "@/services/appBridge";
import { Card, Label, Row, Scope, Segments, Select, Switch } from "./controls";

const useT = () => { const { locale } = useI18n(); return (es: string, en: string) => (locale === "es" ? es : en); };
export const size = (bytes: number) => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + " GB" : Math.round(bytes / 1024 ** 2) + " MB";

export function Appearance() {
  const t = useT();
  const [, redraw] = useState(0);
  const set = (key: AppPreference, value: string) => { setPreference(key, value); redraw((n) => n + 1); };
  const columns = getPreference("columns");
  return <>
    <Scope kind="device">{t("Se guarda en este dispositivo", "Stored on this device")}</Scope>
    <Label>{t("Tema", "Theme")}</Label>
    <Segments label={t("Tema", "Theme")} value={getPreference("theme")} onChange={(v) => set("theme", v)} options={[["dark", t("Oscuro", "Dark")], ["light", t("Claro", "Light")], ["system", t("Auto", "Auto")], ["amoled", "AMOLED"]]} />
    <Label>{t("Color de acento", "Accent color")}</Label>
    <div className="st-dots">{ACCENTS.map(([id, color]) => <button type="button" key={id} aria-label={id} aria-pressed={getPreference("accent") === id} style={{ background: color }} onClick={() => set("accent", id)} />)}</div>
    <Label>{t("Columnas de portadas", "Cover columns")}</Label>
    <Segments label={t("Columnas", "Columns")} value={columns === "default" ? "3" : columns} onChange={(v) => set("columns", v)} options={[["2", "2"], ["3", "3"], ["4", "4"], ["auto", "Auto"]]} />
    <Label>{t("Títulos", "Titles")}</Label>
    <Segments label={t("Títulos", "Titles")} value={getPreference("titles")} onChange={(v) => set("titles", v)} options={[["default", "Original"], ["over", t("Sobre la portada", "Over cover")], ["below", t("Debajo", "Below")]]} />
    <Label>{t("Densidad", "Density")}</Label>
    <Segments label={t("Densidad", "Density")} value={getPreference("density")} onChange={(v) => set("density", v)} options={[["compact", t("Compacta", "Compact")], ["comfortable", "Normal"], ["spacious", t("Amplia", "Spacious")]]} />
    <Label>{t("Movimiento", "Motion")}</Label>
    <Card>
      {canPinWidget() && <Row title={t("Añadir widget al inicio", "Add widget to home screen")} detail={t("El capítulo por el que vas, a un toque", "The chapter you are on, one tap away")} onClick={pinWidget} />}
      <Switch title={t("Reducir animaciones", "Reduce motion")} checked={getPreference("motion") === "reduced"} onChange={(v) => set("motion", v ? "reduced" : "system")} />
      <Row title={t("Restaurar apariencia", "Restore appearance")} onClick={() => { resetAppearance(); redraw((n) => n + 1); }} />
    </Card>
  </>;
}

export function Reading() {
  const t = useT();
  const [value, setValue] = useState(loadGlobalReaderSettings);
  const [own, setOwn] = useState(countReaderOverrides);
  const set = (patch: Partial<ReaderSettings>) => { saveGlobalReaderSettings(patch); setValue(loadGlobalReaderSettings()); };
  const mode = value.mode === "webtoon" ? "webtoon" : value.direction;
  return <>
    <Scope kind="device">{t("Valores globales · los cambios hechos dentro de una obra tienen prioridad", "Global values · changes made inside a title take priority")}</Scope>
    <Label>{t("Modo de lectura", "Reading mode")}</Label>
    <Segments label={t("Modo de lectura", "Reading mode")} value={mode} onChange={(v) => set(v === "webtoon" ? { mode: "webtoon" } : { mode: value.mode === "double" ? "double" : "single", direction: v as "rtl" | "ltr" })} options={[["rtl", "Manga RTL"], ["ltr", t("Occidental", "Western")], ["webtoon", "Webtoon"]]} />
    <Label>{t("Transición", "Transition")}</Label>
    <Segments label={t("Transición", "Transition")} value={value.transition || "slide"} onChange={(v) => set({ transition: v as ReaderSettings["transition"] })} options={[["slide", t("Deslizar", "Slide")], ["curl", t("Papel 3D", "3D paper")], ["instant", t("Instantánea", "Instant")]]} />
    <Label>{t("Pantalla", "Display")}</Label>
    <Card>
      <Switch title={t("Pantalla completa", "Full screen")} checked={value.immersive !== false} onChange={(v) => set({ immersive: v })} />
      <Switch title={t("Mantener la pantalla encendida", "Keep screen on")} checked={value.keepAwake !== false} onChange={(v) => set({ keepAwake: v })} />
      <Switch title={t("Recortar márgenes blancos", "Crop white margins")} checked={!!value.crop} onChange={(v) => set({ crop: v })} />
      <Switch title={t("Número de página", "Page number")} checked={value.counter !== false} onChange={(v) => set({ counter: v })} />
      <Switch title={t("Barra de progreso", "Progress bar")} checked={value.progressBar !== false} onChange={(v) => set({ progressBar: v })} />
      <Switch title={t("Reducir brillo de imágenes", "Dim images")} checked={!!value.dim} onChange={(v) => set({ dim: v })} />
    </Card>
    <Label>{t("Gestos y carga", "Gestures and loading")}</Label>
    <Card>
      {hasVolumeKeys() && <Switch title={t("Pasar página con el volumen", "Turn pages with volume keys")} checked={!!value.volumeKeys} onChange={(v) => set({ volumeKeys: v })} />}
      <Switch title={t("Zoom con pellizco", "Pinch to zoom")} checked={value.zoomGestures !== false} onChange={(v) => set({ zoomGestures: v })} />
      <Switch title={t("Doble toque para ampliar", "Double tap to zoom")} checked={value.doubleTap !== false} onChange={(v) => set({ doubleTap: v })} />
      <Switch title={t("Páginas dobles", "Double pages")} checked={value.mode === "double"} onChange={(v) => set({ mode: v ? "double" : "single" })} />
      <Select title={t("Páginas precargadas", "Preloaded pages")} value={String(value.preload || 0)} onChange={(v) => set({ preload: Number(v) })} options={[["0", "Auto"], ["2", "2"], ["3", "3"], ["5", "5"]]} />
    </Card>
    <Card>
      <Row title={t("Obras con ajustes propios", "Titles with their own settings")} value={own} />
      {own > 0 && <Row title={t("Aplicar los globales a todas", "Apply global values to all")} onClick={() => { if (window.confirm(t("¿Borrar los ajustes individuales de todas las obras?", "Remove the individual settings of every title?"))) { clearReaderOverrides(); setOwn(0); } }} />}
    </Card>
  </>;
}

export function Downloads() {
  const [wifi, setWifi] = useState(wifiOnly);
  const t = useT();
  const owner = currentOfflineOwner();
  const [info, setInfo] = useState<{ used: number; free: number | null; chapters: number; read: string[] }>();
  const [limit, setLimit] = useState(() => getOfflineLimit(owner));
  const [ahead, setAhead] = useState(aheadCount);
  const [cleans, setCleans] = useState(cleansRead);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    if (!owner) return;
    try {
      const [chapters, used, capacity] = await Promise.all([listOfflineChapters(owner), offlineOwnerUsage(owner), offlineCapacity()]);
      // Only chapters finished on this device and already synced are safe to remove.
      const read = chapters.filter((c) => c.status === "complete" && !c.pendingProgress && c.lastPage != null && c.lastPage >= c.pageCount - 1).map((c) => c.id);
      setInfo({ used, free: capacity.available, chapters: chapters.length, read });
    } catch { setMessage(t("No se pudo leer el almacenamiento", "Could not read storage")); }
  }, [owner]);
  useEffect(() => { void load(); }, [load]);
  async function removeRead() {
    if (!info?.read.length || !window.confirm(t(`¿Eliminar ${info.read.length} capítulos leídos de este dispositivo?`, `Delete ${info.read.length} read chapters from this device?`))) return;
    try { for (const id of info.read) await removeOfflineChapter(id, owner); } catch { setMessage(t("No se pudieron eliminar todos", "Could not delete all of them")); }
    await load();
  }
  return <>
    <Scope kind="device">{t("En este dispositivo", "On this device")}</Scope>
    <Card>
      <Switch title={t("Descargar solo con Wi-Fi", "Download on Wi-Fi only")} checked={wifi} onChange={(v) => { setWifiOnly(v); setWifi(v); }} />
      <Row title={t("Espacio usado por descargas", "Space used by downloads")} value={info ? size(info.used) : "—"} />
      <Row title={t("Espacio disponible", "Available space")} value={info?.free != null ? size(info.free) : "—"} />
      <Row title={t("Capítulos guardados", "Saved chapters")} value={info?.chapters ?? "—"} />
      {owner && <Select title={t("Límite de almacenamiento", "Storage limit")} value={String(limit)} onChange={(v) => { setOfflineLimit(owner, Number(v)); setLimit(Number(v)); }} options={[...new Set([2, 5, 10, 25, 50].map((g) => g * 1024 ** 3).concat(limit))].sort((a, b) => a - b).map((b) => [String(b), size(b)])} />}
    </Card>
    <Card>
      <Select title={t("Descargar los siguientes al leer", "Save the next ones while reading")} value={String(ahead)} onChange={(v) => { setAheadCount(Number(v)); setAhead(Number(v)); if (Number(v)) askNotifications(); }} options={AHEAD.map((n) => [String(n), n ? t(n === 1 ? "1 capítulo" : `${n} capítulos`, n === 1 ? "1 chapter" : `${n} chapters`) : t("No", "No")])} />
      <Switch title={t("Borrar los ya leídos", "Delete finished ones")} checked={cleans} onChange={(v) => { setCleansRead(v); setCleans(v); }} />
    </Card>
    <p className="st-note">{t("Solo con obras de tu biblioteca y sin pasar del límite de almacenamiento.", "Only for titles in your library and within the storage limit.")}</p>
    <Card>
      <Row title={t("Gestionar descargas", "Manage downloads")} href="/offline" />
      {!!info?.read.length && <Row title={t("Eliminar capítulos leídos", "Delete read chapters")} value={info.read.length} onClick={() => void removeRead()} />}
    </Card>
    {message && <p role="alert" className="st-note">{message}</p>}
  </>;
}

const exportable = (key: string) => key.startsWith("ohara.preference.") || key === "ohara.language" || key === "ohara.reader.global.v1";

export function DataPage() {
  const t = useT();
  const [cache, setCache] = useState<number>();
  const [message, setMessage] = useState("");
  const load = () => void mediaCacheSize().then(setCache).catch(() => setCache(undefined));
  useEffect(load, []);
  function exportPreferences() {
    const data = Object.fromEntries(Object.keys(localStorage).filter(exportable).map((k) => [k, localStorage.getItem(k)]));
    setMessage(JSON.stringify({ app: "ohara-reader", version: 1, data }));
  }
  function importPreferences() {
    const raw = window.prompt(t("Pega las preferencias exportadas", "Paste the exported preferences"));
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { app?: string; data?: Record<string, unknown> };
      if (parsed.app !== "ohara-reader" || !parsed.data) throw new Error();
      for (const [k, v] of Object.entries(parsed.data)) if (exportable(k) && typeof v === "string" && v.length < 4000) localStorage.setItem(k, v);
      window.location.reload();
    } catch { setMessage(t("El texto no es una exportación válida", "That text is not a valid export")); }
  }
  return <>
    <Scope kind="device">{t("En este dispositivo", "On this device")}</Scope>
    <Card>
      <Row title={t("Caché de portadas e imágenes", "Cover and image cache")} value={cache === undefined ? "—" : size(cache)} />
      <Row title={t("Limpiar caché", "Clear cache")} detail={t("No borra las descargas", "Downloads are kept")} onClick={() => void clearMediaCache().then(load).catch(() => setMessage(t("No se pudo limpiar", "Could not clear")))} />
    </Card>
    <Card>
      <Row title={t("Exportar preferencias", "Export preferences")} detail={t("Sin servidores ni credenciales", "No servers or credentials")} onClick={exportPreferences} />
      <Row title={t("Importar preferencias", "Import preferences")} onClick={importPreferences} />
    </Card>
    {message && <textarea readOnly aria-label={t("Resultado", "Result")} className="st-card w-full p-3 text-xs" rows={5} value={message} onFocus={(e) => e.target.select()} />}
  </>;
}

export function Language() {
  const { choice, setLocale } = useI18n();
  const t = useT();
  return <>
    <Segments label={t("Idioma", "Language")} value={choice} onChange={(v) => setLocale(v as LanguageChoice)} options={[["system", t("Sistema", "System")], ["es", "Español"], ["en", "English"]]} />
    <p className="st-note">{t("Algunas pantallas todavía tienen textos solo en español.", "Some screens still show Spanish-only text.")}</p>
  </>;
}
