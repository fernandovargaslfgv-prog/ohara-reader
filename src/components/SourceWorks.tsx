import { useEffect, useState } from "react";
import { tr } from "@/i18n";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import type { Extension } from "@/services/suwayomi/extensions";
import { allLibrary } from "@/services/suwayomi/libraryChapters";

/** Library titles that depend on an extension, to move them before it goes. */
export default function SourceWorks({ client, extension }: { client: SuwayomiClient; extension: Extension }) {
  const [works, setWorks] = useState<Record<string, unknown>[] | null>();
  useEffect(() => {
    const controller = new AbortController(), ids = new Set(extension.source?.nodes.map((s) => String(s.id)));
    void allLibrary(client, controller.signal).then((all) => { if (!controller.signal.aborted) setWorks(all.filter((w) => ids.has(String(w.sourceId)))); }, () => { if (!controller.signal.aborted) setWorks(null); });
    return () => controller.abort();
  }, [client, extension]);
  if (works === undefined) return <p role="status">{tr("Mirando si tienes obras de esta fuente…", "Checking if you have titles from this source…")}</p>;
  if (works === null) return <p>{tr("No se pudo comprobar si tienes obras de esta fuente.", "Could not check whether you have titles from this source.")}</p>;
  if (!works.length) return <p>{tr("No tienes obras de esta fuente en la biblioteca.", "You have no titles from this source in your library.")}</p>;
  return <div className="source-works">
    <p>{works.length === 1 ? tr("Tienes 1 obra de esta fuente. Ábrela y pulsa «Cambiar de fuente» antes de desinstalar:", "You have 1 title from this source. Open it and tap “Change source” before uninstalling:") : tr(`Tienes ${works.length} obras de esta fuente. Ábrelas y pulsa «Cambiar de fuente» antes de desinstalar:`, `You have ${works.length} titles from this source. Open them and tap “Change source” before uninstalling:`)}</p>
    <ul>{works.map((w) => <li key={String(w.id)}><a href={"/?view=explore&sourceId=" + encodeURIComponent(String(w.sourceId)) + "&mangaId=" + w.id}>{String(w.title)}</a></li>)}</ul>
  </div>;
}
