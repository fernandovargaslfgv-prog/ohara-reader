import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { tr } from "@/i18n";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { dismissNotice, retiredNotice } from "@/services/suwayomi/retired";
import { watchSources } from "@/services/suwayomi/sourceWatch";

const QUIET = 9000;
const join = (names: string[]) => names.length < 3 ? names.join(tr(" y ", " and ")) : names.slice(0, 2).join(", ") + tr(` y ${names.length - 2} más`, ` and ${names.length - 2} more`);
/** Tells when a source was turned off, came back or has been useless for a month. */
export default function SourceNotice({ client, server }: { client: SuwayomiClient; server: string }) {
  const [notice, setNotice] = useState(() => retiredNotice(server));
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void watchSources(client, server, controller.signal, () => setNotice(retiredNotice(server))).catch(() => undefined), QUIET);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [client, server]);
  if (!notice) return null;
  const { kind, names } = notice, one = names.length === 1, who = join(names);
  const [title, detail] = {
    off: [one ? tr(`${who} se ha desactivado`, `${who} was turned off`) : tr(`${who} se han desactivado`, `${who} were turned off`), tr("Lleva varios días fallando. Ver por qué", "Failing for several days. See why")],
    back: [one ? tr(`${who} vuelve a funcionar`, `${who} works again`) : tr(`${who} vuelven a funcionar`, `${who} work again`), tr("Ya se usa otra vez. Ver fuentes", "In use again. See sources")],
    old: [one ? tr(`${who} lleva un mes sin funcionar`, `${who} has not worked for a month`) : tr(`${who} llevan un mes sin funcionar`, `${who} have not worked for a month`), tr("¿La desinstalas? Ver opciones", "Uninstall it? See options")],
  }[kind];
  const done = () => { dismissNotice(server, kind); setNotice(retiredNotice(server)); };
  return <aside className="gap-notice">
    <a href="/?view=explore&tab=sources" onClick={() => dismissNotice(server, kind)}><strong>{title}</strong><span>{detail}</span></a>
    <button type="button" aria-label={tr("Entendido", "Got it")} onClick={done}><X size={18} /></button>
  </aside>;
}
