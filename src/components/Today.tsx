import { tr } from '@/i18n';
import {useEffect,useRef,useState} from 'react'
import {invoke,isTauri} from "@/services/native"
import {ChevronRight,RefreshCw} from 'lucide-react'
import type {SuwayomiClient} from '@/services/suwayomi/client'
import SuwayomiImage from './SuwayomiImage'
import {reportSource,resting,unreachable,wakeSources} from '@/services/suwayomi/sourceHealth'
type Row=Record<string,unknown>
type Props={client:SuwayomiClient;url:string;open:(item:Row)=>void}
type Hit={manga:Row;chapter:Row;time:number}
type Cursor={page:number;offset:number;next:number;errors:number}
type Index={hits:Hit[];sources:Record<string,Cursor>}
type Slice={items:Hit[];count:number;failed:number;more:boolean}
function path(m:Row,url:string){
 if(!m.thumbnailUrl)return null
 try{const u=new URL(String(m.thumbnailUrl),url);return u.pathname+u.search}catch{return null}
}
export function Carousel({client,url,open,items,label}:{items:Row[];label:string}&Props){
 const [active,setActive]=useState(0)
 if(!items.length)return null
 return <div className="covers"><div onScroll={e=>{const el=e.currentTarget;setActive(Math.round(el.scrollLeft/(el.clientWidth+10)))}}>
 {items.map(item=><button key={String(item.id)} onClick={()=>open(item)}>
 <SuwayomiImage client={client} path={path(item,url)} alt="" className="hero-art"/>
 <span><small>{String(item.day||label)}</small><strong>{String(item.title)}</strong>{item.note?<b>{String(item.note)}</b>:item.number!=null&&<b>Cap. {String(item.number)}</b>}</span><ChevronRight/>
 </button>)}</div>{items.length>1&&<aside>{items.map((item,i)=><i key={String(item.id)} className={i===active?'on':''}/>)}</aside>}</div>
}
async function scan(client:SuwayomiClient,url:string,id:string,c:Cursor,start:number,end:number):Promise<Slice>{
 if(isTauri())return invoke('discover_today',{serverUrl:url,sourceId:id,page:c.page,offset:c.offset,start,end})
 const data=(await client.browse(id,'LATEST',c.page)).fetchSourceManga
 const rows=data.mangas||[], items:Hit[]=[]
 let failed=0
 for(const m of rows.slice(c.offset,c.offset+3)){
  try{
   const {manga,chapters}= (await client.fetchManga(Number(m.id))).fetchMangaAndChapters
   for(const chapter of chapters){
    const raw=Number(chapter.uploadDate),time=raw<1e10?raw*1000:raw
    if(Number.isSafeInteger(time)&&start<=time&&time<end)items.push({manga,chapter,time})
   }
  }catch{failed++;break}
 }
 return {items,count:rows.length,more:Boolean(data.hasNextPage),failed}
}
const running=new Set<string>()
function scope(url:string){return 'ohara.today.1:'+JSON.stringify([url,localStorage.getItem('ohara.offline.owner')])}
type State={list:Hit[];busy:boolean;error:string;silent:string[]}
const snapshots=new Map<string,State>()
export function DiscoverySession({client,url}:Pick<Props,'client'|'url'>){
 const [list,setList]=useState<Hit[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[silent,setSilent]=useState<string[]>([])
 const trigger=useRef((_wake:boolean)=>{})
 useEffect(()=>{
  snapshots.set(scope(url),{list,busy,error,silent})
  window.dispatchEvent(new Event('ohara:news'))
 },[list,busy,error,silent,url])
 useEffect(()=>{
  const manual=(e:Event)=>trigger.current((e as CustomEvent).detail==='wake')
  window.addEventListener('ohara:refresh',manual)
  return ()=>{window.removeEventListener('ohara:refresh',manual);snapshots.delete(scope(url))}
 },[url])
 useEffect(()=>{
  let stopped=false,timer=0
  const key=scope(url)
  let index:Index={hits:[],sources:{}}
  try{index=JSON.parse(localStorage.getItem(key)||'null')||index}catch{/* start fresh */}
  function publish(){
   const now=new Date(),start=new Date(now.getFullYear(),now.getMonth(),now.getDate()-1).getTime()
   const end=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).getTime()
   const previous=index.hits.length
   index.hits=index.hits.filter(x=>x.time>=start&&x.time<end&&x.time<=Date.now()).sort((a,b)=>b.time-a.time||Number(b.chapter.chapterNumber)-Number(a.chapter.chapterNumber))
   const grouped=new Map<string,Hit>()
   for(const h of index.hits){
    const k=h.manga.sourceId+':'+h.manga.id
    if(!grouped.has(k))grouped.set(k,h)
   }
   index.hits=[...grouped.values()]
   if(previous!==index.hits.length){try{localStorage.setItem(key,JSON.stringify(index))}catch{/* optional */}}
   if(!stopped){
    const seen=new Set<string>()
    setList(index.hits.filter(h=>{
     const src=h.manga.source as Row|undefined
     if(!src?.name||h.chapter.chapterNumber==null)return true
     const identity=JSON.stringify([src.name,h.manga.title,h.chapter.chapterNumber,h.time])
     if(seen.has(identity))return false
     seen.add(identity);return true
    }))
   }
   return {start,end}
  }
  async function run(manual=false){
   if(stopped||document.hidden||!navigator.onLine)return
   if(running.has(key)){
    clearTimeout(timer)
    timer=window.setTimeout(()=>{if(!stopped){try{index=JSON.parse(localStorage.getItem(key)||'null')||index}catch{/* keep memory cache */}void run()}},2000)
    return
   }
   running.add(key);setBusy(true);setError('')
   try{
    const sources=(await client.sources()).sources.nodes.filter(s=>s.supportsLatest&&/^\d+$/.test(String(s.id))&&!/^local source$/i.test(String(s.name)))
    if(stopped)return
    if(!sources.length)setError(tr('Ninguna fuente ofrece novedades recientes.','No source offers recent updates.'))
    const ids=new Set(sources.map(s=>String(s.id))),named=(id:string)=>{const s=sources.find(x=>String(x.id)===id);return String(s?.displayName||s?.name||id)}
    // One stumble is not worth a word; a source that keeps failing is named.
    const tell=()=>{if(stopped)return;const out=resting(url);setSilent([...ids].filter(id=>out[id]||(index.sources[id]?.errors||0)>1).map(named))}
    tell()
    index.hits=index.hits.filter(h=>ids.has(String(h.manga.sourceId)))
    publish()
    const out=resting(url);let asked=0,answered=0
    const ordered=[...ids].filter(id=>!out[id]).sort((a,b)=>Number((index.sources[a]?.errors||0)>0)-Number((index.sources[b]?.errors||0)>0)||(index.sources[a]?.next||0)-(index.sources[b]?.next||0))
    // Several sources at once; each individual source still gets one request at a time.
    const worker=async()=>{for(let id=ordered.shift();id!==undefined;id=ordered.shift()){
     if(stopped||document.hidden||!navigator.onLine)break
     const c=index.sources[id]??={page:1,offset:0,next:0,errors:0}
     if(c.next>Date.now()&&(!manual||c.errors||c.next>Date.now()+3000000))continue
     if(manual){c.page=1;c.offset=0}
     asked++
     try{
      const {start,end}=publish()
      const result=await scan(client,url,id,c,start,Math.min(end,Date.now()+1))
      if(stopped)break
      answered++
      for(const h of result.items){
       const {id:mid,title,thumbnailUrl}=h.manga
       index.hits.push({time:h.time,manga:{id:mid,title,thumbnailUrl:thumbnailUrl||('/api/v1/manga/'+mid+'/thumbnail'),sourceId:id,source:{name:sources.find(x=>String(x.id)===id)?.name}},chapter:{id:h.chapter.id,chapterNumber:h.chapter.chapterNumber}})
      }
      if(result.failed){
       c.offset+=result.failed
       if(c.offset>=result.count)c.offset=0
       throw Error()
      }
      c.offset+=3
      if(c.offset>=result.count){c.offset=0;c.page=result.more&&c.page<100&&result.items.length?c.page+1:1}
      c.errors=0;c.next=Date.now()+3600000
     }catch(e){
      // Only what breaks the whole source counts for searches: its latest list may fail while the rest works.
      const problem=e instanceof Error?e.message:String(e)
      if(unreachable(problem))reportSource(url,id,problem,named(id))
      c.next=Date.now()+Math.min(21600000,300000*2**Math.min(c.errors++,7))
     }
     tell()
     publish();localStorage.setItem(key,JSON.stringify(index))
     await new Promise(resolve=>setTimeout(resolve,1500))
    }}
    await Promise.all(Array.from({length:3},worker))
    if(!stopped&&asked>1&&!answered)setError(tr('Ninguna fuente respondió. Se reintentará más tarde.','No source answered. They will be retried later.'))
   }catch{if(!stopped)setError(tr('No se pudieron actualizar las novedades. Comprueba la conexión.','Could not check for updates. Check your connection.'))}
   finally{running.delete(key);if(!stopped){setBusy(false);window.clearTimeout(timer);const next=Math.min(Date.now()+3600000,...Object.values(index.sources).map(c=>c.next).filter(t=>t>Date.now()));timer=window.setTimeout(run,Math.max(30000,next-Date.now()))}}
  }
  function resume(){publish();void run()}
  trigger.current=wake=>{
   if(wake){for(const c of Object.values(index.sources))if(c.errors){c.errors=0;c.next=0}}
   void run(true)
  }
  publish();timer=window.setTimeout(run,100)
  const rollover=window.setInterval(()=>{if(!document.hidden)publish()},60000)
  document.addEventListener('visibilitychange',resume);window.addEventListener('online',resume)
  return()=>{stopped=true;clearTimeout(timer);clearInterval(rollover);document.removeEventListener('visibilitychange',resume);window.removeEventListener('online',resume)}
 },[client,url])
 return null
}
export default function Today({client,url,open}:Props){
 const read=()=>snapshots.get(scope(url))||{busy:true,error:'',list:[],silent:[]}
 const [{list,busy,error,silent},setState]=useState<State>(read)
 useEffect(()=>{
  const update=()=>setState(read())
  update()
  window.addEventListener('ohara:news',update)
  return()=>window.removeEventListener('ohara:news',update)
 },[url])
 const today=new Date().setHours(0,0,0,0)
 const rows=list.map(h=>({...h.manga,day:h.time>=today?tr('Hoy','Today'):tr('Ayer','Yesterday'),number:Number(h.chapter.chapterNumber)>=0?h.chapter.chapterNumber:undefined}))
 const n=rows.length<=4?1:Math.min(4,rows.length-3)
 return <section className="today"><header><h1>{tr('Novedades','Updates')}</h1><button aria-label={tr('Actualizar novedades','Refresh updates')} disabled={busy} onClick={()=>window.dispatchEvent(new Event('ohara:refresh'))}><RefreshCw className={busy?'animate-spin':''}/></button></header>
 <Carousel {...{client,url,open}} items={rows.slice(0,n)} label={tr('Hoy','Today')}/>
 <div className="today-grid">{list.slice(n).map(h=><button key={String(h.manga.sourceId)+':'+h.manga.id} onClick={()=>open(h.manga)}>
 <SuwayomiImage client={client} path={path(h.manga,url)} alt="" className="hero-art"/><strong>{String(h.manga.title)}</strong>{h.chapter.chapterNumber!=null&&Number(h.chapter.chapterNumber)>=0&&<b>{h.time<today?tr('Ayer · ','Yesterday · '):''}Cap. {String(h.chapter.chapterNumber)}</b>}</button>)}</div>
 {!list.length&&<p role="status">{busy?tr('Buscando publicaciones recientes…','Looking for recent releases…'):tr('No hay publicaciones confirmadas de hoy ni de ayer.','No confirmed releases from today or yesterday.')}</p>}{error&&<p role="alert">{error}</p>}
 {silent.length>0&&<details className="resting-sources"><summary>{silent.length===1?tr('1 fuente no da novedades ahora','1 source has no updates right now'):tr(`${silent.length} fuentes no dan novedades ahora`,`${silent.length} sources have no updates right now`)}</summary><p>{silent.join(', ')}. {tr('Se vuelven a probar solas más tarde.','They are tried again by themselves later.')}</p><button type="button" className="track-action" disabled={busy} onClick={()=>{wakeSources(url);window.dispatchEvent(new CustomEvent('ohara:refresh',{detail:'wake'}))}}>{tr('Probarlas ya','Try them now')}</button></details>}</section>
}
