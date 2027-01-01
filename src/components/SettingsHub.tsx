import { useEffect, useState } from "react";
import { ArrowLeft, BarChart3, BookOpen, Database, Download, Info, Languages, Library, ListChecks, Palette, Plug, Server, Shield } from "lucide-react";
import { DesktopRail, MobileNavigation } from "@/components/PrimaryNavigation";
import SuwayomiExtensionsSettings from "@/components/SuwayomiExtensionsSettings";
import { useI18n } from "@/i18n";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import { Card, Label, Row } from "@/components/settings/controls";
import { Appearance, DataPage, Downloads, Language, Reading } from "@/components/settings/LocalPages";
import { About, LibraryPage, Privacy, ServerPage } from "@/components/settings/ServerPages";
import TrackingSettings from "@/components/tracking/TrackingSettings";
import LinkLibrary from "@/components/tracking/LinkLibrary";
import ImportList from "@/components/tracking/ImportList";
import RepeatedWorks from "@/components/settings/RepeatedWorks";
import LibraryGaps from "@/components/settings/LibraryGaps";
import Stats from "@/components/stats/Stats";
import "@/components/settings/settings.css";

const pages = {
  appearance: [Palette, "Apariencia", "Appearance", "Tema, acento y portadas", "Theme, accent and covers", Appearance],
  reader: [BookOpen, "Lectura", "Reading", "Modo, transiciones y gestos", "Mode, transitions and gestures", Reading],
  downloads: [Download, "Descargas", "Downloads", "Almacenamiento del dispositivo", "Device storage", Downloads],
  data: [Database, "Datos y almacenamiento", "Data and storage", "Caché y preferencias", "Cache and preferences", DataPage],
  privacy: [Shield, "Privacidad y seguridad", "Privacy and security", "Sesión y credenciales", "Session and credentials", Privacy],
  language: [Languages, "Idioma", "Language", "Español, inglés o sistema", "Spanish, English or system", Language],
  suwayomi: [Library, "Biblioteca y actualizaciones", "Library and updates", "Tu cuenta de Suwayomi", "Your Suwayomi account", LibraryPage],
  tracking: [ListChecks, "Seguimiento", "Tracking", "AniList, MyAnimeList y otras", "AniList, MyAnimeList and others", TrackingSettings],
  link: [ListChecks, "Enlazar mi biblioteca", "Link my library", "", "", LinkLibrary],
  import: [ListChecks, "Importar mi lista", "Import my list", "", "", ImportList],
  gaps: [Library, "Capítulos que faltan", "Missing chapters", "", "", LibraryGaps],
  repeated: [Library, "Obras repetidas", "Repeated titles", "", "", RepeatedWorks],
  stats: [BarChart3, "Estadísticas", "Statistics", "Capítulos, rachas y géneros", "Chapters, streaks and genres", Stats],
  extensions: [Plug, "Fuentes y extensiones", "Sources and extensions", "Instaladas y repositorios", "Installed and repositories", SuwayomiExtensionsSettings],
  servers: [Server, "Servidor", "Server", "Conexión y acceso", "Connection and access", ServerPage],
  about: [Info, "Acerca de Ohara Reader", "About Ohara Reader", "Versión y licencias", "Version and licenses", About],
} as const;
type Page = keyof typeof pages;
const current = () => { const id = location.pathname.split("/")[2] || ""; return id in pages ? (id as Page) : null; };

export default function SettingsHub() {
  const { locale } = useI18n();
  const es = locale === "es";
  const [page, setPage] = useState<Page | null>(current);
  const server = loadSuwayomiServers()[0];
  useEffect(() => {
    const change = () => setPage(current());
    window.addEventListener("popstate", change);
    return () => window.removeEventListener("popstate", change);
  }, []);
  // html and body can both be scroll containers here, so reset them all.
  useEffect(() => { for (const el of [document.documentElement, document.body]) el.scrollTop = 0; }, [page]);
  // Each sub-screen is a history entry, so the Android back gesture returns to the list.
  const open = (id: Page) => { history.pushState({ settings: true }, "", "/settings/" + id); setPage(id); };
  const back = () => { if (history.state?.settings) history.back(); else { history.replaceState(null, "", "/settings"); setPage(null); } };
  const row = (id: Page) => {
    const [Icon, nameEs, nameEn, detailEs, detailEn] = pages[id];
    return <Row key={id} icon={<Icon size={17} />} title={es ? nameEs : nameEn} detail={es ? detailEs : detailEn} onClick={() => open(id)} />;
  };
  const active = page ? pages[page] : null;
  const Body = active?.[5];
  return <div><DesktopRail section="settings" /><MobileNavigation section="settings" /><main className="or-content universal-settings">
    <header className="st-head">
      {active && <button type="button" aria-label={es ? "Volver" : "Back"} onClick={back}><ArrowLeft /></button>}
      <h1>{active ? (es ? active[1] : active[2]) : es ? "Ajustes" : "Settings"}</h1>
    </header>
    {Body ? <Body key={page} /> : <>
      <Card><Row icon={<Server size={17} />} title={server?.name || (es ? "Sin servidor" : "No server")} detail={server?.url || (es ? "Configurar Suwayomi" : "Set up Suwayomi")} onClick={() => open("servers")} /></Card>
      <Label>{es ? "Esta aplicación" : "This app"}</Label>
      <Card>{(["appearance", "reader", "downloads", "data", "privacy", "language"] as const).map(row)}</Card>
      <Label>Suwayomi</Label>
      <Card>{(["suwayomi", "tracking", "stats", "extensions", "servers"] as const).map(row)}</Card>
      <Card>{row("about")}</Card>
    </>}
  </main></div>;
}
