import { useState } from "react";
import { tr } from "@/i18n";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import type { Extension } from "@/services/suwayomi/extensions";
import { offSources, stillOff, whyOff, works } from "@/services/suwayomi/retired";
import { reportSource } from "@/services/suwayomi/sourceHealth";
import { probe } from "@/services/suwayomi/sourceWatch";

type Props = { client: SuwayomiClient; server: string; installed: Extension[]; onUninstall?: (e: Extension) => void; onChanged?: () => void };
/** Sources the app stopped using, why, and what can be done about each. */
export default function RetiredSources({ client, server, installed, onUninstall, onChanged }: Props) {
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState<Record<string, string>>({});
  const [back, setBack] = useState("");
  const rows = Object.entries(offSources(server)).flatMap(([id, off]) => {
    const extension = installed.find((e) => e.source?.nodes.some((s) => String(s.id) === id));
    return extension ? [{ id, off, extension }] : [];
  });
  if (!rows.length) return back ? <p role="status">{back}</p> : null;
  async function test(id: string, name: string) {
    setBusy(id); setBack(""); setSaid((all) => ({ ...all, [id]: "" }));
    try {
      const problem = await probe(client, id);
      if (problem) { stillOff(server, id, problem); setSaid((all) => ({ ...all, [id]: tr("Sigue sin funcionar.", "Still not working.") })); }
      else { works(server, id, false); reportSource(server, id); setBack(tr(`${name} funciona y vuelve a estar activa.`, `${name} works and is in use again.`)); onChanged?.(); }
    } catch { setSaid((all) => ({ ...all, [id]: tr("No se pudo probar. Revisa la conexión.", "Could not test it. Check the connection.") })); }
    setBusy("");
  }
  return <section className="retired-sources">
    <h3>{tr("Desactivadas", "Turned off")} ({rows.length})</h3>
    <p>{tr("No se usan al explorar, buscar ni en Novedades. Se prueban solas una vez por semana.", "Not used when browsing, searching or in Updates. They are tested by themselves once a week.")}</p>
    {back && <p role="status">{back}</p>}
    {rows.map(({ id, off, extension }) => <div key={id}>
      <strong>{off.name}</strong>
      <small>{tr("Falla desde el ", "Failing since ") + new Date(off.since).toLocaleDateString(tr("es", "en"), { day: "numeric", month: "long" })}: {whyOff(off.reason)}.{said[id] && <b role="status"> {said[id]}</b>}</small>
      <span>
        <button type="button" disabled={Boolean(busy)} onClick={() => void test(id, off.name)}>{busy === id ? tr("Probando…", "Testing…") : tr("Probar ahora", "Test now")}</button>
        {onUninstall && <button type="button" disabled={Boolean(busy)} onClick={() => onUninstall(extension)}>{tr("Desinstalar", "Uninstall")}</button>}
      </span>
    </div>)}
  </section>;
}
