import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Card, Row, Switch } from '@/components/settings/controls';
import { useI18n } from '@/i18n';
import { SuwayomiClient } from '@/services/suwayomi/client';
import { loadSuwayomiServers } from '@/services/suwayomi/servers';
type Settings=Record<string,unknown>;
export default function SuwayomiPersonalSettings(){
 const {locale}=useI18n();const es=locale==='es';const server=loadSuwayomiServers()[0];const client=useMemo(()=>server?new SuwayomiClient(server):null,[server?.id,server?.url]);const [settings,setSettings]=useState<Settings>({});const [loading,setLoading]=useState(false);const [busy,setBusy]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [limit,setLimit]=useState(0);
 const load=useCallback(async()=>{if(!client)return;setLoading(true);setError('');try{const data=await client.safeUserSettings();setSettings(data);setLimit(Number(data.autoDownloadNewChaptersLimit||0))}catch(e){setError(e instanceof Error?e.message:(es?'No se pudieron cargar las preferencias de Suwayomi':'Could not load Suwayomi preferences'))}finally{setLoading(false)}},[client,es]);
 useEffect(()=>{void load()},[load]);
 async function save(patch:Settings){if(!client)return;const previous=settings;const next={...settings,...patch};setSettings(next);setBusy(Object.keys(patch)[0]||'save');setError('');setNotice('');try{await client.action('settings.user',{userSettings:patch});setNotice(es?'Preferencia guardada en Suwayomi':'Preference saved to Suwayomi')}catch(e){setSettings(previous);setError(e instanceof Error?e.message:(es?'No se pudo guardar la preferencia':'Could not save preference'))}finally{setBusy('')}}
 const bool=(key:string)=>Boolean(settings[key]);
 if(!server)return <p className="text-sm text-zinc-400">{es?'Conecta un servidor Suwayomi para editar sus preferencias personales.':'Connect a Suwayomi server to edit its personal preferences.'}</p>;
 return <div>
 {loading&&<p role="status" className="st-note">{es?'Cargando…':'Loading…'}</p>}
 {error&&<p role="alert" className="st-note flex items-start gap-2 !text-amber-200"><AlertTriangle size={17} className="mt-0.5 shrink-0"/>{error}</p>}
 {!loading&&<Card>
  {([
   ['updateMangas',es?'Actualizar mangas de la biblioteca':'Update library manga'],
   ['autoDownloadNewChapters',es?'Descargar capítulos nuevos automáticamente':'Automatically download new chapters'],
   ['autoDownloadIgnoreReUploads',es?'Ignorar re-subidas':'Ignore re-uploads'],
   ['excludeCompleted',es?'Excluir series completadas de las actualizaciones':'Exclude completed series from updates'],
   ['excludeEntryWithUnreadChapters',es?'Excluir series con capítulos sin leer':'Exclude series with unread chapters'],
   ['excludeNotStarted',es?'Excluir series aún no iniciadas':'Exclude not-started series'],
   ['excludeUnreadChapters',es?'Excluir capítulos sin leer de la actualización':'Exclude unread chapters from updates']
  ] as [string,string][]).map(([key,label])=><Switch key={key} title={label} checked={bool(key)} onChange={value=>{if(!busy)void save({[key]:value})}}/>)}
  <label className="st-row"><span className="st-text">{es?'Límite de capítulos nuevos por manga (0 = sin límite)':'New chapters per manga limit (0 = unlimited)'}</span><input type="number" min="0" max="500" step="1" value={limit} disabled={!!busy||!bool('autoDownloadNewChapters')} onChange={e=>setLimit(Number(e.target.value))} onBlur={()=>{const n=Math.max(0,Math.min(500,Math.trunc(Number(limit)||0)));setLimit(n);if(n!==Number(settings.autoDownloadNewChaptersLimit||0))void save({autoDownloadNewChaptersLimit:n})}} className="st-input w-24 disabled:opacity-40"/></label>
  <Row title={es?'Actualizar preferencias':'Refresh preferences'} onClick={()=>void load()}/>
 </Card>}
 {notice&&<p role="status" className="st-note !text-emerald-300">{notice}</p>}
 </div>
}
