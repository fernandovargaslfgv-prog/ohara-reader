import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { tr } from "@/i18n";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { dismissGaps, freshGaps, watchGaps } from "@/services/suwayomi/gapWatch";

const QUIET = 6000;
/** Tells when library titles lost chapters that another source still has. */
export default function GapNotice({ client, server }: { client: SuwayomiClient; server: string }) {
  const [gaps, setGaps] = useState(() => freshGaps(server));
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void watchGaps(client, server, controller.signal, () => { if (!controller.signal.aborted) setGaps(freshGaps(server)); }).catch(() => undefined), QUIET);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [client, server]);
  if (!gaps.length) return null;
  const rest = gaps.length - 1;
  return <aside className="gap-notice">
    <a href="/settings/gaps"><strong>{rest ? tr(`A ${gaps[0].title} y ${rest} más les faltan capítulos`, `${gaps[0].title} and ${rest} more are missing chapters`) : tr(`A ${gaps[0].title} le faltan capítulos`, `${gaps[0].title} is missing chapters`)}</strong>
      <span>{tr("Otra fuente los tiene. Ver y completar", "Another source has them. See and complete")}</span></a>
    <button type="button" aria-label={tr("Ahora no", "Not now")} onClick={() => { dismissGaps(server); setGaps([]); }}><X size={18} /></button>
  </aside>;
}
