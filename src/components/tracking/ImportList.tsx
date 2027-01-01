import { useEffect, useMemo, useRef, useState } from "react";
import { tr, useI18n } from "@/i18n";
import { Card, Row, Switch } from "@/components/settings/controls";
import { openExternal } from "@/services/appBridge";
import { readAniList, readMalFile, type ListEntry } from "@/services/malList";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { findWork, type Source } from "@/services/suwayomi/rescue";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import RestingSources from "@/components/explore/RestingSources";
import { worthAsking } from "@/services/suwayomi/sourceHealth";

type Found = ListEntry & { hit: Awaited<ReturnType<typeof findWork>>; picked: boolean; state?: "done" | "failed" };
const STATUS: Record<string, string> = { Reading: "Leyendo", Completed: "Terminado", "On-Hold": "En pausa", Dropped: "Abandonado", "Plan to Read": "Pendiente" };
const MAX_SOURCES = 8;

/** Brings a MyAnimeList or AniList list: each title is looked up in the installed sources and added only when confirmed. */
export default function ImportList() {
  const { locale } = useI18n();
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => server ? new SuwayomiClient(server) : null, [server?.id, server?.url]);
  const [entries, setEntries] = useState<ListEntry[]>([]);
  const [wanted, setWanted] = useState<string[]>(["Reading", "Plan to Read"]);
  const [marks, setMarks] = useState(true);
  const [found, setFound] = useState<Found[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState("");
  const [user, setUser] = useState("");
  const [asking, setAsking] = useState(false);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  if (!server || !client) return <p className="st-note">{tr("Conecta primero un servidor.", "Connect a server first.")}</p>;

  async function load(file: File | undefined) {
    if (!file) return;
    setMessage(""); setFound([]);
    try { setEntries(await readMalFile(file)); }
    catch { setEntries([]); setMessage(tr("Ese archivo no es una lista de manga exportada de MyAnimeList.", "That file is not a manga list exported from MyAnimeList.")); }
  }
  async function ask() {
    stop(); setAsking(true); setMessage(""); setFound([]); setEntries([]);
    try { setEntries(await readAniList(user)); }
    catch (error) { setMessage(error instanceof Error && error.message === "user" ? tr("No hay ninguna lista pública de manga con ese usuario.", "There is no public manga list with that name.") : tr("AniList no responde. Inténtalo en un rato.", "AniList is not answering. Try again in a while.")); }
    setAsking(false);
  }
  const statuses = [...new Set(entries.map((e) => e.status))];
  const chosen = entries.filter((e) => wanted.includes(e.status));
  async function search() {
    const controller = run.current = new AbortController(), { signal } = controller;
    setFound([]); setMessage(""); setProgress({ done: 0, total: chosen.length });
    try {
      const all = (await client!.sources()).sources.nodes as unknown as Source[];
      const sources = worthAsking(all.filter((s) => String(s.id) !== "0" && s.lang.split("-")[0].toLowerCase() === locale), server.url).slice(0, MAX_SOURCES);
      if (!sources.length) throw new Error(tr("No tienes fuentes instaladas en tu idioma.", "You have no sources installed in your language."));
      for (const [index, entry] of chosen.entries()) {
        if (signal.aborted) break;
        setProgress({ done: index, total: chosen.length });
        const hit = await findWork(client!, server.url, sources, entry.title, signal);
        if (!signal.aborted) setFound((list) => [...list, { ...entry, hit, picked: Boolean(hit && !hit.inLibrary) }]);
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    if (run.current === controller) setProgress(null);
  }
  const stop = () => { run.current?.abort(); setProgress(null); };
  const picked = found.filter((f) => f.picked && f.hit && f.state !== "done");
  async function add() {
    setAdding(true); setMessage("");
    let added = 0;
    for (const item of picked) {
      let state: Found["state"] = "done";
      try {
        await client!.updateLibrary(item.hit!.mangaId, true);
        if (marks && item.read > 0) {
          const { chapters } = (await client!.fetchManga(item.hit!.mangaId)).fetchMangaAndChapters;
          const ids = chapters.filter((c) => Number(c.chapterNumber) >= 0 && Number(c.chapterNumber) <= item.read && !c.isRead).map((c) => Number(c.id));
          for (let at = 0; at < ids.length; at += 400) await client!.action("chapters.update", { ids: ids.slice(at, at + 400), patch: { isRead: true } });
        }
        added++;
      } catch { state = "failed"; }
      setFound((list) => list.map((x) => x.title === item.title ? { ...x, state } : x));
    }
    setMessage(tr(added === 1 ? "1 obra añadida a tu biblioteca." : `${added} obras añadidas a tu biblioteca.`, added === 1 ? "1 title added to your library." : `${added} titles added to your library.`));
    setAdding(false);
  }
  const note = (item: Found) => item.state === "done" ? tr("Añadida", "Added") : item.state === "failed" ? tr("No se pudo añadir del todo", "Could not be fully added")
    : !item.hit ? tr("No está en tus fuentes", "Not in your sources") : item.hit.inLibrary ? tr("Ya está en tu biblioteca", "Already in your library") : item.hit.source;
  return <>
    <p className="st-note">{tr("Con MyAnimeList, descarga tu lista y elige aquí el archivo: se lee en este dispositivo. Con AniList basta tu usuario, si tu lista es pública.", "With MyAnimeList, download your list and choose the file here: it is read on this device. With AniList your name is enough, if your list is public.")}</p>
    <Card>
      <Row title={tr("1. Exportar en MyAnimeList", "1. Export on MyAnimeList")} detail={tr("Elige «Manga List»", "Choose “Manga List”")} onClick={() => openExternal("https://myanimelist.net/panel.php?go=export")} />
      <label className="st-row"><span className="st-text">{tr("2. Elegir el archivo", "2. Choose the file")}{entries.length > 0 && <small>{entries.length} {entries.length === 1 ? tr("obra", "title") : tr("obras", "titles")}</small>}</span>
        <input type="file" className="sr-only" aria-label={tr("Elegir el archivo", "Choose the file")} onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ""; }} /></label>
    </Card>
    <form className="bulk-form" onSubmit={(event) => { event.preventDefault(); void ask(); }}>
      <input value={user} maxLength={50} autoCapitalize="none" autoCorrect="off" placeholder={tr("Usuario de AniList", "AniList user name")} aria-label={tr("Usuario de AniList", "AniList user name")} onChange={(event) => setUser(event.target.value)} />
      <button type="submit" className="track-action" disabled={asking || !user.trim()}>{asking ? tr("Leyendo…", "Reading…") : tr("Traer lista", "Get list")}</button>
    </form>
    {!progress && <RestingSources server={server.url} />}
    {message && <p role="status" className="st-note">{message}</p>}
    {entries.length > 0 && !found.length && !progress && <>
      <Card>{statuses.map((status) => <Switch key={status} title={`${tr(STATUS[status] || status, status)} · ${entries.filter((e) => e.status === status).length}`} checked={wanted.includes(status)} onChange={(on) => setWanted(on ? [...wanted, status] : wanted.filter((s) => s !== status))} />)}</Card>
      <Card><Switch title={tr("Marcar como leídos los capítulos que ya leíste", "Mark the chapters you already read")} checked={marks} onChange={setMarks} /></Card>
      <button type="button" className="bulk-main" disabled={!chosen.length} onClick={() => void search()}>{tr(`Buscar ${chosen.length} ${chosen.length === 1 ? "obra" : "obras"}`, `Find ${chosen.length} ${chosen.length === 1 ? "title" : "titles"}`)}</button>
    </>}
    {progress && <p role="status" className="st-note bulk-progress"><progress max={progress.total || 1} value={progress.done} /><span>{progress.done}/{progress.total}</span><button type="button" className="track-action" onClick={stop}>{tr("Parar", "Stop")}</button></p>}
    {found.length > 0 && <Card>{[...found].sort((a, b) => Number(Boolean(b.hit)) - Number(Boolean(a.hit))).map((item) => <label key={item.title} className="st-row">
      <span className="st-text">{item.title}<small>{note(item)}{item.hit && !item.hit.inLibrary && item.read > 0 ? tr(` · leídos ${item.read}`, ` · ${item.read} read`) : ""}</small></span>
      {item.hit && !item.hit.inLibrary && item.state !== "done" && <input type="checkbox" className="size-5 accent-red-500" checked={item.picked} disabled={adding} onChange={(event) => setFound((list) => list.map((x) => x.title === item.title ? { ...x, picked: event.target.checked } : x))} />}
    </label>)}</Card>}
    {picked.length > 0 && !progress && <button type="button" className="bulk-main" disabled={adding} onClick={() => void add()}>{adding ? tr("Añadiendo…", "Adding…") : tr(`Añadir ${picked.length} a mi biblioteca`, `Add ${picked.length} to my library`)}</button>}
  </>;
}
