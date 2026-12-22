import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { SuwayomiClient } from '@/services/suwayomi/client';
import { loadSuwayomiServers } from '@/services/suwayomi/servers';

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(x => typeof x === 'object' && x !== null) as Row[] : [];
const text = (value: unknown) => typeof value === 'string' ? value : '';
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0;

export default function SuwayomiServerDownloads() {
  const { locale } = useI18n();
  const es = locale === 'es';
  const server = loadSuwayomiServers()[0];
  const client = useMemo(() => server ? new SuwayomiClient(server) : null, [server?.id, server?.url]);
  const [queue, setQueue] = useState<Row[]>([]);
  const [state, setState] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    try {
      const result = await client.serverDownloads();
      setQueue(rows(result.downloadStatus?.queue));
      setState(text(result.downloadStatus?.state));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : (es ? 'No se pudo consultar la cola de Suwayomi.' : 'Could not load the Suwayomi queue.'));
    } finally { setLoading(false); }
  }, [client, es]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!client || state !== 'RUNNING') return;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 5000);
    return () => window.clearInterval(timer);
  }, [client, state, refresh]);

  async function remove(id: number) {
    if (!client || !Number.isSafeInteger(id) || id <= 0) return;
    setBusy(id); setError('');
    try { await client.action('downloads.dequeue', { ids: [id] }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : (es ? 'No se pudo retirar de la cola.' : 'Could not remove from the queue.')); }
    finally { setBusy(null); }
  }

  if (!server) return null;
  return <section className="mt-8 border-y border-white/10 py-5" aria-labelledby="server-downloads-title">
    <header className="mb-4 flex items-center gap-3">
      <span className="grid size-10 place-items-center bg-white/[.05] text-red-300"><Download size={18}/></span>
      <div className="min-w-0 flex-1"><h2 id="server-downloads-title" className="text-lg font-semibold">{es ? 'Cola del servidor' : 'Server queue'}</h2><p className="mt-1 text-xs text-zinc-500">{es ? 'Descargas guardadas en Suwayomi; no necesariamente disponibles sin conexión en este teléfono.' : 'Stored on Suwayomi; not necessarily available offline on this phone.'}</p></div>
      <button type="button" onClick={() => void refresh()} disabled={loading} aria-label={es ? 'Actualizar cola' : 'Refresh queue'} className="grid min-h-11 min-w-11 place-items-center text-zinc-400 hover:text-white disabled:opacity-50"><RefreshCw size={17} className={loading ? 'animate-spin' : ''}/></button>
    </header>
    {error && <p role="alert" className="mb-3 flex items-center gap-2 text-sm text-amber-200"><AlertTriangle size={16}/>{error}</p>}
    {queue.length === 0 ? <p className="py-3 text-sm text-zinc-500">{loading ? (es ? 'Consultando Suwayomi...' : 'Checking Suwayomi...') : (es ? 'No hay capítulos en la cola del servidor.' : 'No chapters in the server queue.')}</p> : <div className="grid gap-2">{queue.map(entry => {
      const chapter = entry.chapter && typeof entry.chapter === 'object' ? entry.chapter as Row : {};
      const manga = entry.manga && typeof entry.manga === 'object' ? entry.manga as Row : {};
      const id = number(chapter.id);
      const progress = Math.max(0, Math.min(100, number(entry.progress)));
      const status = text(entry.state);
      const failed = Boolean(text(entry.errorMessage));
      return <article key={id} className="or-surface flex min-w-0 items-center gap-3 p-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{text(manga.title) || text(chapter.name) || (es ? 'Capítulo' : 'Chapter')}</p><p className="mt-1 truncate text-xs text-zinc-500">{text(chapter.name)} · {status}{failed ? ' · ' + text(entry.errorMessage) : ''}</p><div className="mt-2 h-1 overflow-hidden bg-white/10"><span className="block h-full bg-red-500 transition-[width]" style={{ width: progress + '%' }}/></div></div><span className="w-12 shrink-0 text-right text-xs tabular-nums text-zinc-400">{progress.toFixed(0)}%</span><button type="button" onClick={() => void remove(id)} disabled={!id || busy === id} aria-label={es ? 'Retirar capítulo de la cola del servidor' : 'Remove chapter from server queue'} className="grid min-h-11 min-w-11 shrink-0 place-items-center text-zinc-400 hover:text-red-300 disabled:opacity-40"><X size={17}/></button></article>;
    })}</div>}
    {state && <p className="mt-3 text-sm text-zinc-300">{state==='STOPPED'?(es?(queue.length?'Cola detenida':'Cola inactiva'):'Queue stopped'):state==='RUNNING'?(es?'Cola activa':'Queue running'):(es?'Cola: ':'Queue: ')+state}</p>}
  </section>;
}
