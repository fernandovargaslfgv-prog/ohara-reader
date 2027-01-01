import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/i18n";
import { Card } from "@/components/settings/controls";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { rangeText, saveLoan } from "@/services/suwayomi/borrowed";
import RestingSources from "@/components/explore/RestingSources";
import { foundGaps, settleGap } from "@/services/suwayomi/gapWatch";
import { libraryGaps, type Gap } from "@/services/suwayomi/libraryGaps";
import { findFilling, type Filling } from "@/services/suwayomi/rescue";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import { shareLoan } from "@/services/suwayomi/sharedLoans";

type Item = Gap & { found?: Filling | null; picked: boolean; done?: boolean };
/** The whole library's missing chapters in one place. Lists are completed only when confirmed. */
export default function LibraryGaps() {
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => server ? new SuwayomiClient(server) : null, [server?.id, server?.url]);
  const [items, setItems] = useState<Item[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState("");
  const run = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!client || !server) return;
    const controller = run.current = new AbortController();
    void libraryGaps(client, server.url, controller.signal).then((gaps) => { if (!controller.signal.aborted) { const known = foundGaps(server.url); setItems(gaps.map((g) => { const hit = known[String(g.work.id)]; return hit?.missing === g.missing.length ? { ...g, found: hit.found, picked: true } : { ...g, picked: false }; })); }; })
      .catch((error) => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : String(error)); });
    return () => { controller.abort(); run.current?.abort(); };
  }, [client]);
  if (!client || !server) return <p className="st-note">{tr("Conecta primero un servidor.", "Connect a server first.")}</p>;
  const patch = (id: unknown, change: Partial<Item>) => setItems((list) => list && list.map((x) => x.work.id === id ? { ...x, ...change } : x));
  const waiting = (items || []).filter((i) => i.found === undefined), picked = (items || []).filter((i) => i.picked && i.found && !i.done);
  async function search() {
    const controller = run.current = new AbortController(), { signal } = controller;
    setMessage("");
    for (const [index, item] of waiting.entries()) {
      if (signal.aborted) break;
      setProgress({ done: index, total: waiting.length });
      const found = await findFilling(client!, server.url, { title: String(item.work.title), sourceId: String(item.work.sourceId) }, item.missing, signal).catch(() => null);
      if (!signal.aborted) patch(item.work.id, { found, picked: Boolean(found) });
    }
    if (run.current === controller) setProgress(null);
  }
  const stop = () => { run.current?.abort(); setProgress(null); };
  function complete() {
    for (const { work, found } of picked) {
      saveLoan(server.url, work, { mangaId: found!.mangaId, sourceId: found!.sourceId, source: found!.source, fill: true });
      void shareLoan(client!, server.url, work.id);
      settleGap(server.url, work.id);
      patch(work.id, { done: true });
    }
    setMessage(picked.length === 1 ? tr("1 obra completada.", "1 title completed.") : tr(`${picked.length} obras completadas.`, `${picked.length} titles completed.`));
  }
  const note = (item: Item) => item.done ? tr("Completada con ", "Completed from ") + item.found!.source
    : tr(`Faltan ${item.missing.length}: `, `${item.missing.length} missing: `) + rangeText(item.ranges)
      + (item.found ? ` · ${item.found.source}: ${item.found.has}` : item.found === null ? tr(" · ninguna fuente los tiene", " · no source has them") : "");
  return <>
    <p className="st-note">{tr("Obras de tu biblioteca cuya fuente se salta capítulos. Se buscan en tus otras fuentes y tú eliges cuáles completar.", "Library titles whose source skips chapters. They are looked up in your other sources and you choose which to complete.")}</p>
    {message && <p role="status" className="st-note">{message}</p>}
    {!items && !message && <p role="status" className="st-note">{tr("Revisando tu biblioteca…", "Checking your library…")}</p>}
    {items?.length === 0 && <p role="status" className="st-note">{tr("A tu biblioteca no le falta ningún capítulo.", "Your library is not missing any chapter.")}</p>}
    {progress ? <p role="status" className="st-note bulk-progress"><progress max={progress.total} value={progress.done} /><span>{progress.done}/{progress.total}</span><button type="button" className="track-action" onClick={stop}>{tr("Parar", "Stop")}</button></p>
      : waiting.length > 0 && <button type="button" className="bulk-main" onClick={() => void search()}>{waiting.length === 1 ? tr("Buscar en otras fuentes", "Look in other sources") : tr(`Buscar las ${waiting.length} en otras fuentes`, `Look up ${waiting.length} titles`)}</button>}
    {!progress && <RestingSources server={server.url} onWake={() => setItems((list) => list && list.map((x) => x.found === null ? { ...x, found: undefined } : x))} />}
    {!!items?.length && <Card>{items.map((item) => <label key={String(item.work.id)} className="st-row">
      <span className="st-text">{String(item.work.title)}<small>{note(item)}</small></span>
      {item.found && !item.done && <input type="checkbox" className="size-5 accent-red-500" checked={item.picked} onChange={(event) => patch(item.work.id, { picked: event.target.checked })} />}
    </label>)}</Card>}
    {picked.length > 0 && !progress && <button type="button" className="bulk-main" onClick={complete}>{picked.length === 1 ? tr("Completar 1 obra", "Complete 1 title") : tr(`Completar ${picked.length} obras`, `Complete ${picked.length} titles`)}</button>}
  </>;
}
