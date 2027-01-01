import { tr } from '@/i18n';
import { useEffect, useState, useMemo, useRef } from 'react';
import { I18nProvider } from '@/i18n';
import {DiscoverySession} from './components/Today'
import GlobalSearch from './components/GlobalSearch'
import {SuwayomiClient} from './services/suwayomi/client'
import OfflineLibrary from '@/components/offline/OfflineLibrary';
import SettingsHub from '@/components/SettingsHub';
import SuwayomiExplore from '@/components/SuwayomiExplore';
import { alertsAvailable, alertsEnabled, setAlerts } from '@/services/alerts';
import { resumeInterrupted } from '@/services/offline/queue';
import { MobileNavigation } from '@/components/PrimaryNavigation';
import { loadSuwayomiServers } from '@/services/suwayomi/servers';
import { ensureOfflineOwner } from '@/services/offline/storage';
import { syncPendingSuwayomiProgress } from '@/services/offline/suwayomiProgressSync';
import { ButtonLink } from '@/components/ui/Button';
import { collectReturn, widgetRoute } from '@/services/tracking';
import { takeAppLink } from '@/services/appBridge';
// Back from AniList or MyAnimeList: take the answer out of the address bar before anything else runs.
const firstLink=takeAppLink(),firstRoute=widgetRoute(firstLink)
if(firstRoute)history.replaceState(null,'',firstRoute)
else if(collectReturn(firstLink))history.replaceState(null,'','/settings/tracking')
type Section = 'home' | 'featured' | 'explore' | 'creators' | 'library' | 'updates' | 'downloads' | 'settings';
function AppRoutes() {
 const [route,setRoute]=useState(location.pathname+location.search)
 useEffect(()=>{
  const change=()=>{if(location.hash==='#ohara-reader'||location.hash==='#ohara-work')return;setRoute(location.pathname+location.search);window.scrollTo(0,0)}
  function tap(e:MouseEvent){
    const link=e.target instanceof Element?e.target.closest('a'):null
    if(!link||link.origin!==location.origin||link.target||e.defaultPrevented||e.button||e.metaKey||e.shiftKey||e.ctrlKey||e.altKey||!['/','/offline','/settings'].includes(link.pathname))return
    e.preventDefault()
    if(location.hash==='#ohara-work'){
     // An open work is a step of its own: the same page closes it, another one takes its place.
     if(link.pathname+link.search===location.pathname+location.search){history.back();return}
     history.replaceState(null,'',link.href)
    }else if(link.href!==location.href)history.pushState(null,'',link.href)
    change()
  }
  window.addEventListener('popstate',change)
  document.addEventListener('click',tap)
  return()=>{window.removeEventListener('popstate',change);document.removeEventListener('click',tap)}
 },[])
 useEffect(()=>{
  const link=()=>{
   const url=takeAppLink(),route=widgetRoute(url)
   if(route){
    // The stamp makes a second tap on the same chapter a new visit.
    history.pushState(null,'',route+(route.includes('?')?'&':'?')+'t='+Date.now())
    window.dispatchEvent(new Event('popstate'))
    return
   }
   if(!collectReturn(url))return
   history.pushState(null,'','/settings/tracking')
   window.dispatchEvent(new Event('popstate'))
   window.dispatchEvent(new Event('ohara:tracker-return'))
  }
  window.addEventListener('ohara:link',link)
  return()=>window.removeEventListener('ohara:link',link)
 },[])
 const path=location.pathname, view=new URLSearchParams(location.search).get('view')||'home', server=loadSuwayomiServers()[0]||null;
 const client=useMemo(()=>server?new SuwayomiClient(server):null,[server?.id,server?.url])
 const started=useRef('')
 // Renew the background session each time the app opens.
 useEffect(()=>{if(server&&alertsAvailable()&&alertsEnabled())void setAlerts(server.url,true).catch(()=>undefined)},[server?.url])
 useEffect(()=>{if(client&&server)void resumeInterrupted(client,server.url,ensureOfflineOwner()).catch(()=>undefined)},[client])
 if(view==='updates'&&server)started.current=server.id
 const session=client&&server&&started.current===server.id?<DiscoverySession client={client} url={server.url}/>:null
 useEffect(()=>{if(!server)return;let active=true,running=false;const sync=async()=>{if(!active||running||!navigator.onLine||document.visibilityState==='hidden')return;running=true;try{if(active)await syncPendingSuwayomiProgress(ensureOfflineOwner())}catch{}finally{running=false}};const visible=()=>{if(document.visibilityState==='visible')void sync()};void sync();window.addEventListener('online',sync);window.addEventListener('focus',sync);document.addEventListener('visibilitychange',visible);const timer=window.setInterval(()=>void sync(),45000);return()=>{active=false;window.removeEventListener('online',sync);window.removeEventListener('focus',sync);document.removeEventListener('visibilitychange',visible);window.clearInterval(timer)}},[server?.id]);
 if(path==='/offline'||view==='downloads')return <>{session}<OfflineLibrary/></>;if(path.startsWith('/settings'))return <>{session}<SettingsHub/></>;if(!server)return <ServerOnboarding/>;
 if(view==='search'&&client)return <>{session}<GlobalSearch key={route} client={client} url={server.url}/></>;
 const section:Section=['favorites','history','explore','featured'].includes(view)?'explore':view==='updates'?'updates':view==='downloads'?'downloads':view==='settings'?'settings':'home';
 const mode:'home'|'explore'|'updates'|'library'|'favorites'|'history'|'featured'|'creators'=view==='favorites'?'favorites':view==='history'?'history':view==='library'?'library':view==='featured'?'featured':view==='creators'?'creators':view==='explore'?'explore':view==='updates'?'updates':'home';
 return <>{session}<SuwayomiExplore key={route} server={server} mode={mode} navSection={section}/></>;
}
function ServerOnboarding(){return <main className="min-h-screen bg-black px-6 pb-24 pt-[max(3rem,env(safe-area-inset-top))] text-white"><div className="mx-auto max-w-xl"><p className="text-xs font-bold uppercase tracking-[.2em] text-red-400">OHARA READER</p><h1 className="mt-3 text-3xl font-bold">{tr('Conecta tu biblioteca','Connect your library')}</h1><p className="mt-3 text-base leading-7 text-zinc-400">{tr('Añade un servidor Suwayomi para explorar fuentes, buscar manga y leer capítulos.','Add a Suwayomi server to browse sources, search manga and read chapters.')}</p><ButtonLink className="mt-6" href="/settings/servers" variant="primary" size="lg">{tr('Configurar Suwayomi','Set up Suwayomi')}</ButtonLink></div><MobileNavigation section="home"/></main>}
export default function App(){return <I18nProvider><AppRoutes/></I18nProvider>}
