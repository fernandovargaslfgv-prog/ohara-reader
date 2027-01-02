import { useState } from "react";
import { tr } from "@/i18n";
import { offSources } from "@/services/suwayomi/retired";
import { resting, wakeSources } from "@/services/suwayomi/sourceHealth";

/** Says which sources are being skipped, so a missing result is never a mystery. */
export default function RestingSources({ server, onWake }: { server: string; onWake?: () => void }) {
  const [, redraw] = useState(0);
  const off = offSources(server), out = Object.entries(resting(server)).filter(([id]) => !off[id]);
  if (!out.length) return null;
  const names = out.map(([id, fault]) => fault.name || id), shown = names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "");
  return <details className="resting-sources">
    <summary>{out.length === 1 ? tr("1 fuente no responde y se salta por ahora", "1 source is not answering and is skipped for now") : tr(`${out.length} fuentes no responden y se saltan por ahora`, `${out.length} sources are not answering and are skipped for now`)}</summary>
    <p>{shown}. {tr("Se vuelven a probar solas en unas horas.", "They are tried again by themselves in a few hours.")}</p>
    <button type="button" className="track-action" onClick={() => { wakeSources(server); redraw((n) => n + 1); onWake?.(); }}>{tr("Probarlas ya", "Try them now")}</button>
  </details>;
}
