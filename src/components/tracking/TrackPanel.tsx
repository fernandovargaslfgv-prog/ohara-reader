import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { tr } from "@/i18n";
import { openExternal } from "@/services/appBridge";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import type { Tracker } from "@/services/tracking";

type Row = Record<string, unknown>;
const STATUS: Record<string, string> = { Reading: "Leyendo", Completed: "Terminado", "On hold": "En pausa", Dropped: "Abandonado", "Plan to read": "Pendiente", Repeating: "Releyendo", Rereading: "Releyendo" };
const statusName = (name: string) => tr(STATUS[name] || name, name);
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Links a title with the connected sites and edits its state there. */
export default function TrackPanel({ client, mangaId, title }: { client: SuwayomiClient; mangaId: number; title: string }) {
  const [trackers, setTrackers] = useState<Tracker[] | null>(null);
  const [records, setRecords] = useState<Row[]>([]);
  const [finding, setFinding] = useState(0);
  const [query, setQuery] = useState(title);
  const [results, setResults] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const [sites, linked] = await Promise.all([client.trackers(), client.trackRecords(mangaId)]);
    setTrackers((sites.trackers.nodes as unknown as Tracker[]).filter((t) => t.isLoggedIn));
    setRecords(linked);
  }, [client, mangaId]);
  const attempt = async (work: () => Promise<unknown>) => {
    setBusy(true); setMessage("");
    try { await work(); } catch (error) { setMessage(reason(error)); } finally { setBusy(false); }
  };
  useEffect(() => { void attempt(load); }, [load]);
  const change = (input: Row) => attempt(async () => { await client.action("track.update", input); await load(); });
  const search = (trackerId: number, text: string) => attempt(async () => { setResults(null); setResults((await client.searchTracker(trackerId, text)).slice(0, 12)); });

  return <section className="track-panel">
    <h2>{tr("Seguimiento", "Tracking")}</h2>
    {message && <p role="alert">{message}</p>}
    {!trackers && busy && <p role="status">{tr("Cargando…", "Loading…")}</p>}
    {trackers?.length === 0 && <p>{tr("No tienes ninguna cuenta conectada. ", "You have no connected account. ")}<a href="/settings/tracking">{tr("Conectar AniList, MyAnimeList…", "Connect AniList, MyAnimeList…")}</a></p>}
    {trackers?.map((tracker) => {
      const record = records.find((r) => r.trackerId === tracker.id);
      return <article key={tracker.id}>
        <header><strong>{tracker.name}</strong>
          {record ? <button type="button" disabled={busy} onClick={() => { if (window.confirm(tr("¿Dejar de enlazar esta obra? Lo que hay en la web no se borra.", "Unlink this title? Nothing is deleted on the site."))) void attempt(async () => { await client.action("track.unbind", { recordId: record.id }); await load(); }); }}>{tr("Quitar", "Unlink")}</button>
            : <button type="button" disabled={busy} onClick={() => { if (finding === tracker.id) return setFinding(0); setFinding(tracker.id); setQuery(title); void search(tracker.id, title); }}>{tr("Enlazar", "Link")}</button>}
        </header>
        {record && <>
          <button type="button" className="track-title" onClick={() => openExternal(String(record.remoteUrl))}>{String(record.title)}</button>
          <div className="track-fields">
            <label>{tr("Estado", "Status")}<select disabled={busy} value={String(record.status)} onChange={(e) => void change({ recordId: record.id, status: Number(e.target.value) })}>
              {!tracker.statuses?.some((s) => s.value === record.status) && <option value={String(record.status)}>—</option>}
              {tracker.statuses?.map((s) => <option key={s.value} value={s.value}>{statusName(s.name)}</option>)}</select></label>
            <label>{tr("Capítulo", "Chapter")}<input key={String(record.lastChapterRead)} type="number" min="0" step="any" disabled={busy} defaultValue={Number(record.lastChapterRead)} onBlur={(e) => { const n = Number(e.target.value); if (e.target.value && n >= 0 && n !== Number(record.lastChapterRead)) void change({ recordId: record.id, lastChapterRead: n }); }} /></label>
            {!!tracker.scores?.length && <label>{tr("Nota", "Score")}<select disabled={busy} value={String(record.displayScore)} onChange={(e) => void change({ recordId: record.id, scoreString: e.target.value })}>
              {!tracker.scores.includes(String(record.displayScore)) && <option value={String(record.displayScore)}>{String(record.displayScore) || "—"}</option>}
              {tracker.scores.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>}
          </div>
        </>}
        {!record && finding === tracker.id && <>
          <form onSubmit={(e) => { e.preventDefault(); void search(tracker.id, query); }}>
            <input value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} aria-label={tr("Título", "Title")} />
            <button type="submit" disabled={busy || !query.trim()} aria-label={tr("Buscar", "Search")}><Search size={18} /></button>
          </form>
          {busy && !results && <p role="status">{tr("Buscando…", "Searching…")}</p>}
          {results?.length === 0 && <p>{tr("Sin resultados.", "No results.")}</p>}
          {results?.map((hit) => <button type="button" key={String(hit.remoteId)} className="track-hit" disabled={busy} onClick={() => void attempt(async () => { await client.action("track.bind", { mangaId, trackerId: tracker.id, remoteId: String(hit.remoteId) }); setFinding(0); setResults(null); await load(); })}>
            <strong>{String(hit.title)}</strong><small>{[hit.publishingType, String(hit.startDate || "").slice(0, 4), Number(hit.totalChapters) > 0 && hit.totalChapters + tr(" capítulos", " chapters")].filter(Boolean).join(" · ")}</small>
          </button>)}
        </>}
      </article>;
    })}
  </section>;
}
