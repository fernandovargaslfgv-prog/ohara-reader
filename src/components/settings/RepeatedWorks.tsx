import { useEffect, useMemo, useState } from "react";
import { tr } from "@/i18n";
import { Card } from "@/components/settings/controls";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { afterMerge, mergeWorks, repeatedWorks, type Repeated } from "@/services/suwayomi/duplicates";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";

/** Titles that are in the library from several sources, turned into one on request. */
export default function RepeatedWorks() {
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => server ? new SuwayomiClient(server) : null, [server?.id, server?.url]);
  const [groups, setGroups] = useState<Repeated[] | null>(null);
  const [kept, setKept] = useState<Record<string, number>>({});
  const [merged, setMerged] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!client || !server) return;
    const controller = new AbortController();
    void repeatedWorks(client, server.url, controller.signal).then((found) => { if (!controller.signal.aborted) setGroups(found); })
      .catch((error) => { if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : String(error)); });
    return () => controller.abort();
  }, [client]);
  if (!client || !server) return <p className="st-note">{tr("Conecta primero un servidor.", "Connect a server first.")}</p>;
  async function merge(group: Repeated) {
    const keep = group.copies[kept[group.key] || 0];
    setBusy(group.key); setMessage("");
    try {
      await mergeWorks(client!, server.url, keep, group.copies.filter((c) => c !== keep));
      setMerged((all) => ({ ...all, [group.key]: keep.source }));
    } catch { setMessage(tr(`No se pudo terminar con ${group.title}. Puedes volver a intentarlo.`, `Could not finish ${group.title}. You can try again.`)); }
    setBusy("");
  }
  return <>
    <p className="st-note">{tr("Obras que tienes de varias fuentes. Elige con cuál te quedas: conserva lo leído en todas y las demás salen de la biblioteca.", "Titles you have from several sources. Choose which one stays: it keeps what you read in all of them and the others leave the library.")}</p>
    {message && <p role="alert" className="st-note">{message}</p>}
    {!groups && !message && <p role="status" className="st-note">{tr("Revisando tu biblioteca…", "Checking your library…")}</p>}
    {groups?.length === 0 && <p role="status" className="st-note">{tr("No tienes ninguna obra repetida.", "You have no repeated titles.")}</p>}
    {groups?.map((group) => {
      if (merged[group.key]) return <p role="status" className="st-note" key={group.key}>{group.title}: {tr("unida en ", "merged into ") + merged[group.key]}</p>;
      const at = kept[group.key] || 0, keep = group.copies[at], { filler, lost } = afterMerge(keep, group.copies.filter((c) => c !== keep));
      return <section key={group.key}>
        <h2 className="st-label">{group.title}</h2>
        <Card>{group.copies.map((copy, index) => <label key={String(copy.work.id)} className="st-row">
          <span className="st-text">{copy.source}<small>{copy.down && tr("No responde · ", "Not answering · ")}{tr(`Capítulos: ${copy.chapters.length} · leídos: ${copy.read}`, `Chapters: ${copy.chapters.length} · read: ${copy.read}`)}</small></span>
          <input type="radio" name={group.key} className="size-5 accent-red-500" checked={at === index} disabled={Boolean(busy)} onChange={() => setKept((all) => ({ ...all, [group.key]: index }))} />
        </label>)}</Card>
        {(filler || lost > 0) && <p className="st-note">{[filler && tr(`Los capítulos que le falten se leerán desde ${filler.source}.`, `Chapters it lacks will be read from ${filler.source}.`), lost > 0 && tr(`${lost} capítulos quedarán fuera.`, `${lost} chapters will be left out.`)].filter(Boolean).join(" ")}</p>}
        <button type="button" className="bulk-main" disabled={Boolean(busy)} onClick={() => void merge(group)}>{busy === group.key ? tr("Uniendo…", "Merging…") : tr(`Quedarme con ${keep.source}`, `Keep ${keep.source}`)}</button>
      </section>;
    })}
  </>;
}
