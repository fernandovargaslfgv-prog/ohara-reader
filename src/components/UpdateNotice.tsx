import { useEffect, useState } from "react";
import { tr } from "@/i18n";
import { canOpenLinks, openExternal } from "@/services/appBridge";
import { checkUpdate, skipUpdate, updatesEnabled, type Update } from "@/services/updates";

/** Only the installed app needs it: the website is always the latest version. */
export default function UpdateNotice() {
  const [update, setUpdate] = useState<Update | null>(null);
  useEffect(() => {
    if (canOpenLinks() && updatesEnabled()) void checkUpdate().then(setUpdate).catch(() => undefined);
  }, []);
  if (!update) return null;
  return <aside className="app-notice" role="status">
    <span>{tr(`Ohara Reader ${update.version} ya está disponible`, `Ohara Reader ${update.version} is available`)}</span>
    <button type="button" onClick={() => openExternal(update.url)}>{tr("Descargar", "Download")}</button>
    <button type="button" onClick={() => { skipUpdate(update.version); setUpdate(null); }}>{tr("Ahora no", "Not now")}</button>
  </aside>;
}
