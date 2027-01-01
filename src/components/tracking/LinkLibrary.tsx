import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/i18n";
import { Card, Segments } from "@/components/settings/controls";
import { propose, unlinkedWorks, type Proposal } from "@/services/linking";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import type { Tracker } from "@/services/tracking";

type Row = Record<string, unknown>;
type Item = { id: number; title: string; proposal: Proposal; choice: string; state?: "done" | "failed" };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const describe = (hit: Row) => [hit.title, hit.publishingType, String(hit.startDate || "").slice(0, 4)].filter(Boolean).join(" · ");

/** Links every library title with a site in one go. Nothing is sent before the reader confirms. */
export default function LinkLibrary() {
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => server ? new SuwayomiClient(server) : null, [server?.id, server?.url]);
  const [trackers, setTrackers] = useState<Tracker[] | null>(null);
  const [tracker, setTracker] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  useEffect(() => {
    void client?.trackers().then((data) => {
      const ready = (data.trackers.nodes as unknown as Tracker[]).filter((t) => t.isLoggedIn && !t.isTokenExpired);
      setTrackers(ready); setTracker(ready[0]?.id || 0);
    }).catch((error) => setMessage(error instanceof Error ? error.message : String(error)));
  }, [client]);
  if (!client) return <p className="st-note">{tr("Conecta primero un servidor.", "Connect a server first.")}</p>;
  if (trackers?.length === 0) return <p className="st-note">{tr("Conecta primero una cuenta en Seguimiento.", "Connect an account in Tracking first.")}</p>;

  async function search() {
    const controller = run.current = new AbortController(), { signal } = controller;
    setItems([]); setMessage(""); setProgress({ done: 0, total: 0 });
    try {
      const works = await unlinkedWorks(client!, tracker);
      let failures = 0;
      if (!works.length) setMessage(tr("Toda tu biblioteca está enlazada.", "Your whole library is linked."));
      for (const [index, work] of works.entries()) {
        if (signal.aborted) break;
        setProgress({ done: index, total: works.length });
        const proposal = await propose(client!, tracker, work.title, signal).catch(() => null);
        if (signal.aborted) break;
        failures = proposal ? 0 : failures + 1;
        if (failures >= 3) { setMessage(tr("La web no responde. Espera un rato y vuelve a intentarlo.", "The site is not answering. Wait a while and try again.")); break; }
        if (proposal) setItems((list) => [...list, { ...work, proposal, choice: proposal.best ? String(proposal.best.remoteId) : "" }]);
        // One title at a time: these sites limit how often they can be asked.
        await pause(700);
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    if (run.current === controller) setProgress(null);
  }
  const stop = () => { run.current?.abort(); setProgress(null); };
  const chosen = items.filter((item) => item.choice && item.state !== "done");
  async function confirm() {
    setSending(true); setMessage("");
    let linked = 0;
    for (const item of chosen) {
      let state: Item["state"] = "done";
      try { await client!.action("track.bind", { mangaId: item.id, trackerId: tracker, remoteId: item.choice }); await client!.trackRead(item.id); linked++; } catch { state = "failed"; }
      setItems((list) => list.map((x) => x.id === item.id ? { ...x, state } : x));
      await pause(400);
    }
    setMessage(tr(linked === 1 ? "1 obra enlazada." : `${linked} obras enlazadas.`, linked === 1 ? "1 title linked." : `${linked} titles linked.`));
    setSending(false);
  }
  const choose = (id: number, choice: string) => setItems((list) => list.map((x) => x.id === id ? { ...x, choice } : x));
  const visible = [...items].sort((a, b) => Number(Boolean(a.proposal.best)) - Number(Boolean(b.proposal.best)));
  return <>
    <p className="st-note">{tr("Se busca cada obra de tu biblioteca que aún no esté enlazada. Revisa las propuestas: nada se envía hasta que confirmes.", "Each library title that is not linked yet is looked up. Check the suggestions: nothing is sent until you confirm.")}</p>
    {trackers && trackers.length > 1 && <Segments label={tr("Web", "Site")} value={String(tracker)} options={trackers.map((t) => [String(t.id), t.name])} onChange={(id) => { stop(); setItems([]); setTracker(Number(id)); }} />}
    {message && <p role="status" className="st-note">{message}</p>}
    {progress
      ? <p role="status" className="st-note bulk-progress"><progress max={progress.total || 1} value={progress.done} /><span>{progress.done}/{progress.total || "…"}</span><button type="button" className="track-action" onClick={stop}>{tr("Parar", "Stop")}</button></p>
      : !items.length && <button type="button" className="bulk-main" disabled={!tracker} onClick={() => void search()}>{tr("Buscar coincidencias", "Find matches")}</button>}
    {items.length > 0 && <Card>{visible.map((item) => <label key={item.id} className="st-row bulk-row">
      <span className="st-text">{item.title}<small>{item.state === "done" ? tr("Enlazada", "Linked") : item.state === "failed" ? tr("No se pudo enlazar", "Could not link") : item.proposal.best ? tr("Mismo título", "Same title") : item.proposal.hits.length ? tr("Elige cuál es", "Choose the right one") : tr("Sin resultados", "No results")}</small></span>
      {item.proposal.hits.length > 0 && item.state !== "done" && <select value={item.choice} disabled={sending} aria-label={item.title} onChange={(event) => choose(item.id, event.target.value)}>
        <option value="">{tr("No enlazar", "Do not link")}</option>
        {item.proposal.hits.map((hit) => <option key={String(hit.remoteId)} value={String(hit.remoteId)}>{describe(hit)}</option>)}
      </select>}
    </label>)}</Card>}
    {chosen.length > 0 && !progress && <button type="button" className="bulk-main" disabled={sending} onClick={() => void confirm()}>{sending ? tr("Enlazando…", "Linking…") : tr(`Enlazar ${chosen.length} ${chosen.length === 1 ? "obra" : "obras"}`, `Link ${chosen.length} ${chosen.length === 1 ? "title" : "titles"}`)}</button>}
  </>;
}
