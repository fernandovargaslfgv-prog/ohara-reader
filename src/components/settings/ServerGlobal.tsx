import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/i18n";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import { Card, Label, Row, Scope, Select, Switch } from "./controls";

type Values = Record<string, boolean | number>;

export default function ServerGlobal() {
  const { locale } = useI18n();
  const t = (es: string, en: string) => (locale === "es" ? es : en);
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => (server ? new SuwayomiClient(server) : null), [server?.id, server?.url]);
  const [values, setValues] = useState<Values>();
  const [state, setState] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!client) return;
    setState("loading");
    // Servers without accounts have no profile; Suwayomi still has the last word.
    const roles = await client.userProfile().then((p) => (p.user as { roles?: unknown }).roles).catch(() => undefined);
    if (Array.isArray(roles) && !roles.includes("ADMIN")) return setState("denied");
    try { setValues((await client.serverSettings()).settings); setState("ready"); }
    catch { setState("error"); }
  }, [client]);
  useEffect(() => { void load(); }, [load]);

  async function save(key: string, value: boolean | number) {
    if (!client || busy || !window.confirm(t("Este cambio afecta a todos los usuarios del servidor. ¿Guardar?", "This change affects every user of the server. Save it?"))) return;
    setBusy(true); setMessage("");
    try {
      await client.action("settings.server", { settings: { [key]: value } });
      // Show what the server actually kept, not what was requested.
      setValues((await client.serverSettings()).settings);
      setMessage(t("Guardado en el servidor", "Saved on the server"));
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }

  if (!client) return null;
  const toggle = (key: string, title: string) => <Switch title={title} checked={!!values?.[key]} onChange={(v) => void save(key, v)} />;
  const number = (key: string, title: string, choices: [number, string][]) => {
    const current = Number(values?.[key] ?? 0);
    const all = choices.some(([n]) => n === current) ? choices : [...choices, [current, String(current)] as [number, string]];
    return <Select title={title} value={String(current)} onChange={(v) => void save(key, Number(v))} options={all.map(([n, label]) => [String(n), label])} />;
  };
  const days = (list: number[], zero: string): [number, string][] => list.map((n) => [n, n ? `${n} ${t("días", "days")}` : zero]);

  return <>
    <Scope kind="server">{t("Ajustes globales: afectan a todos los usuarios del servidor", "Global settings: they affect every user of the server")}</Scope>
    {state === "loading" && <p role="status" className="st-note">{t("Cargando…", "Loading…")}</p>}
    {state === "denied" && <p className="st-note">{t("Solo un administrador puede verlos.", "Only an administrator can see them.")}</p>}
    {state === "error" && <Card><Row title={t("No se pudieron cargar. Reintentar", "Could not load. Retry")} onClick={() => void load()} /></Card>}
    {state === "ready" && <>
      <Label>{t("Actualizaciones y descargas", "Updates and downloads")}</Label>
      <Card>
        {number("globalUpdateInterval", t("Actualizar biblioteca cada", "Update library every"), [0, 6, 12, 24, 48, 168].map((n) => [n, n ? `${n} h` : t("Nunca", "Never")]))}
        {number("maxSourcesInParallel", t("Fuentes en paralelo", "Sources in parallel"), [1, 3, 6, 10, 20].map((n) => [n, String(n)]))}
        {toggle("downloadAsCbz", t("Guardar descargas como CBZ", "Save downloads as CBZ"))}
      </Card>
      <Label>{t("Copias de seguridad automáticas", "Automatic backups")}</Label>
      <Card>
        {number("backupInterval", t("Crear una copia cada", "Create a backup every"), days([0, 1, 7, 14, 30], t("Nunca", "Never")))}
        {number("backupTTL", t("Conservar copias", "Keep backups"), days([0, 7, 14, 30, 90], t("Siempre", "Forever")))}
        {toggle("autoBackupIncludeManga", "Manga")}
        {toggle("autoBackupIncludeCategories", t("Categorías", "Categories"))}
        {toggle("autoBackupIncludeChapters", t("Capítulos", "Chapters"))}
        {toggle("autoBackupIncludeHistory", t("Historial", "History"))}
        {toggle("autoBackupIncludeTracking", "Tracking")}
      </Card>
      <Label>{t("Avanzado", "Advanced")}</Label>
      <Card>{toggle("debugLogsEnabled", t("Registro de depuración", "Debug logging"))}</Card>
    </>}
    {message && <p role="status" className="st-note">{message}</p>}
  </>;
}
