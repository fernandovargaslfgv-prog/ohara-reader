import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/i18n";
import pkg from "../../../package.json";
import SuwayomiCategoryManager from "@/components/SuwayomiCategoryManager";
import SuwayomiPersonalSettings from "@/components/SuwayomiPersonalSettings";
import SuwayomiServerDownloads from "@/components/SuwayomiServerDownloads";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import SuwayomiSettings from "@/components/SuwayomiSettings";
import ServerGlobal from "./ServerGlobal";
import { Card, Label, Row, Scope, Switch } from "./controls";
import { incognito, setIncognito } from "@/services/incognito";
import { canOpenLinks, openExternal } from "@/services/appBridge";
import { checkUpdate, setUpdatesEnabled, updatesEnabled } from "@/services/updates";
import { alertsAvailable, alertsEnabled, checkAlertsNow, setAlerts } from "@/services/alerts";

const useServer = () => {
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => (server ? new SuwayomiClient(server) : null), [server?.id, server?.url]);
  return { server, client };
};
const useT = () => { const { locale } = useI18n(); return (es: string, en: string) => (locale === "es" ? es : en); };

export function LibraryPage() {
  const t = useT();
  const { client } = useServer();
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [message, setMessage] = useState("");
  const [alerts, setAlertsOn] = useState(alertsEnabled);
  const load = useCallback(async () => {
    if (!client) return;
    try { setCategories((await client.categories()).categories.nodes as { id: number; name: string }[]); }
    catch { setMessage(t("No se pudieron cargar las categorías", "Could not load categories")); }
  }, [client]);
  useEffect(() => { void load(); }, [load]);
  if (!client) return <p className="st-note">{t("Conecta primero un servidor.", "Connect a server first.")}</p>;
  async function run(action: "library.update" | "library.stopUpdate", done: string) {
    try { await client!.action(action, {}); setMessage(done); }
    catch (e) { setMessage(e instanceof Error ? e.message : String(e)); }
  }
  return <>
    <Scope kind="user">{t("Tu cuenta de Suwayomi", "Your Suwayomi account")}</Scope>
    <Card><Row title={t("Capítulos que faltan", "Missing chapters")} detail={t("Obras cuya fuente se salta capítulos", "Titles whose source skips chapters")} href="/settings/gaps" /><Row title={t("Obras repetidas", "Repeated titles")} detail={t("Une en una sola las que tienes de varias fuentes", "Merges into one those you have from several sources")} href="/settings/repeated" /></Card>
    {alertsAvailable() && <>
      <Label>{t("Avisos en este dispositivo", "Alerts on this device")}</Label>
      <Card>
        <Switch title={t("Avisar de capítulos nuevos", "Notify me about new chapters")} checked={alerts} onChange={(v) => {
          const url = loadSuwayomiServers()[0]?.url || "";
          void setAlerts(url, v).then(() => { setAlertsOn(v); setMessage(""); }).catch((e) => setMessage(e instanceof Error ? e.message : String(e)));
        }} />
        {alerts && <Row title={t("Comprobar ahora", "Check now")} detail={t("Llega una notificación en unos segundos", "A notification arrives in a few seconds")} onClick={checkAlertsNow} />}
      </Card>
      {message && <p role="status" className="st-note">{message}</p>}
    </>}
    <Label>{t("Categorías", "Categories")}</Label>
    <SuwayomiCategoryManager compact client={client} categories={categories} onChanged={load} />
    <Label>{t("Actualización y descargas automáticas", "Updates and automatic downloads")}</Label>
    <SuwayomiPersonalSettings />
    <Card>
      <Row title={t("Actualizar biblioteca ahora", "Update library now")} onClick={() => { if (window.confirm(t("¿Pedir al servidor que actualice la biblioteca?", "Ask the server to update the library?"))) void run("library.update", t("Actualización iniciada", "Update started")); }} />
      <Row title={t("Detener actualización", "Stop update")} onClick={() => void run("library.stopUpdate", t("Actualización detenida", "Update stopped"))} />
    </Card>
    {message && <p role="status" className="st-note">{message}</p>}
    <Label>{t("Cola de descargas del servidor", "Server download queue")}</Label>
    <SuwayomiServerDownloads />
  </>;
}

export function ServerPage() {
  return <><SuwayomiSettings /><ServerGlobal /></>;
}

export function Privacy() {
  const t = useT();
  const { server, client } = useServer();
  const [message, setMessage] = useState("");
  const [adult, setAdult] = useState(() => localStorage.getItem("ohara.preference.adult") === "1");
  const [hidden, setHidden] = useState(incognito);
  async function logout() {
    if (!client || !window.confirm(t("¿Cerrar la sesión de Suwayomi en este dispositivo?", "Sign out of Suwayomi on this device?"))) return;
    try { await client.disconnect(); window.location.assign("/settings/servers"); }
    catch { setMessage(t("No se pudo cerrar la sesión", "Could not sign out")); }
  }
  return <>
    <Card>
      <Switch title={t("Modo incógnito", "Incognito mode")} checked={hidden} onChange={(v) => { setIncognito(v); setHidden(v); }} />
    </Card>
    <p className="st-note">{t("No guarda historial ni progreso. Se apaga solo al cerrar la app.", "Keeps no history or progress. It turns itself off when the app closes.")}</p>
    <Card>
      <Switch title={t("Mostrar fuentes para adultos (+18)", "Show adult sources (18+)")} checked={adult} onChange={(v) => {
        if (v && !window.confirm(t("Confirma que eres mayor de edad.", "Confirm you are an adult."))) return;
        localStorage.setItem("ohara.preference.adult", v ? "1" : "0"); setAdult(v);
      }} />
    </Card>
    <Card>
      <Row title={t("Contraseña", "Password")} detail={t("No se guarda en las preferencias de la app", "Not stored in the app preferences")} />
      <Row title={t("Servidor actual", "Current server")} detail={server?.url || t("Ninguno", "None")} />
    </Card>
    {client && <Card><Row title={t("Cerrar sesión", "Sign out")} detail={t("Las descargas del dispositivo se conservan", "Device downloads are kept")} onClick={() => void logout()} /></Card>}
    {message && <p role="alert" className="st-note">{message}</p>}
  </>;
}

export function About() {
  const t = useT();
  const { client } = useServer();
  const [version, setVersion] = useState("—");
  const [check, setCheck] = useState(updatesEnabled);
  const [found, setFound] = useState("");
  async function look() {
    setFound(t("Buscando…", "Checking…"));
    try {
      const update = await checkUpdate(true);
      setFound(update ? t(`Disponible la ${update.version}`, `${update.version} is available`) : t("Tienes la última versión", "You have the latest version"));
      if (update) openExternal(update.url);
    } catch { setFound(t("No se pudo comprobar", "Could not check")); }
  }
  useEffect(() => { void client?.status().then((s) => setVersion(s.version)).catch(() => setVersion(t("Sin conexión", "Offline"))); }, [client]);
  return <>
    <Card>
      <Row title="Ohara Reader" detail={t("Cliente independiente para Suwayomi", "Independent client for Suwayomi")} value={pkg.version} />
      <Row title={t("Versión del servidor", "Server version")} value={version} />
      <Row title={t("Probado con", "Tested with")} value="Suwayomi v2.4.2539" />
    </Card>
    {canOpenLinks() && <Card>
      <Switch title={t("Avisar de versiones nuevas", "Tell me about new versions")} checked={check} onChange={(v) => { setUpdatesEnabled(v); setCheck(v); }} />
      <Row title={t("Buscar versión nueva", "Check for updates")} detail={found || undefined} onClick={() => void look()} />
    </Card>}
    <Label>{t("Dependencias de código abierto", "Open source dependencies")}</Label>
    <Card>{Object.entries(pkg.dependencies).map(([name, v]) => <Row key={name} title={name} value={v} />)}</Card>
  </>;
}
