import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useI18n } from "@/i18n";
import { MobileNavigation } from "@/components/PrimaryNavigation";
import SuwayomiImage from "@/components/SuwayomiImage";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import RestingSources from "@/components/explore/RestingSources";
import { reportSource, worthAsking } from "@/services/suwayomi/sourceHealth";
import { migrateManga } from "@/services/suwayomi/migrate";

type Row = Record<string, unknown>;
type Group = { id: string; name: string; items: Row[] };
const WORKERS = 4;

function thumbnail(manga: Row, url: string) {
  if (!manga.thumbnailUrl) return null;
  try { const u = new URL(String(manga.thumbnailUrl), url); return u.pathname + u.search; } catch { return null; }
}

/** Search every installed source at once; with `from`, pick a replacement source for a work. */
export default function GlobalSearch({ client, url }: { client: SuwayomiClient; url: string }) {
  const { locale } = useI18n();
  const es = locale === "es";
  const params = new URLSearchParams(location.search);
  const from = Number(params.get("from")) || 0;
  const [query, setQuery] = useState(params.get("q") || "");
  const [groups, setGroups] = useState<Group[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [removeOld, setRemoveOld] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const run = useRef(0);

  async function search(value: string) {
    const text = value.trim().slice(0, 200);
    const current = ++run.current;
    setGroups([]); setMessage(""); setProgress({ done: 0, total: 0, failed: 0 });
    if (!text) return;
    try {
      const installed = (await client.sources()).sources.nodes.filter(s => /^\d+$/.test(String(s.id)) && String(s.id) !== "0").map(s => ({ ...s, id: String(s.id) }) as Row & { id: string });
      // The reader's own language first, sources that failed recently last and those that keep failing left out.
      const sources = worthAsking([...installed].sort((a, b) => Number(String(b.lang).startsWith(locale)) - Number(String(a.lang).startsWith(locale))), url);
      if (current !== run.current) return;
      setProgress({ done: 0, total: sources.length, failed: 0 });
      const worker = async () => {
        for (let source = sources.shift(); source && current === run.current; source = sources.shift()) {
          let failed = 0;
          try {
            const items = (await client.browse(String(source.id), "SEARCH", 1, text)).fetchSourceManga.mangas.slice(0, 8);
            reportSource(url, source.id);
            if (current !== run.current) return;
            const group = { id: String(source.id), name: String(source.displayName || source.name), items };
            if (items.length) setGroups(list => [...list, group]);
          } catch (error) { failed = 1; reportSource(url, source.id, error instanceof Error ? error.message : String(error), String(source.displayName || source.name)); }
          if (current === run.current) setProgress(p => ({ ...p, done: p.done + 1, failed: p.failed + failed }));
        }
      };
      await Promise.all(Array.from({ length: WORKERS }, worker));
    } catch {
      if (current === run.current) setMessage(es ? "No se pudo consultar el servidor." : "Could not reach the server.");
    }
  }
  useEffect(() => { void search(query); return () => { run.current++; }; }, [client]);

  async function replace(item: Row, sourceId: string) {
    const toId = Number(item.id);
    if (!window.confirm(es ? `¿Usar "${item.title}" en lugar de la fuente actual?${removeOld ? " La entrada anterior saldrá de la biblioteca." : ""}` : `Use "${item.title}" instead of the current source?${removeOld ? " The old entry will leave your library." : ""}`)) return;
    setBusy(String(toId)); setMessage("");
    try {
      await migrateManga(client, from, toId, removeOld);
      history.pushState(null, "", `/?view=explore&sourceId=${encodeURIComponent(sourceId)}&mangaId=${toId}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    } catch (error) {
      setBusy("");
      const reason = error instanceof Error ? error.message : "";
      setMessage(reason === "empty" ? (es ? "Esa fuente no tiene capítulos; no se cambió nada." : "That source has no chapters; nothing changed.") : reason === "same" ? (es ? "Es la misma entrada." : "That is the same entry.") : (es ? "No se pudo completar el cambio. La entrada anterior sigue en tu biblioteca." : "Could not finish switching. The old entry is still in your library."));
    }
  }

  return <main className="min-h-screen bg-black px-4 pb-28 pt-[max(1.5rem,env(safe-area-inset-top))] text-white">
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-bold">{from ? (es ? "Cambiar de fuente" : "Switch source") : (es ? "Buscar en todas las fuentes" : "Search all sources")}</h1>
      <form className="mt-4 flex gap-2" onSubmit={event => { event.preventDefault(); void search(query); }}>
        <input value={query} onChange={event => setQuery(event.target.value)} enterKeyHint="search" aria-label={es ? "Título" : "Title"} placeholder={es ? "Título del manga" : "Manga title"} className="min-h-12 min-w-0 flex-1 border border-white/15 bg-white/5 px-3 text-base" />
        <button type="submit" aria-label={es ? "Buscar" : "Search"} className="grid min-h-12 min-w-12 place-items-center bg-red-700"><Search size={18} /></button>
      </form>
      {from > 0 && <label className="mt-3 flex min-h-12 items-center gap-3 text-sm text-zinc-300"><input type="checkbox" className="size-5 accent-red-500" checked={removeOld} onChange={event => setRemoveOld(event.target.checked)} />{es ? "Quitar la entrada anterior de la biblioteca" : "Remove the old entry from the library"}</label>}
      {progress.total > 0 && <p role="status" className="mt-3 text-xs text-zinc-400">{es ? "Fuentes consultadas" : "Sources searched"}: {progress.done}/{progress.total}{progress.failed ? ` · ${progress.failed} ${es ? "sin respuesta" : "did not answer"}` : ""}</p>}
      {progress.done === progress.total && <RestingSources server={url} onWake={() => void search(query)} />}
      {message && <p role="alert" className="mt-3 text-sm text-amber-200">{message}</p>}
      {groups.map(group => <section key={group.id} className="mt-6">
        <h2 className="text-sm font-semibold text-zinc-300">{group.name}</h2>
        <div className="mt-2 flex gap-3 overflow-x-auto pb-2">
          {group.items.map(item => <article key={String(item.id)} className="w-28 shrink-0">
            <a href={`/?view=explore&sourceId=${encodeURIComponent(group.id)}&mangaId=${item.id}`} className="block">
              <SuwayomiImage client={client} path={thumbnail(item, url)} alt={String(item.title)} className="aspect-[2/3] w-full" />
              <p className="mt-1 line-clamp-2 text-xs">{String(item.title)}</p>
            </a>
            {from > 0 && Number(item.id) !== from && <button type="button" disabled={Boolean(busy)} onClick={() => void replace(item, group.id)} className="mt-1 min-h-11 w-full bg-white/10 text-xs font-bold disabled:opacity-40">{busy === String(item.id) ? (es ? "Cambiando…" : "Switching…") : (es ? "Usar esta" : "Use this")}</button>}
          </article>)}
        </div>
      </section>)}
      {progress.total > 0 && progress.done === progress.total && !groups.length && <p className="mt-6 text-sm text-zinc-400">{es ? "Ninguna fuente encontró ese título." : "No source found that title."}</p>}
    </div>
    <MobileNavigation section="explore" />
  </main>;
}
