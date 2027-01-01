import { genreText } from '@/services/workText';
import { Layers, Search, SlidersHorizontal } from "lucide-react";
import { tr } from "@/i18n";
import SuwayomiImage from "@/components/SuwayomiImage";
import type { BrowseKind, SuwayomiClient } from "@/services/suwayomi/client";

export type QuickSource = { id: string; name: string; icon: string | null; broken: boolean };
type Props = {
  client: SuwayomiClient;
  sources: QuickSource[]; sourceId: string; onSource: (id: string) => void; onAllSources: () => void;
  query: string; onQuery: (value: string) => void; onSearch: () => void;
  kind: BrowseKind; latest: boolean; busy: boolean; onKind: (kind: BrowseKind) => void;
  genres: string[]; genre: string; onGenre: (genre: string) => void;
  filtersOpen: boolean; onFilters?: () => void;
};

/** One search box, one row of sources and one row of lists, so covers start as high as possible. */
export default function CatalogBar(p: Props) {
  const current = p.sources.find((s) => s.id === p.sourceId);
  const text = p.query.trim();
  const everywhere = "/?view=search" + (text ? "&q=" + encodeURIComponent(text) : "");
  return <div className="catalog-bar">
    <form role="search" onSubmit={(event) => { event.preventDefault(); if (p.sourceId) p.onSearch(); else location.assign(everywhere); }}>
      <label><Search size={18} aria-hidden="true" />
        <input type="search" enterKeyHint="search" autoFocus={location.search.includes("focus=search")} value={p.query} maxLength={200}
          onChange={(event) => p.onQuery(event.target.value)} placeholder={tr("Buscar manga", "Search manga")} aria-label={tr("Buscar manga", "Search manga")} />
      </label>
      {text && <div className="catalog-scope">
        {p.sourceId && <button type="submit">{tr("En ", "In ")}{current?.name || tr("esta fuente", "this source")}</button>}
        <a href={everywhere}>{tr("En todas las fuentes", "In all sources")}</a>
      </div>}
    </form>
    <div className="source-quick" role="group" aria-label={tr("Cambiar de fuente", "Switch source")}>
      <button type="button" className="source-all" onClick={p.onAllSources}><Layers size={18} /><span>{tr("Todas", "All")}</span></button>
      {p.sources.map((source) => <button type="button" key={source.id} aria-pressed={source.id === p.sourceId} data-broken={source.broken || undefined}
        title={source.broken ? tr("No respondió la última vez", "Did not answer last time") : undefined} onClick={() => p.onSource(source.id)}>
        <SuwayomiImage client={p.client} path={source.icon} alt="" className="size-7 shrink-0" /><span>{source.name}</span>
        {source.broken && <i role="img" aria-label={tr("no respondió", "did not answer")} />}
      </button>)}
    </div>
    {p.sourceId && <div className="catalog-lists">
      <div>
        <button type="button" aria-pressed={p.kind === "POPULAR"} onClick={() => p.onKind("POPULAR")}>{tr("Populares", "Popular")}</button>
        {p.latest && <button type="button" aria-pressed={p.kind === "LATEST"} disabled={p.busy} onClick={() => p.onKind("LATEST")}>{tr("Novedades", "Latest")}</button>}
        {p.genres.length > 0 && <hr />}
        {p.genres.map((name) => <button type="button" key={name} className="is-genre" aria-pressed={name === p.genre} onClick={() => p.onGenre(name === p.genre ? "" : name)}>{genreText(name)}</button>)}
      </div>
      {p.onFilters && <button type="button" aria-label={tr("Filtros", "Filters")} aria-expanded={p.filtersOpen} onClick={p.onFilters}><SlidersHorizontal size={18} /></button>}
    </div>}
  </div>;
}
