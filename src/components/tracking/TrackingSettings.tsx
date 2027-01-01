import { useCallback, useEffect, useMemo, useState } from "react";
import { tr } from "@/i18n";
import SuwayomiImage from "@/components/SuwayomiImage";
import { Card, Row, Scope } from "@/components/settings/controls";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import { finishLogin, startLogin, type Tracker } from "@/services/tracking";

const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

export default function TrackingSettings() {
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => server ? new SuwayomiClient(server) : null, [server?.id, server?.url]);
  const [trackers, setTrackers] = useState<Tracker[]>([]);
  const [form, setForm] = useState(0);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    if (!client) return;
    setBusy(true);
    try { setTrackers((await client.trackers()).trackers.nodes as unknown as Tracker[]); }
    catch (error) { setMessage(reason(error)); }
    finally { setBusy(false); }
  }, [client]);
  useEffect(() => {
    if (!client) return;
    const finish = () => void finishLogin(client).then((done) => { if (done) setMessage(tr("Cuenta conectada", "Account connected")); }).catch((error) => setMessage(reason(error))).then(load);
    finish();
    window.addEventListener("ohara:tracker-return", finish);
    return () => window.removeEventListener("ohara:tracker-return", finish);
  }, [client, load]);
  if (!server || !client) return <p className="st-note">{tr("Conecta primero un servidor.", "Connect a server first.")}</p>;

  async function run(action: "track.login" | "track.logout", input: Record<string, unknown>) {
    setBusy(true); setMessage("");
    try { await client!.action(action, input); setForm(0); await load(); }
    catch (error) { setMessage(reason(error)); setBusy(false); }
  }
  return <>
    <Scope kind="user">{tr("Se guarda en tu cuenta de Suwayomi", "Kept in your Suwayomi account")}</Scope>
    <p className="st-note">{tr("Conecta una cuenta y enlaza cada obra desde su ficha. Al terminar un capítulo, tu servidor actualiza la web elegida.", "Connect an account and link each title from its page. When you finish a chapter, your server updates the chosen site.")}</p>
    {message && <p role="status" className="st-note">{message}</p>}
    <Card>{trackers.map((tracker) => <div key={tracker.id}>
      <div className="st-row">
        <SuwayomiImage client={client} path={tracker.icon} alt="" className="size-9 shrink-0 rounded-lg" />
        <span className="st-text">{tracker.name}<small>{!tracker.isLoggedIn ? tr("Sin conectar", "Not connected") : tracker.isTokenExpired ? tr("Acceso caducado: vuelve a conectar", "Access expired: connect again") : tr("Conectado", "Connected")}</small></span>
        <button type="button" disabled={busy} className="track-action" onClick={() => {
          if (tracker.isLoggedIn && !tracker.isTokenExpired) { if (window.confirm(tr(`¿Desconectar ${tracker.name}?`, `Disconnect ${tracker.name}?`))) void run("track.logout", { trackerId: tracker.id }); }
          else if (tracker.authUrl) startLogin(tracker);
          else setForm(form === tracker.id ? 0 : tracker.id);
        }}>{tracker.isLoggedIn && !tracker.isTokenExpired ? tr("Desconectar", "Disconnect") : tr("Conectar", "Connect")}</button>
      </div>
      {form === tracker.id && <form className="track-login" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run("track.login", { trackerId: tracker.id, username: String(data.get("username")), password: String(data.get("password")) });
      }}>
        <input name="username" required autoComplete="username" placeholder={tr("Usuario o correo", "Username or email")} aria-label={tr("Usuario o correo", "Username or email")} />
        <input name="password" type="password" required autoComplete="current-password" placeholder={tr("Contraseña", "Password")} aria-label={tr("Contraseña", "Password")} />
        <button type="submit" disabled={busy} className="track-action">{tr("Entrar", "Sign in")}</button>
      </form>}
    </div>)}</Card>
    <Card>
      {trackers.some((t) => t.isLoggedIn) && <Row title={tr("Enlazar mi biblioteca", "Link my library")} detail={tr("Propone la coincidencia de cada obra y tú confirmas", "Suggests a match for each title and you confirm")} href="/settings/link" />}
      <Row title={tr("Importar mi lista", "Import my list")} detail={tr("De MyAnimeList o AniList a tus fuentes", "From MyAnimeList or AniList to your sources")} href="/settings/import" />
    </Card>
    {busy && !trackers.length && <p role="status" className="st-note">{tr("Cargando…", "Loading…")}</p>}
    <p className="st-note">{tr("AniList, MyAnimeList y similares abren su propia web: esta app nunca ve ni guarda esa contraseña. La vuelta pasa por suwayomi.org.", "AniList, MyAnimeList and similar open their own website: that password is never seen or stored here. The way back goes through suwayomi.org.")}</p>
  </>;
}
