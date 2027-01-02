import { tr } from '@/i18n';
import {cached,remember} from '@/services/suwayomi/deviceCache'
import {BookOpen, Info} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock3, Download, Flame, Heart, Library, LoaderCircle, Play, Search } from 'lucide-react';
import { useI18n } from '@/i18n';
import { SuwayomiClient, type BrowseKind, type SourceFilterChange, type SuwayomiSourceFilter } from '@/services/suwayomi/client';
import type { SuwayomiServer } from '@/services/suwayomi/servers';
import { languageName } from '@/services/suwayomi/extensions';


import ContinueRail from '@/components/explore/ContinueRail';
import { chapterText, genreNames, imagePath, metadataValues, percent, startPage, statusText } from '@/services/workText';
import { refreshWidget } from '@/services/readingWidget';
import UpdateNotice from '@/components/UpdateNotice';
import { incognito } from '@/services/incognito';
import ReaderShell from '@/components/reader/ReaderShell';
import { adjacentChapter, type ChapterEdge } from '@/components/reader/chapters';
import OfflineChapterBatch from '@/components/offline/OfflineChapterBatch';
import SuwayomiCategoryManager from '@/components/SuwayomiCategoryManager';
import SuwayomiUpdateManager from '@/components/SuwayomiUpdateManager';
import Today,{Carousel} from './Today';
import SuwayomiExtensionsSettings from './SuwayomiExtensionsSettings';
import SimilarWorks from '@/components/SimilarWorks';
import TrackPanel from '@/components/tracking/TrackPanel';
import { Sparkles } from 'lucide-react';
import CatalogBar from '@/components/explore/CatalogBar';
import ChapterThumb from '@/components/explore/ChapterThumb';
import ChapterRescue from '@/components/explore/ChapterRescue';
import ChapterGaps from '@/components/explore/ChapterGaps';
import { chapterFrom, findElsewhere, type Filling, type Rescued } from '@/services/suwayomi/rescue';
import { completed, goesFirst, loanOf, missingRanges, noteFailure, originalWork, saveLoan, tagged } from '@/services/suwayomi/borrowed';
import { adoptLoans, shareLoan, sharedLoan } from '@/services/suwayomi/sharedLoans';
import { upToDate } from '@/services/suwayomi/upNext';
import { useUpNext } from '@/components/explore/useUpNext';
import { subscribe, suwayomiPrepare } from '@/services/offline/queue';
import { groupRepeated } from '@/services/suwayomi/duplicates';
import GapNotice from '@/components/explore/GapNotice';
import SourceNotice from '@/components/explore/SourceNotice';
import { matchSaved } from '@/services/offline/saved';
import { keepAhead } from '@/services/offline/ahead';
import { faults, healthyFirst, isSourceFault, reportSource } from '@/services/suwayomi/sourceHealth';
import { SlidersHorizontal,Layers } from 'lucide-react';
import SuwayomiImage from '@/components/SuwayomiImage';
import { DesktopRail, MobileNavigation } from '@/components/PrimaryNavigation';
import { Button, ButtonLink } from '@/components/ui/Button';
import { chapterKey, ensureOfflineOwner, listOfflineChapters, loadOfflinePage } from "@/services/offline/storage";
import { reconcileSuwayomiOfflineProgress } from "@/services/offline/suwayomiProgressSync";
import { readLibraryCache, writeLibraryCache } from "@/services/suwayomi/libraryCache";

type Row=Record<string,unknown>;
type Source={id:string;name:string;displayName?:string;lang:string;supportsLatest:boolean;iconUrl?:string|null};
const asRows=(x:unknown):Row[]=>Array.isArray(x)?x.filter(v=>typeof v==='object'&&v!==null) as Row[]:[];

const CATEGORY_QUERY='query OharaLibraryCategories { categories(first:100) { nodes { id name isDefaultCategory } } }';
/** Pages already on this device, inside the same list the reader uses. */
const SAVED='saved:';
async function loadWork(client:SuwayomiClient,id:number){
 // Read Suwayomi's own rows first. Fetch from the extension only on a miss.
 try{
  const result=await client.graphql<{manga:Row;chapters:{nodes:Row[];totalCount:number}}>(
   'query Work($id:Int!){manga(id:$id){id title sourceId source{name} status description artist author genre thumbnailUrl inLibrary meta{key value} categories{nodes{id name}} lastReadChapter{id chapterNumber pageCount lastPageRead isRead}} chapters(first:100,filter:{mangaId:{equalTo:$id}}){totalCount nodes{id sourceOrder name chapterNumber uploadDate pageCount isRead lastPageRead isDownloaded isBookmarked scanlator}}}',{id})
  if(result.manga&&result.chapters.nodes.length){
   const rows=[...result.chapters.nodes]
   while(rows.length<result.chapters.totalCount){
    const data=await client.graphql<{chapters:{nodes:Row[]}}>('query MoreWork($id:Int!,$offset:Int!){chapters(first:100,offset:$offset,filter:{mangaId:{equalTo:$id}}){nodes{id sourceOrder name chapterNumber uploadDate pageCount isRead lastPageRead isDownloaded isBookmarked scanlator}}}',{id,offset:rows.length})
    if(!data.chapters.nodes.length)break
    rows.push(...data.chapters.nodes)
   }
   return {fetchMangaAndChapters:{manga:result.manga,chapters:rows}}
  }
 }catch{/* older schema, fall through */}
 return client.fetchManga(id)
}
function activityDate(c:Row){
 const n=Number(c.lastReadAt)
 if(!n)return ''
 const d=new Date(n<1e11?n*1000:n)
 return d.toLocaleString('es-ES',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
}
function chapterOptions(chapters:Row[]){
 return chapters.map(item=>({id:String(item.id),title:String(item.name||'Chapter '+item.chapterNumber),number:Number(item.chapterNumber),group:String(item.scanlator||''),order:Number(item.sourceOrder)||0})).sort((a,b)=>a.number-b.number||a.order-b.order)
}
/** Where to carry on: the chapter itself, or the next unread one once it is finished. */
function continueFrom(chapters:Row[],last:Row|undefined){
 if(!last)return undefined
 const row=chapters.find(c=>c.id===last.id)
 if(!(row||last).isRead)return row
 const next=adjacentChapter(chapterOptions(chapters),String(last.id),1)
 const target=next&&chapters.find(c=>String(c.id)===next.id)
 return target&&!target.isRead?target:row
}
function authors(m:Row){
 return [...new Set([m.author,m.artist].flatMap(metadataValues))].join(' · ')
}
export default function SuwayomiExplore({server,mode='explore',navSection}:{server:SuwayomiServer;mode?:'home'|'explore'|'updates'|'library'|'favorites'|'history'|'featured'|'creators';navSection?:'home'|'featured'|'explore'|'creators'|'library'|'updates'|'downloads'|'settings'}){
 const sourceScope=JSON.stringify([server.url,ensureOfflineOwner()]); const {locale}=useI18n();const es=locale==='es';const client=useMemo(()=>new SuwayomiClient(server),[server]);const [ready,setReady]=useState(false);const [sources,setSources]=useState<Source[]>([]);const [sourceId,setSourceId]=useState('');const [language,setLanguage]=useState('all');const [sourceSearch,setSourceSearch]=useState('');const [sourceFilters,setSourceFilters]=useState<SuwayomiSourceFilter[]>([]);const [filterChanges,setFilterChanges]=useState<Record<number,SourceFilterChange>>({});const [pinnedSources,setPinnedSources]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem('ohara.suwayomi-pinned-sources.v2:'+sourceScope)||'[]').filter((x:unknown)=>typeof x==='string')}catch{return[]}});const [categories,setCategories]=useState<{id:string;name:string;isDefaultCategory:boolean}[]>([]);const [activeCategory,setActiveCategory]=useState('all');const [sortMode,setSortMode]=useState<'title'|'unread'|'recent'>('recent');const [libraryHasNext,setLibraryHasNext]=useState(false);const [libraryTotal,setLibraryTotal]=useState(0);const [kind,setKind]=useState<BrowseKind>('POPULAR');const [query,setQuery]=useState('');const [appliedLibraryQuery,setAppliedLibraryQuery]=useState('');const [creatorFilter,setCreatorFilter]=useState('');const [selectionMode,setSelectionMode]=useState(false);const [selectedChapterIds,setSelectedChapterIds]=useState<Set<string>>(()=>new Set());const [items,setItems]=useState<Row[]>([]);const [hasNext,setHasNext]=useState(false);const [page,setPage]=useState(1);const [manga,setManga]=useState<Row|null>(null);const [chapters,setChapters]=useState<Row[]>([]);const [pages,setPages]=useState<string[]>([]);const [chapter,setChapter]=useState<Row|null>(null);const [pageIndex,setPageIndex]=useState(0);const [offlineOwner,setOfflineOwner]=useState(()=>ensureOfflineOwner());const [busy,setBusy]=useState(false);const [libraryBusy,setLibraryBusy]=useState(false);const [openingChapterId,setOpeningChapterId]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [expandedDescription,setExpandedDescription]=useState(false);const librarySearchRef=useRef<HTMLInputElement>(null);const verifiedServer=useRef('');useEffect(()=>{const params=new URLSearchParams(location.search);if(!['home','library'].includes(mode)||!ready||params.get('focus')!=='search')return;const frame=requestAnimationFrame(()=>{librarySearchRef.current?.focus();params.delete('focus');const query=params.toString();window.history.replaceState(null,'',location.pathname+(query?'?'+query:'')+location.hash)});return()=>cancelAnimationFrame(frame)},[mode,ready]);
 useEffect(()=>{if(mode!=='home'&&mode!=='library')return;const timer=window.setTimeout(()=>setAppliedLibraryQuery(query.trim().slice(0,200)),250);return()=>window.clearTimeout(timer)},[query,mode]);

 const [details,setDetails]=useState(false),[menu,setMenu]=useState(''),[order,setOrder]=useState(false),[filter,setFilter]=useState('Todos');const [similar,setSimilar]=useState(false);
 const [batch,setBatch]=useState('');
 const favorite=(rows:Row[])=>rows.find(c=>['favoritos','favorites'].includes(String(c.name).trim().toLowerCase()));
 const isFavorite=(item:Row)=>Boolean(favorite(asRows((item.categories as Row)?.nodes)));
 async function toggleFavorite(item:Row){
  setBusy(true);setError('');
  try{
   let category=favorite(asRows((await client.categories()).categories.nodes));
   if(!category){
    if(!confirm(tr('¿Crear la categoría Favoritos en Suwayomi?','Create the Favorites category in Suwayomi?')))return;
    await client.action('category.create',{name:tr('Favoritos','Favorites')});
    category=favorite(asRows((await client.categories()).categories.nodes));
   }
   if(!category)throw Error(tr('No se pudo confirmar la categoría Favoritos','Could not confirm the Favorites category'));
   if(!item.inLibrary){
    if(!confirm(tr('¿Añadir esta obra a tu biblioteca y a Favoritos?','Add this title to your library and Favorites?')))return;
    await client.updateLibrary(Number(item.id),true);
   }
   const remove=isFavorite(item),id=Number(category.id);
   await client.action('manga.categories',{id:Number(item.id),patch:remove?{removeFromCategories:[id]}:{addToCategories:[id]}});
   const nodes=asRows((item.categories as Row)?.nodes).filter(c=>Number(c.id)!==id);
   if(!remove)nodes.push(category);
   const updated={...item,inLibrary:true,categories:{nodes}};
   setManga(updated);setItems(old=>old.map(x=>x.id===item.id?updated:x).filter(x=>mode!=='favorites'||isFavorite(x)));
  }catch{setError(tr('No se pudo actualizar Favoritos. Comprueba los permisos y la biblioteca.','Could not update Favorites. Check permissions and your library.'))}finally{setBusy(false)}
 }
 const historyKey='ohara.activity.1:'+sourceScope
 const [recent,setRecent]=useState<Row[]>(()=>{try{return JSON.parse(localStorage.getItem(historyKey)||'[]')}catch{return[]}})
 const lastActivity=useRef(0)
 useEffect(()=>{
  if(!['home','history','library'].includes(mode))return
  const refresh=()=>{if(!document.hidden&&!chapter)void historyPage(0).catch(()=>undefined)}
  document.addEventListener('visibilitychange',refresh)
  window.addEventListener('online',refresh)
  return()=>{document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh)}
 },[mode,chapter,client])
 /** Adds the chapters borrowed from another source, when the reader asked for them. */
 async function fillIn(rows:Row[],id:number):Promise<Row[]>{
  const loan=loanOf(server.url,id)
  if(!loan?.fill)return rows
  try{return completed(rows,asRows((await loadWork(client,loan.mangaId)).fetchMangaAndChapters.chapters),loan)}catch{return rows}
 }
 async function addFilling(found:Filling){
  if(!manga)return
  const work=manga
  saveLoan(server.url,work,{mangaId:found.mangaId,sourceId:found.sourceId,source:found.source,fill:true})
  void shareLoan(client,server.url,work.id)
  const rows=await fillIn(chapters,Number(work.id))
  setChapters(rows)
 }
 function removeFilling(){
  if(!manga)return
  saveLoan(server.url,manga,{fill:false})
  void shareLoan(client,server.url,manga.id)
  setChapters(rows=>rows.filter(c=>!c.borrowed))
 }
 // Both the carousel and the rail say what comes next, never a chapter that is already finished.
 const hero=mode==='home'?items.filter(i=>i.thumbnailUrl).slice(0,5).map(i=>({...i,lastReadChapter:recent.find(x=>x.id===i.id)?.lastReadChapter||i.lastReadChapter})):[] as Row[]
 const following=useUpNext(client,server.url,mode==='home'||mode==='library'?[...recent.slice(0,12),...hero.filter(i=>!recent.slice(0,12).some(x=>x.id===i.id))]:[])
 function heroNote(item:Row){
  const last=item.lastReadChapter as Row|undefined,after=last?.isRead?following[String(item.id)]:undefined,shown=after?.next||last||item.firstUnreadChapter as Row|undefined
  return after?.next===null?upToDate(after.unread):shown?chapterText(shown):''
 }
 const latest=recent[0],latestChapter=latest?.lastReadChapter as Row|undefined
 useEffect(()=>{
  if(!latest)return
  const timer=setTimeout(()=>void refreshWidget(client,server.url,latest).catch(()=>undefined),1500)
  return()=>clearTimeout(timer)
 },[client,latest?.id,latestChapter?.id,Boolean(latestChapter?.isRead)])
 function storeRecent(rows:Row[]){
   setRecent(rows)
   try{localStorage.setItem(historyKey,JSON.stringify(rows.slice(0,100)))}catch{/* optional cache */}
   if(mode==='history')setItems(rows)
 }
 const [historyOffset,setHistoryOffset]=useState(0);
 async function historyPage(offset:number){
  const stamp=lastActivity.current;const result=await client.graphql<{chapters:{nodes:Row[];pageInfo:{hasNextPage:boolean}}}>('query History($offset:Int!){chapters(first:100,offset:$offset,filter:{lastReadAt:{greaterThan:"0"}},order:[{by:LAST_READ_AT,byType:DESC}]){pageInfo{hasNextPage} nodes{id name lastReadAt lastPageRead pageCount chapterNumber isRead manga{id title thumbnailUrl sourceId source{name} inLibrary categories{nodes{id name}}}}}}',{offset});
  if(stamp!==lastActivity.current)return
  const out=offset?[...recent]:[]
  for(const c of result.chapters.nodes){
   const {manga,...position}=c
   const copy=manga?originalWork(server.url,manga as Row):null
   const m=copy?copy.work:manga as Row
   if(copy)Object.assign(position,tagged(position,copy.loan))
   if(m&&!out.some(x=>x.id===m.id))out.push({...m,lastReadChapter:position})
  }
  storeRecent(out)
  if(mode!=='history')return
  setHistoryOffset(offset+100);setLibraryHasNext(result.chapters.pageInfo.hasNextPage);
 }
 const [limit,setLimit]=useState(40)
 const [explicitSort,setExplicitSort]=useState(false)
 const repeats=mode==='library'&&groupRepeated(items,new Map()).length>0
 // Chapters kept on this device, also those their source has withdrawn since.
 const [kept,setKept]=useState<Set<string>>(()=>new Set())
 useEffect(()=>{
  if(!manga||chapter)return
  let active=true
  const check=()=>void listOfflineChapters(offlineOwner||ensureOfflineOwner()).then(all=>{if(active)setKept(new Set(matchSaved(all.filter(c=>c.status==='complete'&&c.serverId===server.url&&c.workId===String(manga.id)),chapters.map(c=>({id:String(c.id),number:Number(c.chapterNumber)}))).keys()))}).catch(()=>undefined)
  check()
  const off=subscribe(job=>{if(job?.status==='complete')check()})
  return()=>{active=false;off()}
 },[manga?.id,chapters,chapter,offlineOwner,server.url])
 const filteredChapters=chapters.filter(c=>filter==='Todos'||(filter==='Leídos'?c.isRead:filter==='No leídos'?!c.isRead:c.isDownloaded||kept.has(String(c.id)))).sort((a,b)=>(order?1:-1)*(Number(a.chapterNumber)-Number(b.chapterNumber)));




 const resumeRow=filteredChapters.find(c=>c.id===(manga?.lastReadChapter as Row)?.id)
 const shownChapters=(resumeRow&&!explicitSort&&filter==='Todos'&&!order?[resumeRow,...filteredChapters.filter(c=>c!==resumeRow)]:filteredChapters).slice(0,limit)
 const [sourcesRevision,refreshSources]=useState(0)
 const [exploreTab,setExploreTab]=useState(location.search.includes('tab=sources')?'sources':'catalog');
 const [genre,setGenre]=useState('');
 const genres=useMemo(()=>[...new Set(items.flatMap(item=>metadataValues(item.genre)))].sort(),[items]);
 const sourceList=useMemo(()=>sources.filter(s=>language==='all'||s.lang===language),[sources,language]);
 const [broken,setBroken]=useState(()=>faults(server.url));
 const sourceMatches=useMemo(()=>sourceList.filter(s=>(s.displayName||s.name).toLocaleLowerCase().includes(sourceSearch.trim().toLocaleLowerCase())).sort((a,b)=>Number(Boolean(broken[a.id]))-Number(Boolean(broken[b.id]))||Number(pinnedSources.includes(b.id))-Number(pinnedSources.includes(a.id))||(a.displayName||a.name).localeCompare(b.displayName||b.name)),[sourceList,sourceSearch,pinnedSources,broken]);
 const sourceGroups=useMemo(()=>Object.entries(sourceMatches.reduce<Record<string,Source[]>>((groups,source)=>{(groups[source.lang||'other']??=[]).push(source);return groups},{})).sort(([a],[b])=>Number(b===locale)-Number(a===locale)||a.localeCompare(b)),[sourceMatches,locale]);
 const visibleItems=useMemo(()=>{let result=items;
   if(mode==='home'||mode==='library'||mode==='history'||mode==='favorites'){
     if(query.trim())result=result.filter(item=>String(item.title||'').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
     if(activeCategory!=='all')result=result.filter(item=>{const cats=(item.categories as {nodes?:Row[]}|undefined)?.nodes||[];return cats.some(category=>String(category.id)===activeCategory)});
     if(sortMode==='unread')result=[...result].sort((a,b)=>Number(b.unreadCount||0)-Number(a.unreadCount||0));
     if(mode==='history')result=result.filter(item=>Boolean(item.lastReadChapter));
   }
   if(mode==='creators')result=creatorFilter?result.filter(item=>[item.author,item.artist].some(value=>String(value||'').trim()===creatorFilter)):[];
   if(mode==='explore'&&exploreTab==='catalog'&&genre)return result.filter(item=>metadataValues(item.genre).includes(genre));
   return result
 },[genre,exploreTab,items,mode,query,activeCategory,sortMode,creatorFilter]);
 const creatorEntries=useMemo(()=>{const counts=new Map<string,number>();for(const item of items){for(const value of [item.author,item.artist]){const name=String(value||'').trim();if(name)counts.set(name,(counts.get(name)||0)+1)}}return [...counts].map(([name,count])=>({name,count})).sort((a,b)=>a.name.localeCompare(b.name))},[items]);
 const togglePinnedSource=(id:string)=>setPinnedSources(current=>{const next=current.includes(id)?current.filter(x=>x!==id):[...current,id];try{localStorage.setItem('ohara.suwayomi-pinned-sources.v2:'+sourceScope,JSON.stringify(next))}catch{}return next});
 const [recentSources,setRecentSources]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem('ohara.suwayomi-recent-sources.v2:'+sourceScope)||'[]').filter((x:unknown)=>typeof x==='string')}catch{return[]}});
 // Switches in place: no page reload, and nothing typed or filtered for the old source is sent to the new one.
 const selectSource=(id:string)=>{
  const next=[id,...recentSources.filter(x=>x!==id)].slice(0,8);setRecentSources(next)
  if(!incognito())try{localStorage.setItem('ohara.suwayomi-recent-sources.v2:'+sourceScope,JSON.stringify(next))}catch{/* optional */}
  history.replaceState(history.state,'','/?view=explore&sourceId='+encodeURIComponent(id))
  setExploreTab('catalog');setMenu('');setError('')
  if(id===sourceId){if(!items.length&&!busy)void browse(kind,1);return}
  setItems([]);setHasNext(false);setGenre('');setQuery('');setFilterChanges({});setSourceFilters([]);setSourceId(id)
  if(!sources.some(s=>s.id===id))refreshSources(v=>v+1)
 };
 const isLocalSource=(source:Source)=>/^\s*local source\s*$/i.test(source.displayName||source.name);
 // Keeps its order while switching, so the chips do not move under the finger.
 const [hiddenSources,setHiddenSources]=useState(0);
 const [quickIds,setQuickIds]=useState<string[]>([]);
 useEffect(()=>{setQuickIds(old=>{const usable=sources.filter(s=>!isLocalSource(s)).map(s=>s.id);const near=[...sources].filter(s=>s.lang===locale&&!isLocalSource(s)).map(s=>s.id);const wanted=[...new Set([...pinnedSources,...old,...(sourceId?[sourceId]:[]),...recentSources,...near,...usable])].filter(id=>usable.includes(id));const order=old.length?wanted:healthyFirst(wanted.map(id=>({id})),faults(server.url)).map(x=>x.id);const top=order.slice(0,10);return sourceId&&usable.includes(sourceId)&&!top.includes(sourceId)?[sourceId,...top.slice(0,9)]:top})},[sources,pinnedSources,sourceId,locale]);
 const quickSources=quickIds.flatMap(id=>sources.find(s=>s.id===id)||[]);



 useEffect(()=>{let active=true;const initialize=async()=>{
   if(mode==="explore"&&exploreTab==="sources"){setReady(true);return}
   if(['home','library','creators'].includes(mode)){const cached=activeCategory==='all'&&!appliedLibraryQuery?readLibraryCache(server.url):null;if(active&&cached){setItems(cached.items);setReady(true)}}
   if(mode==='history'){if(recent.length){setItems(recent);setReady(true)}await historyPage(0);setReady(true);return}
   if(mode==='home'||mode==='library')void historyPage(0).catch(()=>undefined)
   if(!['home','library','updates'].includes(mode)&&verifiedServer.current!==server.url){await client.status();if(active)verifiedServer.current=server.url}

   if(mode==='favorites'){
    const cat=favorite(asRows((await client.categories()).categories.nodes));
    if(cat){const data=await client.libraryPage(0,100,{categoryId:Number(cat.id)});setActiveCategory(String(cat.id));setItems(asRows(data.mangas.nodes));setLibraryHasNext(Boolean(data.mangas.pageInfo?.hasNextPage))}
    setReady(true);return
   }
   if(mode==='home'||mode==='library'||mode==='creators'){
     const library=await client.libraryPage(0,100,{categoryId:activeCategory==='all'?undefined:Number(activeCategory),title:appliedLibraryQuery,sort:sortMode});
     if(active){
       const next=asRows(library.mangas?.nodes);
       if(adoptLoans(server.url,next))void historyPage(0).catch(()=>undefined)
       setItems(next);setLibraryTotal(library.mangas?.totalCount||0);setLibraryHasNext(Boolean(library.mangas?.pageInfo?.hasNextPage));
       if(activeCategory==='all'&&!appliedLibraryQuery)writeLibraryCache(server.url,next);setReady(true)
     }
     return
   }
   if(mode==='updates'||(mode==='explore'&&exploreTab==='sources')){if(active)setReady(true);return}
   const data=await client.sources(new URLSearchParams(location.search).get('sourceId')||undefined) as unknown as {hidden:number;sources:{nodes:Source[]}};
   if(!active)return;
   const next=Array.isArray(data.sources?.nodes)?data.sources.nodes:[];
   setSources(next);setHiddenSources(data.hidden||0);
   const requested=new URLSearchParams(location.search).get('sourceId')||'';
   const usableSource=(id:string)=>next.some(source=>source.id===id&&!/^\s*local source\s*$/i.test(source.displayName||source.name));
   const failing=faults(server.url);const preferred=(mode==='featured'||mode==='explore')?(recentSources.find(id=>usableSource(id)&&!failing[id])||pinnedSources.find(usableSource)||next.find(source=>!/^\s*local source\s*$/i.test(source.displayName||source.name))?.id||''):'';
   setSourceId(requested&&next.some(x=>x.id===requested)?requested:preferred);
   setReady(true)
 };void initialize().catch(e=>{if(active){setReady(current=>current||['home','library','history','creators','updates'].includes(mode));setError(e instanceof Error?e.message:(es?'Conecta primero un servidor Suwayomi desde Ajustes.':'Connect a Suwayomi server in Settings first.'))}});return()=>{active=false}},[client,es,mode,server.url,activeCategory,appliedLibraryQuery,sortMode,sourcesRevision]);
 useEffect(()=>{if(!['home','library'].includes(mode))return;let active=true;void client.graphql<{categories:{nodes:{id:number|string;name:string;isDefaultCategory?:boolean}[]}}>(CATEGORY_QUERY).then(data=>{if(active)setCategories(Array.isArray(data.categories?.nodes)?data.categories.nodes.map(x=>({id:String(x.id),name:x.name,isDefaultCategory:Boolean(x.isDefaultCategory)})):[])}).catch(()=>{if(active)setCategories([])});return()=>{active=false}},[client,mode]);
 useEffect(()=>{if((mode!=='explore'&&mode!=='featured')||!sourceId)return;let active=true;setSourceFilters([]);setFilterChanges({});void client.sourceFilters(sourceId).then(filters=>{if(active)setSourceFilters(filters)}).catch(()=>{if(active)setSourceFilters([])});return()=>{active=false}},[client,mode,sourceId]);

 const browseId=useRef(0)
 const pendingBrowse=useRef<AbortController|null>(null)
 useEffect(()=>()=>{browseId.current++;pendingBrowse.current?.abort()},[sourceId])
 function showSources(){
  if(pendingBrowse.current&&busy)setSourceId('')
  browseId.current++;pendingBrowse.current?.abort()
  setBusy(false);setError('');setExploreTab('sources')
 }
 const browse=useCallback(async(nextKind:BrowseKind,nextPage=1,nextQuery=query)=>{if(!sourceId){setError(es?'No hay fuentes instaladas. Instala y habilita una fuente en Suwayomi.':'No sources are available. Install and enable a source in Suwayomi.');return;}const ticket=++browseId.current;pendingBrowse.current?.abort();const controller=new AbortController();pendingBrowse.current=controller;setBusy(true);setError('');setKind(nextKind);setPage(nextPage);try{const result=await client.browse(sourceId,nextKind,nextPage,nextQuery,Object.values(filterChanges),controller.signal);if(ticket!==browseId.current)return;const bare=nextKind==='POPULAR'&&nextPage===1&&!Object.keys(filterChanges).length&&!result.fetchSourceManga?.mangas?.length;reportSource(server.url,sourceId,bare?'empty':undefined);setBroken(faults(server.url));setGenre('');setItems(asRows(result.fetchSourceManga?.mangas));setHasNext(Boolean(result.fetchSourceManga?.hasNextPage))}catch(e){if(ticket!==browseId.current)return;const problem=e instanceof Error?e.message:(es?'La fuente no respondió':'The source did not respond');reportSource(server.url,sourceId,problem);setBroken(faults(server.url));setError(problem)}finally{if(ticket===browseId.current)setBusy(false)}},[client,server.url,sourceId,query,filterChanges,es]);
 async function loadMoreLibrary(){if(busy||!libraryHasNext)return;setBusy(true);setError('');try{if(mode==='history'){await historyPage(historyOffset);return}const options={categoryId:activeCategory==='all'?undefined:Number(activeCategory),title:appliedLibraryQuery,sort:sortMode};const data=await client.libraryPage(items.length,100,options);const next=asRows(data.mangas?.nodes);setItems(current=>{const merged=[...current,...next];if(activeCategory==='all'&&!appliedLibraryQuery)writeLibraryCache(server.url,merged);return merged});setLibraryHasNext(Boolean(data.mangas?.pageInfo?.hasNextPage))}catch(e){setError(e instanceof Error?e.message:'Could not load more library items')}finally{setBusy(false)}}
 const refreshLibraryAfterUpdate=useCallback(async()=>{const options={categoryId:activeCategory==='all'?undefined:Number(activeCategory),title:appliedLibraryQuery,sort:sortMode};const data=await client.libraryPage(0,100,options);const next=asRows(data.mangas?.nodes);setItems(next);setLibraryTotal(data.mangas?.totalCount||0);setLibraryHasNext(Boolean(data.mangas?.pageInfo?.hasNextPage));if(activeCategory==='all'&&!appliedLibraryQuery)writeLibraryCache(server.url,next)},[client,server.url,activeCategory,appliedLibraryQuery,sortMode]);

 const updateSourceFilter=(rootPosition:number,change:Omit<SourceFilterChange,'position'>,childPosition?:number)=>{
   setFilterChanges(current=>{const next={...current};const root=next[rootPosition]||{position:rootPosition};
     next[rootPosition]=childPosition===undefined?{...root,...change,position:rootPosition}:{...root,position:rootPosition,groupChange:{position:childPosition,...change}};
     return next})
 };
 const renderSourceFilter=(filter:SuwayomiSourceFilter,position:number,groupPosition?:number):ReactNode=>{
   const active=groupPosition===undefined?filterChanges[position]:(filterChanges[groupPosition]?.groupChange?.position===position?filterChanges[groupPosition]?.groupChange:undefined);
   const id=(groupPosition===undefined?'filter-':'group-filter-')+String(groupPosition??'')+'-'+position;
   const update=(change:Omit<SourceFilterChange,'position'>)=>updateSourceFilter(groupPosition??position,change,groupPosition===undefined?undefined:position);
   if(filter.__typename==='HeaderFilter')return filter.name?<p key={id} className="text-xs leading-relaxed text-zinc-400">{filter.name}</p>:null;
   if(filter.__typename==='SeparatorFilter')return <hr key={id} className="border-white/10"/>;
   if(filter.__typename==='GroupFilter')return <details key={id} className="or-source-filter-group border border-white/10 px-3 py-2"><summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">{filter.name}</summary><div className="grid gap-3 pb-2">{(filter.filters||[]).map((child,index)=>renderSourceFilter(child,index,position))}</div></details>;
   if(filter.__typename==='SelectFilter'||filter.__typename==='SortFilter'){
     const values=filter.values||[];const currentIndex=filter.__typename==='SelectFilter'?(active?.selectState??filter.selectDefault??0):(active?.sortState?.index??filter.sortDefault?.index??0);
     return <label key={id} className="grid min-w-0 gap-1 text-xs text-zinc-400">{filter.name}<span className="flex items-center gap-2"><select value={currentIndex} onChange={event=>{const index=Number(event.target.value);if(filter.__typename==='SortFilter')update({sortState:{ascending:active?.sortState?.ascending??filter.sortDefault?.ascending??true,index}});else update({selectState:index})}} className="min-h-11 w-full min-w-0 bg-[#202022] px-3 text-sm text-white">{values.map((value,index)=><option key={index} value={index}>{value}</option>)}</select>{filter.__typename==='SortFilter'&&<button type="button" aria-label="Cambiar orden ascendente/descendente" onClick={()=>update({sortState:{ascending:!(active?.sortState?.ascending??filter.sortDefault?.ascending??true),index:currentIndex}})} className="min-h-11 min-w-11 border border-white/10">{(active?.sortState?.ascending??filter.sortDefault?.ascending??true)?'↑':'↓'}</button>}</span></label>
   }
   if(filter.__typename==='TextFilter')return <label key={id} className="grid gap-1 text-xs text-zinc-400">{filter.name}<input value={active?.textState??filter.textDefault??''} onChange={event=>update({textState:event.target.value.slice(0,200)})} maxLength={200} className="min-h-11 bg-[#202022] px-3 text-sm text-white"/></label>;
   if(filter.__typename==='CheckBoxFilter')return <label key={id} className="flex min-h-11 items-center gap-3 text-sm text-zinc-200"><input type="checkbox" checked={active?.checkBoxState??filter.checkboxDefault??false} onChange={event=>update({checkBoxState:event.target.checked})} className="size-5 accent-red-500"/>{filter.name}</label>;
   if(filter.__typename==='TriStateFilter')return <div key={id} className="grid gap-2"><span className="text-sm text-zinc-200">{filter.name}</span><div className="grid grid-cols-3 gap-1">{(['IGNORE','INCLUDE','EXCLUDE'] as const).map(value=><button type="button" key={value} aria-pressed={(active?.triState??filter.triDefault??'IGNORE')===value} onClick={()=>update({triState:value})} className={'min-h-10 border px-2 text-xs '+((active?.triState??filter.triDefault??'IGNORE')===value?'border-red-500 bg-red-500/15 text-white':'border-white/10 text-zinc-400')}>{value==='IGNORE'?(es?'Cualquiera':'Any'):value==='INCLUDE'?(es?'Incluir':'Include'):(es?'Excluir':'Exclude')}</button>)}</div></div>;
   return null
 };
 useEffect(()=>{if((mode==='explore'||mode==='featured')&&ready&&sourceId&&exploreTab!=='sources')void browse('POPULAR',1,'')},[ready,sourceId,mode]);
 const detailRequest=useRef(0);
 async function openManga(item:Row){
 const request=++detailRequest.current;
 window.scrollTo({top:0,behavior:'instant'});
 document.querySelector('.or-content')?.scrollTo(0,0);
 setExplicitSort(false);setOrder(false);setLimit(40);setMenu('');setDetails(false);setBatch('');setFilter('Todos');setSelectedChapterIds(new Set());setSelectionMode(false);const source=String(item.sourceId||sourceId);const metaKey='detail:'+sourceScope+':'+item.id
 const last=recent.find(x=>x.id===item.id)?.lastReadChapter||item.lastReadChapter
 setManga({...item,sourceId:source,lastReadChapter:last});setNotice('')
 let fetched=false
 void cached<Row>(metaKey).then(meta=>{
  if(meta&&!fetched&&request===detailRequest.current)setManga(m=>m?{...meta,...m}:m)
 })
 setChapters(asRows(item.chapters));setBusy(true);setError('');setExpandedDescription(false);try{const result=await loadWork(client,Number(item.id));if(request!==detailRequest.current)return;const data=result.fetchMangaAndChapters;fetched=true
 const {title,author,artist,genre,description,thumbnailUrl}=data.manga
 void remember(metaKey,{title,author,artist,genre,description,thumbnailUrl})
 if(Boolean(data.manga?.inLibrary)&&categories.length===0){void client.categories().then(categoryData=>setCategories(asRows(categoryData.categories?.nodes).map(x=>({id:String(x.id),name:String(x.name||''),isDefaultCategory:Boolean(x.isDefaultCategory)})))).catch(()=>undefined)}setManga(current=>current&&String(current.id)===String(item.id)?{...current,...data.manga,sourceId:source,...((last as Row|undefined)?.borrowed?{lastReadChapter:last}:{})}:current);if(!adoptLoans(server.url,[{...data.manga,id:item.id,sourceId:source}])&&loanOf(server.url,item.id)?.fill&&!sharedLoan(data.manga))void shareLoan(client,server.url,item.id);const own=asRows(data.chapters);setChapters(own);const all=await fillIn(own,Number(item.id));if(all!==own&&request===detailRequest.current)setChapters(all)}catch(e){if(request!==detailRequest.current)return;setError(e instanceof Error?e.message:(es?'No se pudieron cargar los capítulos':'Could not load chapters'))}finally{if(request===detailRequest.current)setBusy(false)}}
 const autoOpened=useRef('');useEffect(()=>{const linked=new URLSearchParams(location.search).get('chapterId');if(mode==='home'&&ready&&linked&&!autoOpened.current){const asked=new URLSearchParams(location.search);autoOpened.current=linked;history.replaceState(history.state,'','/');void openLinked({id:Number(asked.get('mangaId')),sourceId:asked.get('sourceId')||'',title:''},linked);return}const requestedManga=new URLSearchParams(location.search).get('mangaId'),requestedSource=new URLSearchParams(location.search).get('sourceId');if(mode!=='explore'||!ready||!requestedManga||!requestedSource||requestedSource!==sourceId)return;const key=`${server.url}:${requestedSource}:${requestedManga}`;if(autoOpened.current===key)return;autoOpened.current=key;void openManga({id:Number(requestedManga),sourceId:requestedSource,title:''})},[mode,ready,sourceId,server.url,manga]);
 async function toggleLibrary(){if(!manga)return;const inLibrary=Boolean(manga.inLibrary);setBusy(true);setLibraryBusy(true);setError('');try{await client.updateLibrary(Number(manga.id),!inLibrary);setManga({...manga,inLibrary:!inLibrary});setNotice(es?(!inLibrary?'Añadido a tu biblioteca':'Quitado de tu biblioteca'):(!inLibrary?'Added to your library':'Removed from your library'));if((mode==='library'||mode==='home')&&inLibrary)setItems(items.filter(x=>Number(x.id)!==Number(manga.id)))}catch(e){setError(e instanceof Error?e.message:(es?'No se pudo actualizar la biblioteca':'Could not update library'))}finally{setBusy(false);setLibraryBusy(false)}}
 async function updateChapterState(item:Row,patch:{isRead?:boolean;isBookmarked?:boolean}){const id=Number(item.id);if(!Number.isSafeInteger(id)||id<=0)return;setBusy(true);setError('');try{await client.action('chapters.update',{ids:[id],patch});if(patch.isRead&&manga)void client.trackRead(Number(manga.id));setChapters(current=>current.map(ch=>Number(ch.id)===id?{...ch,...patch}:ch));setNotice(es?'Capítulo actualizado':'Chapter updated');return true}catch(e){setError(e instanceof Error?e.message:(es?'No se pudo actualizar el capítulo':'Could not update chapter'))}finally{setBusy(false)}}
 async function bulkUpdateChapterRead(isRead:boolean){const ids=Array.from(selectedChapterIds).map(Number).filter(id=>Number.isSafeInteger(id)&&id>0).slice(0,500);if(!ids.length)return;setBusy(true);setError('');try{await client.action('chapters.update',{ids,patch:{isRead}});if(isRead&&manga)void client.trackRead(Number(manga.id));const selected=new Set(ids.map(String));setChapters(current=>current.map(ch=>selected.has(String(ch.id))?{...ch,isRead}:ch));setSelectedChapterIds(new Set());setSelectionMode(false);setNotice(es?`${ids.length} capítulos actualizados en Suwayomi.`:`${ids.length} chapters updated in Suwayomi.`)}catch(e){setError(e instanceof Error?e.message:(es?'No se pudieron actualizar los capítulos':'Could not update chapters'))}finally{setBusy(false)}}
 async function enqueueServerDownload(item:Row){const id=Number(item.id);if(!Number.isSafeInteger(id)||id<=0||item.isDownloaded)return;setBusy(true);setError('');try{await client.action('downloads.enqueue',{ids:[id]});setChapters(current=>current.map(ch=>Number(ch.id)===id?{...ch,serverQueued:true}:ch));setNotice(es?'Añadido a la cola de Suwayomi. Esta copia permanece en el servidor.':'Added to Suwayomi queue. This copy stays on the server.')}catch(e){setError(e instanceof Error?e.message:(es?'No se pudo poner en cola':'Could not queue chapter'))}finally{setBusy(false)}}
 const prepared=useRef<{id:unknown;result:Awaited<ReturnType<typeof client.chapterPages>>}|null>(null)
 async function prefetch(id:string,signal:AbortSignal){
  try{
   const result=await client.chapterPages(Number(id))
   if(signal.aborted)return
   prepared.current={id:Number(id),result}
   const path=result.fetchChapterPages.pages[0]
   if(path)await client.image(path,signal)
  }catch{/* Open normally on demand. */}
 }
 const visible=useRef<{id:number;page:number;done:boolean;work?:number;number?:number}|null>(null)
 const prefix='ohara.reader.pending.'+sourceScope+'.'
 function readPending(id:number):typeof visible.current{
  try{return JSON.parse(localStorage.getItem(prefix+id)||'null')}catch{return null}
 }
 const writes=useRef(Promise.resolve())
 const tracked=useRef(new Set<number>())
 function send(id:number){
  writes.current=writes.current.then(async()=>{
   const value=readPending(id)
   if(!value||!navigator.onLine)return
   await client.saveProgress(id,value.page,value.done)
   if(value.done&&value.work&&!tracked.current.has(id)){tracked.current.add(id);void client.trackRead(value.work,value.number)}
   if(localStorage.getItem(prefix+id)===JSON.stringify(value))localStorage.removeItem(prefix+id)
  }).catch(()=>setNotice(tr('Progreso pendiente de sincronización.','Progress waiting to sync.')))
 }
 useEffect(()=>{
  const retry=()=>{if(ready&&navigator.onLine)for(const key of Object.keys(localStorage))if(key.startsWith(prefix))send(Number(key.slice(prefix.length)))}
  retry()
  window.addEventListener('online',retry)
  const timer=setInterval(retry,45000)
  return()=>{clearInterval(timer);window.removeEventListener('online',retry)}
 },[prefix,ready])
 const directResume=useRef(false)
 // A chapter its own source cannot serve is looked up in the others; only its pages are borrowed,
 // so progress, library and the next chapter stay with the original work.
 const [rescue,setRescue]=useState<{item:Row;edge?:ChapterEdge;status:'searching'|'none'|'found';hit?:Rescued}|null>(null)
 const [via,setVia]=useState('')
 const rescueRun=useRef<AbortController|null>(null)
 useEffect(()=>()=>rescueRun.current?.abort(),[])
 function stopRescue(){rescueRun.current?.abort();rescueRun.current=null;setRescue(null)}
 function startRescue(item:Row,edge:ChapterEdge|undefined,work:Row|null,skip?:string){
  stopRescue()
  if(!work?.title||item.chapterNumber==null||!(Number(item.chapterNumber)>=0))return
  const run=new AbortController();rescueRun.current=run
  rescueWork.current=work
  setRescue({item,edge,status:'searching'})
  void findElsewhere(client,server.url,{title:String(work.title),number:Number(item.chapterNumber),sourceId:String(work.sourceId||sourceId),skip},run.signal).catch(()=>null).then(hit=>{
   if(!run.signal.aborted)setRescue({item,edge,status:hit?'found':'none',hit:hit||undefined})
  })
 }
 const rescueWork=useRef<Row|null>(null)
 function readRescued(){
  if(!rescue?.hit)return
  const old=rescueWork.current&&loanOf(server.url,rescueWork.current.id)
  // A copy that completes the list stays; any other is replaced by the one that just worked.
  if(rescueWork.current&&!old?.fill)saveLoan(server.url,rescueWork.current,{mangaId:rescue.hit.mangaId,sourceId:rescue.hit.sourceId,source:rescue.hit.source,failures:[...(old?.failures||[]),Date.now()].slice(-4)})
  flush();const {item,edge,hit}=rescue,at=chapter?.id===item.id?pageIndex:undefined
  stopRescue();setError('');setVia(hit.source);showPages(item,hit.pages,edge,at)
 }
 // The source listed the pages but does not serve them: same answer as for a chapter that does not open.
 const switching=useRef('')
 async function pagesBroken(){
  if(!chapter||!manga||!navigator.onLine||pages[pageIndex]?.startsWith(SAVED)||rescue?.item.id===chapter.id)return
  const item=chapter,work=manga,at=pageIndex,from=via,turn=String(item.id)+':'+from
  if(switching.current===turn)return
  switching.current=turn
  try{
   if(!from)noteFailure(server.url,work)
   const hit=from?null:await fromLoan(item,work)
   if(openNow.current!==turn)return
   if(hit){flush();setVia(hit.source);showPages(item,hit.pages,undefined,at);return}
   startRescue(item,undefined,work,from||undefined)
  }finally{switching.current=''}
 }
 const openNow=useRef('')
 openNow.current=chapter?String(chapter.id)+':'+via:''
 function showPages(item:Row,paths:string[],edge?:ChapterEdge,at?:number){
  visible.current=null
  // Reading on from the previous chapter: a finished one starts over instead of showing its last page.
  const saved=Number(readPending(Number(item.id))?.page??startPage(item))
  const resume=at!==undefined?at:edge==='end'?paths.length-1:item.isRead&&(edge==='start'||saved>=paths.length-1)?0:saved
  setPages(paths);setChapter(item);setPageIndex(Math.min(paths.length-1,Math.max(0,Number(resume))))
 }
 /** The copy that already worked for this work, without asking again. */
 async function fromLoan(item:Row,work:Row|null):Promise<Rescued|null>{
  const loan=work&&loanOf(server.url,work.id),number=Number(item.chapterNumber)
  if(!loan||item.borrowed||item.chapterNumber==null||!(number>=0))return null
  return chapterFrom(client,loan,number,new AbortController().signal).catch(()=>null)
 }
 async function savedPages(item:Row,work:Row|null):Promise<string[]>{
  const owner=offlineOwner||ensureOfflineOwner()
  if(!owner||!work)return[]
  const mine=(await listOfflineChapters(owner).catch(()=>[])).filter(c=>c.status==='complete'&&c.serverId===server.url&&c.workId===String(work.id||''))
  const saved=matchSaved(mine,[{id:String(item.id),number:item.chapterNumber==null?undefined:Number(item.chapterNumber)}]).get(String(item.id))
  return saved?saved.pages.map((_,index)=>SAVED+index+':'+saved.id):[]
 }
 function loadPage(path:string,signal?:AbortSignal){
  if(!path.startsWith(SAVED))return client.image(path,signal)
  const [index,...id]=path.slice(SAVED.length).split(':')
  return loadOfflinePage(id.join(':'),Number(index),offlineOwner||ensureOfflineOwner())
 }
 async function openChapter(item:Row,direct=false,edge?:ChapterEdge,work:Row|null=manga):Promise<string|void>{
  directResume.current=direct
  stopRescue();setBusy(true);setOpeningChapterId(String(item.id));setError('');setNotice('')
  setOfflineOwner(current=>current||ensureOfflineOwner())
  try{
   const local=await savedPages(item,work)
   if(local.length){setVia('');showPages(item,local,edge);return}
   if(work&&goesFirst(loanOf(server.url,work.id))){
    const hit=await fromLoan(item,work)
    if(hit){setVia(hit.source);showPages(item,hit.pages,edge);return}
   }
   const result=prepared.current&&prepared.current.id===item.id?prepared.current.result:await client.chapterPages(Number(item.id))
   const raw=result.fetchChapterPages?.pages
   const paths=Array.isArray(raw)?raw.filter((path):path is string=>typeof path==='string'&&path.length>0):[]
   if(!paths.length)throw new Error(tr('La fuente no devolvió páginas para este capítulo. Puede tardar o no estar disponible.','The source returned no pages for this chapter. It may still be loading or unavailable.'))
   setVia(String(item.borrowed||''));showPages(item,paths,edge)
  }catch(e){
   const problem=!navigator.onLine?tr('Este capítulo no está descargado. Conéctate para cargarlo o ábrelo desde Descargas.','This chapter is not downloaded. Connect to load it or open it from Downloads.'):e instanceof Error?e.message:tr('No se pudo abrir el capítulo','Could not open chapter')
   if(isSourceFault(problem)){
    if(work)noteFailure(server.url,work)
    const hit=await fromLoan(item,work)
    if(hit){setVia(hit.source);showPages(item,hit.pages,edge);return}
    startRescue(item,edge,work)
   }
   setError(problem)
   return problem
  }finally{setBusy(false);setOpeningChapterId('')}
 }
 // Once the chapter is open and its pages are on the way, save the next ones and drop the finished ones.
 const chaptersNow=useRef(chapters);chaptersNow.current=chapters
 useEffect(()=>{
  if(!chapter||!manga?.inLibrary||incognito())return
  const work={id:String(manga.id),sourceId:String(manga.sourceId||sourceId),title:String(manga.title||'')},current=String(chapter.id)
  const timer=setTimeout(()=>{const rows=chaptersNow.current;void keepAhead(client,server.url,work,rows.map(c=>({id:String(c.id),isRead:Boolean(c.isRead),number:Number(c.chapterNumber),title:chapterText(c),pageCount:Number(c.pageCount)||0})),chapterOptions(rows),current).catch(()=>undefined)},4000)
  return()=>clearTimeout(timer)
 },[chapter?.id,manga?.id,manga?.inLibrary])
 const saveTimer=useRef(0)
 function flush(){
  clearTimeout(saveTimer.current)
  if(visible.current)send(visible.current.id)
 }
 function record(pageIndex:number,done:boolean){
  if(!chapter||!manga||incognito())return
  const value={id:Number(chapter.id),work:Number(manga.id),...(chapter.borrowed?{number:Number(chapter.chapterNumber)}:{}),page:pageIndex,done:Boolean(chapter.isRead)||done||Boolean(visible.current?.done)||Boolean(readPending(Number(chapter.id))?.done)}
  if(!visible.current&&pageIndex===Number(chapter.lastPageRead)&&value.done===Boolean(chapter.isRead)&&chapter.lastReadAt){visible.current=value;return}
  if(visible.current?.page===pageIndex&&visible.current.done===value.done)return
  visible.current=value
  try{localStorage.setItem(prefix+value.id,JSON.stringify(value))}catch{void client.saveProgress(value.id,pageIndex,value.done).catch(()=>setNotice(tr('Error al guardar','Could not save')))}
  clearTimeout(saveTimer.current)
  saveTimer.current=window.setTimeout(flush,350)
  lastActivity.current++
  const updated={...chapter,lastPageRead:pageIndex,pageCount:pages.length,isRead:value.done,lastReadAt:Date.now()}
  const {id,title,sourceId:origin,thumbnailUrl,inLibrary,source,categories:cats}=manga
  storeRecent([{id,title,sourceId:origin,thumbnailUrl,inLibrary,source,categories:cats,lastReadChapter:updated},...recent.filter(x=>x.id!==id)])
  setManga(m=>m&&m.id===id?{...m,lastReadChapter:updated}:m)
  setChapters(old=>old.map(c=>c.id===chapter.id?updated:c))
 }
 useEffect(()=>{
  const hide=()=>{if(document.hidden)flush()}
  document.addEventListener('visibilitychange',hide)
  window.addEventListener('pagehide',flush)
  return()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',flush);flush()}
 },[])
 async function continueReading(item:Row,last:Row){
  void openManga(item)
  let target=last
  if(last.isRead)try{target=continueFrom(await fillIn(asRows((await loadWork(client,Number(item.id))).fetchMangaAndChapters.chapters),Number(item.id)),last)||last}catch{/* Open the finished chapter. */}
  await openChapter(target,true,undefined,item)
 }
 // Opened from the home screen widget.
 async function openLinked(item:Row,chapterId:string){
  void openManga(item)
  try{
   const rows=await fillIn(asRows((await loadWork(client,Number(item.id))).fetchMangaAndChapters.chapters),Number(item.id))
   const target=rows.find(c=>String(c.id)===chapterId)
   if(target)await openChapter(target,true,undefined,item)
  }catch{/* The work page already shows the problem. */}
 }
 const workOpen=Boolean(manga)&&!chapter
 useEffect(()=>{
  // Back closes the work instead of leaving the page under it.
  if(!workOpen){if(!manga&&location.hash==='#ohara-work')history.back();return}
  if(location.hash!=='#ohara-work')history.pushState({oharaWork:true},'','#ohara-work')
  const leave=()=>{if(location.hash==='#ohara-work'||location.hash==='#ohara-reader')return;detailRequest.current++;stopRescue();setError('');setBusy(false);setMenu('');setManga(null)}
  window.addEventListener('popstate',leave)
  return()=>window.removeEventListener('popstate',leave)
 },[workOpen,!manga]);
 const closeReader=()=>{flush();stopRescue();setError('');if(directResume.current){detailRequest.current++;setBusy(false);setManga(null)}setChapter(null);setPages([]);setPageIndex(0)};
 useEffect(()=>{if(!chapter||!pages.length||!offlineOwner||!manga)return;let active=true;const id=chapterKey({ownerId:offlineOwner,provider:"suwayomi",serverId:server.url,sourceId:String(manga.sourceId||sourceId),workId:String(manga.id||""),chapterId:String(chapter.id)});void reconcileSuwayomiOfflineProgress(offlineOwner,id,server,client).then(result=>{if(!active)return;if(result==="conflict")setNotice(es?"Suwayomi tiene un avance más reciente; se conserva el cambio offline pendiente.":"Suwayomi has a newer position; the offline change remains pending.");else if(result==="pending")setNotice(es?"El avance aún no se confirma y permanece pendiente.":"Progress is not confirmed yet and remains pending.")}).catch(()=>{if(active)setNotice(es?"No se pudo confirmar el progreso; sigue pendiente para reintentar.":"Progress could not be confirmed and remains pending for retry.")});return()=>{active=false}},[chapter,pages.length,offlineOwner,manga,server,sourceId,client,es]);


 const readerOptions=useMemo(()=>chapterOptions(chapters),[chapters])
 const currentChapter=continueFrom(chapters,manga?.lastReadChapter as Row|undefined)||chapters.find(c=>c.id===(manga?.firstUnreadChapter as Row)?.id)||[...chapters].sort((a,b)=>Number(a.chapterNumber)-Number(b.chapterNumber)).find(c=>!c.isRead)||chapters.at(-1)
 const unreadLeft=chapters.filter(c=>!c.isRead).length
 const selectedSource=sources.find(s=>s.id===sourceId);
 const hiddenNote=hiddenSources>0&&<div className="source-hidden"><p>{es?`${hiddenSources} ${hiddenSources===1?'fuente instalada está oculta':'fuentes instaladas están ocultas'} porque su repositorio indica contenido para adultos.`:`${hiddenSources} installed ${hiddenSources===1?'source is':'sources are'} hidden because the repository marks adult content.`}</p><Button variant="secondary" size="md" onClick={()=>{localStorage.setItem('ohara.preference.adult','1');refreshSources(v=>v+1)}}>{tr('Mostrarlas','Show them')}</Button></div>;
 const rescueNote=rescue&&<ChapterRescue state={rescue.status==='found'?{chapter:chapterText(rescue.item),status:'found',source:rescue.hit!.source}:{chapter:chapterText(rescue.item),status:rescue.status}} onRead={readRescued}/>;
 if(chapter)return <ReaderShell rescue={rescueNote} onBroken={()=>void pagesBroken()} via={via} onVisible={record} prefetch={prefetch} chapterNumber={chapter.chapterNumber==null?undefined:String(chapter.chapterNumber)} favorite={Boolean(chapter.isBookmarked??chapters.find(c=>c.id===chapter.id)?.isBookmarked)} onFavorite={()=>{const patch={isBookmarked:!(chapter.isBookmarked??chapters.find(c=>c.id===chapter.id)?.isBookmarked)};setChapter({...chapter,...patch});void updateChapterState(chapter,patch).then(ok=>{if(!ok)setChapter(c=>c?.id===chapter.id?chapter:c)})}} workKey={`suwayomi:${server.url}:${String(manga?.id||chapter.id)}`} title={String(chapter.name||`Chapter ${chapter.chapterNumber||''}`)} pageIndex={pageIndex} pageCount={pages.length} chapterOptions={readerOptions} chapterId={String(chapter.id)} onChapterSelect={(id,edge)=>{const target=chapters.find(item=>String(item.id)===id);if(target){flush();return openChapter(target,directResume.current,edge)}}} loadPage={(index,signal)=>loadPage(pages[index],signal)} offlineIdentity={offlineOwner?{ownerId:offlineOwner,provider:"suwayomi",serverId:server.url,sourceId:String(manga?.sourceId||sourceId),workId:String(manga?.id||""),chapterId:String(chapter.id)}:undefined} onPageChange={setPageIndex} onClose={closeReader}/>
 return <div className="min-h-screen bg-black text-white"><DesktopRail section={navSection|| (mode==='updates'?'updates':mode==='featured'||mode==='explore'?'explore':'home')}/><MobileNavigation section={navSection|| (mode==='updates'?'updates':mode==='featured'||mode==='explore'?'explore':'home')}/>
 <main className={"or-content or-suwayomi-page or-suwayomi-page--"+mode+" w-full px-4 pb-10 py-7 sm:px-7 sm:py-9 lg:px-10"+(!manga?" or-suwayomi-page--catalog":"")}>{chapter===null&&manga&&<><section className="work-hero">
 <SuwayomiImage client={client} path={imagePath(manga.thumbnailUrl,server.url)} alt="" className="work-banner"/>
 <button className="work-back" aria-label={tr('Atrás','Back')} onClick={()=>{detailRequest.current++;stopRescue();setError('');setBusy(false);setMenu('');setManga(null)}}><ArrowLeft size={19}/></button>
 <div className="work-meta">
 <SuwayomiImage client={client} path={imagePath(manga.thumbnailUrl,server.url)} alt={String(manga.title)} className="work-cover"/>
 <div>
 <div className="work-source">{String((manga.source as Row)?.name||sources.find(x=>String(x.id)===String(manga.sourceId))?.name||'Suwayomi')}</div>
 <h1>{String(manga.title)}</h1>
 {statusText(manga.status)&&<small>{statusText(manga.status)}</small>}
 {Boolean(manga.description)&&<p className={expandedDescription?'':'line-clamp-3'}>{String(manga.description).trim()}</p>}
 {String(manga.description||'').length>72&&<button className="more-copy" aria-expanded={expandedDescription} onClick={()=>setExpandedDescription(v=>!v)}>{expandedDescription?tr('Ver menos','Show less'):tr('Ver más ›','More ›')}</button>}
 <div className="work-tags">{genreNames(manga.genre).slice(0,4).map(g=><span key={g}>{g}</span>)}</div>
 </div></div>
 <div className="work-actions">
 <button disabled={!currentChapter||busy} onClick={()=>currentChapter&&void openChapter(currentChapter)}><Play size={18} fill="currentColor"/><span>{currentChapter?.isRead?tr('Al día · Releer','Up to date · Read again'):manga.lastReadChapter?tr('Continuar leyendo','Continue reading'):tr('Leer','Read')}{currentChapter&&<small>{chapterText(currentChapter)}{currentChapter.isRead&&unreadLeft>0?tr(` · ${unreadLeft} sin leer`,` · ${unreadLeft} unread`):''}</small>}</span></button>
 <button disabled={libraryBusy} aria-expanded={menu==='library'} onClick={()=>manga.inLibrary?setMenu(menu==='library'?'':'library'):void toggleLibrary()}><Library size={19}/>{tr('Biblioteca','Library')}</button>
 <button aria-pressed={isFavorite(manga)} disabled={busy} onClick={()=>void toggleFavorite(manga)}><Heart size={19} fill={isFavorite(manga)?'currentColor':'none'}/>{tr('Favorito','Favorite')}</button>
 </div>
 {Boolean(manga.inLibrary)&&<a className="inline-flex min-h-12 items-center text-sm font-semibold text-red-300" href={`/?view=search&q=${encodeURIComponent(String(manga.title||''))}&from=${manga.id}`}>{es?'Cambiar de fuente':'Switch source'}</a>}
 {notice&&<p role="status">{notice}</p>}
 {error&&<div role="alert" className="work-error"><p>{error}</p>{rescueNote}</div>}</section>
 {menu==='library'&&Boolean(manga.inLibrary)&&<section className="work-categories"><strong>{tr('Categorías','Categories')}</strong><div className="grid gap-1 border-t border-white/10 pt-2">{categories.map(category=>{const assigned=asRows((manga.categories as Row|undefined)?.nodes).some(c=>String(c.id)===category.id);return <label key={category.id} className="flex min-h-11 items-center gap-3 text-sm text-zinc-200"><input type="checkbox" checked={assigned} disabled={busy} onChange={async event=>{const add=event.target.checked;setBusy(true);try{await client.action('manga.categories',{id:Number(manga.id),patch:add?{addToCategories:[Number(category.id)]}:{removeFromCategories:[Number(category.id)]}});setManga(current=>current?{...current,categories:{nodes:add?[...asRows((current.categories as Row|undefined)?.nodes),{id:Number(category.id),name:category.name}]:asRows((current.categories as Row|undefined)?.nodes).filter(c=>String(c.id)!==category.id)}}:current)}catch(e){setError(e instanceof Error?e.message:'Could not update category')}finally{setBusy(false)}}} className="size-5 accent-red-500"/>{category.name}</label>})}</div><button onClick={()=>{if(confirm(tr('¿Retirar esta obra de la biblioteca?','Remove this title from your library?'))){setMenu('');void toggleLibrary()}}}>{tr('Retirar de biblioteca','Remove from library')}</button></section>}
 <nav className="work-tabs"><button aria-pressed={!details} onClick={()=>setDetails(false)}><BookOpen size={17}/>{tr('Capítulos','Chapters')}</button><button aria-pressed={details&&!similar} onClick={()=>{setDetails(true);setSimilar(false)}}><Info size={17}/>{tr('Detalles','Details')}</button><button aria-pressed={details&&similar} onClick={()=>{setDetails(true);setSimilar(true)}}><Sparkles size={17}/>{tr('Parecidos','Similar')}</button></nav>
 {details&&similar?<SimilarWorks title={String(manga.title||'')}/>:details?<><TrackPanel key={String(manga.id)} client={client} mangaId={Number(manga.id)} title={String(manga.title||'')}/><article className="my-4"><h2>{[authors(manga),statusText(manga.status)].filter(Boolean).join(' · ')}</h2><p>{String(manga.description||'')}</p><p>{genreNames(manga.genre).join(' · ')}</p></article></>:
 <section className="or-online-chapters work-list"><header className="chapter-tools"><strong>{chapters.length} {tr('capítulos','chapters')}</strong>
 <button disabled={!chapters.length} aria-label={tr('Descargar','Download')} onClick={()=>setMenu(menu==='download'?'':'download')}><Download/></button>
 <button aria-label={tr('Ordenar y filtrar','Sort and filter')} onClick={()=>setMenu(menu==='sort'?'':'sort')}><SlidersHorizontal/></button>
 {(menu==='download'||menu==='sort')&&<button className="sheet-dismiss" aria-label={tr('Cerrar panel','Close panel')} onClick={()=>setMenu('')}/>}
 {menu==='download'&&<div><header>{tr('Descargar','Download')}<button aria-label={tr('Cerrar','Close')} onClick={()=>setMenu('')}>×</button></header><button onClick={()=>{setBatch('one');setMenu('')}}>{tr('Descargar capítulo','Download chapter')}</button><button onClick={()=>{setBatch('all');setMenu('')}}>{tr('Descargar todos','Download all')}</button></div>}
 {menu==='sort'&&<div><header>{tr('Ordenar y filtrar','Sort and filter')}<button aria-label={tr('Cerrar','Close')} onClick={()=>setMenu('')}>×</button></header><section>{['Más recientes','Más antiguos'].map((v,i)=><button key={v} aria-pressed={order===Boolean(i)} onClick={()=>{setOrder(Boolean(i));setExplicitSort(true)}}>{tr(v,i?'Oldest':'Newest')}</button>)}</section>{['Todos','No leídos','Leídos','Descargados'].map(v=><button key={v} aria-pressed={filter===v} onClick={()=>{setFilter(v);setLimit(40);setMenu('')}}>{tr(v,({Todos:'All','No leídos':'Unread','Leídos':'Read','Descargados':'Downloaded'} as Record<string,string>)[v])}</button>)}<button type="button" onClick={()=>{setMenu('');setSelectionMode(value=>!value);setSelectedChapterIds(new Set())}} className="min-h-11 px-3 text-sm text-zinc-300 hover:text-white">{selectionMode?(es?'Cancelar':'Cancel'):(es?'Seleccionar':'Select')}</button></div>}</header>{filter==='Todos'&&!busy&&<ChapterGaps key={String(manga.id)} client={client} server={server.url} title={String(manga.title||'')} sourceId={String(manga.sourceId||sourceId)} ranges={missingRanges(chapters)} loan={loanOf(server.url,manga.id)?.fill?loanOf(server.url,manga.id):undefined} onAdd={found=>void addFilling(found)} onRemove={removeFilling}/>}{selectionMode&&chapters.length>0&&<div className="mb-3 flex flex-wrap items-center gap-2 border border-white/10 bg-white/[.025] p-3"><span className="mr-auto text-sm text-zinc-300">{selectedChapterIds.size} {es?'seleccionados':'selected'}</span><button type="button" onClick={()=>setSelectedChapterIds(new Set(chapters.slice(0,500).map(c=>String(c.id))))} disabled={busy||chapters.length===0} className="min-h-11 px-3 text-sm text-zinc-300 disabled:opacity-40">{es?'Seleccionar todos':'Select all'}</button><Button variant="secondary" size="md" disabled={busy||!selectedChapterIds.size} onClick={()=>void bulkUpdateChapterRead(true)}>{es?'Marcar leídos':'Mark read'}</Button><Button variant="ghost" size="md" disabled={busy||!selectedChapterIds.size} onClick={()=>void bulkUpdateChapterRead(false)}>{es?'Marcar sin leer':'Mark unread'}</Button></div>}{busy&&chapters.length===0&&<div role="status" className="mb-4 flex min-h-16 items-center gap-3 border border-white/10 bg-white/[.025] px-4 text-sm text-zinc-300"><LoaderCircle size={18} className="animate-spin text-red-400"/><span>{es?'Cargando capítulos desde la fuente. Algunas extensiones pueden tardar unos segundos…':'Loading chapters from the source. Some extensions may take a few seconds…'}</span></div>}{!busy&&chapters.length===0&&<div className="mb-4 border border-white/10 bg-white/[.025] p-4"><p className="text-sm text-zinc-300">{es?'Esta fuente no devolvió capítulos.':'This source did not return any chapters.'}</p><Button variant="ghost" size="md" disabled={busy} onClick={()=>void openManga(manga)} className="mt-2">{es?'Reintentar':'Retry'}</Button></div>}{batch&&offlineOwner&&chapters.length>0&&<details open className="or-batch-details mb-4"><summary>{es?"Descargar varios capítulos":"Download multiple chapters"}</summary><div className="mt-3"><OfflineChapterBatch key={batch} selectAll={true} provider="suwayomi" serverId={server.url} sourceId={String(manga.sourceId||sourceId)} workId={String(manga.id||'')} ownerId={offlineOwner} chapters={(batch==="one"&&currentChapter?[currentChapter]:chapters).map(c=>({id:String(c.id),title:String(c.name||`Chapter ${c.chapterNumber}`),pageCount:Number(c.pageCount||0)}))} prepare={suwayomiPrepare(client,server.url)} onOpen={id=>{const item=chapters.find(c=>String(c.id)===id);if(item)void openChapter(item)}}/></div></details>}<div className="grid gap-2">{shownChapters.map((c,index)=><div key={String(c.id)} className="chapter-row" data-current={currentChapter?.id===c.id}>{selectionMode&&<input type="checkbox" aria-label={(es?'Seleccionar capítulo ':'Select chapter ')+String(c.name||c.chapterNumber||'')} checked={selectedChapterIds.has(String(c.id))} disabled={busy} onChange={event=>setSelectedChapterIds(current=>{const next=new Set(current);if(event.target.checked){if(next.size<500)next.add(String(c.id))}else next.delete(String(c.id));return next})} className="ml-3 size-5 shrink-0 accent-red-500"/>}<button className="chapter-open" disabled={busy} onClick={()=>void openChapter(c)}>
 <ChapterThumb id={chapterKey({ownerId:offlineOwner,provider:"suwayomi",serverId:server.url,sourceId:String(manga.sourceId||sourceId),workId:String(manga.id),chapterId:String(c.id)})} owner={offlineOwner} client={client} chapterId={Number(c.id)} firstPage={Number(c.pageCount)>0&&Number.isInteger(c.sourceOrder)?'/api/v1/manga/'+Number(c.mangaId||manga.id)+'/chapter/'+Number(c.sourceOrder)+'/page/0':undefined} number={String(c.chapterNumber??index+1)}/>
 <span><strong>{chapterText(c)}{kept.has(String(c.id))&&<em className="chapter-kept"><Check size={12}/>{tr('Guardado','Saved')}</em>}</strong><small>{c.borrowed?String(c.borrowed)+' · ':''}{String(c.name||'').replace(/^(?:#|cap[ií]tulo |cap\. )?\d+(?:\.\d+)?\s*[-:]\s*/i,'')}</small>
 {(startPage(c)>0||c.isRead===true)&&percent(c)!=null&&<span className="reading-meter"><progress max={100} value={percent(c)??0}/>{percent(c)}%</span>}</span>
 {openingChapterId===String(c.id)&&<LoaderCircle className="animate-spin"/>}</button>
 {selectionMode&&<><button type="button" disabled={busy} onClick={()=>void updateChapterState(c,{isRead:!Boolean(c.isRead)})} aria-label={c.isRead?(es?'Marcar como sin leer':'Mark unread'):(es?'Marcar como leído':'Mark read')} title={c.isRead?(es?'Marcar como sin leer':'Mark unread'):(es?'Marcar como leído':'Mark read')} className={'grid min-h-11 min-w-11 shrink-0 place-items-center '+(c.isRead?'text-emerald-300':'text-zinc-500 hover:text-white')}><Check size={17}/></button></>}
 {currentChapter?.id===c.id&&!selectionMode?<button aria-label={tr('Leer capítulo','Read chapter')} className="resume" onClick={()=>void openChapter(c)}><Play size={16} fill="white"/></button>:<button type="button" disabled={busy||Boolean(c.isDownloaded||c.serverQueued)} onClick={()=>void enqueueServerDownload(c)} aria-label={c.isDownloaded||c.serverQueued?(es?'Descargado en Suwayomi':'Downloaded on Suwayomi'):(es?'Descargar en servidor Suwayomi':'Download to Suwayomi server')} title={c.isDownloaded?(es?'En el servidor':'On server'):(es?'Cola de Suwayomi':'Suwayomi queue')} className="grid min-h-11 min-w-11 shrink-0 place-items-center text-zinc-500 hover:text-red-300 disabled:opacity-40"><Download size={17}/></button>}</div>)}</div>{filteredChapters.length>limit&&<button className="w-full py-4" onClick={()=>setLimit(n=>n+40)}>{tr('Mostrar más capítulos','Show more chapters')}</button>}</section>}</>}
 {!manga&&<>
 {mode==='home'&&<UpdateNotice/>}
 {mode==='home'&&<Carousel client={client} url={server.url} open={item=>void openManga(item)} label={tr('Mi biblioteca','My library')} items={hero.map(i=>({...i,note:heroNote(i)}))}/>}


 {['explore','favorites','history'].includes(mode)&&<><h1 className="editorial-title">{tr('Explorar','Explore')}</h1>
 <nav className="explore-switch"><button aria-pressed={mode==='explore'&&exploreTab==='catalog'} onClick={()=>{if(mode==='explore'){setExploreTab('catalog');if(!sourceId)refreshSources(v=>v+1)}else location.assign('/?view=explore')}}><Library/>{tr('Catálogo','Catalog')}</button>
 <a href="/?view=favorites" aria-current={mode==='favorites'}><Heart/>{tr('Favoritos','Favorites')}</a>
 <a href="/?view=history" aria-current={mode==='history'}><Clock3/>{tr('Historial','History')}</a>
 <button aria-pressed={mode==='explore'&&exploreTab==='sources'} onClick={()=>{if(mode==='explore')showSources();else location.assign('/?view=explore&tab=sources')}}><Layers/>{tr('Fuentes','Sources')}</button></nav></>}


 {(mode==='home'||mode==='library')&&ready&&<><GapNotice client={client} server={server.url}/><SourceNotice client={client} server={server.url}/></>}
 {(mode==='home'||mode==='library')&&recent.length>0&&<ContinueRail client={client} url={server.url} works={recent} next={following} onRead={(item,last)=>void continueReading(item,last)} onOpen={item=>void openManga(item)}/>}

 {(mode==='home'||mode==='library')&&ready&&<section className="or-library-section" aria-label={es?'Mi biblioteca':'My library'}>
  <div className="or-library-heading">{mode==='home'&&<a href="/?view=library" className="order-last p-3" aria-label={tr('Abrir biblioteca','Open library')}><ChevronRight/></a>}<h2>{activeCategory==='all'?(es?'Mi biblioteca':'My library'):(categories.find(x=>x.id===activeCategory)?.name||'')}</h2><span className="or-library-count">{visibleItems.length}{libraryTotal>visibleItems.length?' / '+libraryTotal:''}</span><SuwayomiCategoryManager compact client={client} categories={categories} onChanged={async()=>{const result=await client.categories();const next=asRows(result.categories?.nodes).map(x=>({id:String(x.id),name:String(x.name||''),isDefaultCategory:Boolean(x.isDefaultCategory)}));setCategories(next)}}/></div>
  {mode==='library'&&categories.length>0&&<div className="or-library-categories" role="group" aria-label={es?'Categorías de biblioteca':'Library categories'}>
   <button type="button" aria-pressed={activeCategory==='all'} onClick={()=>setActiveCategory('all')} className={'or-filter-chip '+(activeCategory==='all'?'is-active':'')}>{es?'Todo':'All'}</button>{categories.map(category=><button type="button" key={category.id} aria-pressed={activeCategory===category.id} onClick={()=>setActiveCategory(category.id)} className={'or-filter-chip '+(activeCategory===category.id?'is-active':'')}>{category.name}</button>)}
  </div>}
  {mode==='library'&&<form onSubmit={e=>e.preventDefault()} className="or-library-controls">
   <Search size={17} className="or-library-controls__icon" aria-hidden="true"/>
   <input ref={librarySearchRef} value={query} onChange={e=>setQuery(e.target.value)} placeholder={es?'Buscar en mi biblioteca':'Search my library'} aria-label={es?'Buscar en mi biblioteca':'Search my library'}/>
   <label className="sr-only" htmlFor="library-sort">{es?'Ordenar biblioteca':'Sort library'}</label><select id="library-sort" value={sortMode} onChange={e=>setSortMode(e.target.value as typeof sortMode)}><option value="recent">{es?'Recientes':'Recent'}</option><option value="title">{es?'Título':'Title'}</option><option value="unread">{es?'Sin leer (cargados)':'Unread (loaded)'}</option></select>
  </form>}
 {mode==='library'&&<a className="library-gaps" href="/settings/gaps">{tr('Capítulos que faltan','Missing chapters')}<ChevronRight size={17}/></a>}
 {mode==='library'&&repeats&&<a className="library-gaps" href="/settings/repeated">{tr('Obras repetidas','Repeated titles')}<ChevronRight size={17}/></a>}
 {mode==='library'&&<details><summary>{tr('Actualizar biblioteca','Update library')}</summary><SuwayomiUpdateManager client={client} onFinished={()=>void refreshLibraryAfterUpdate()}/></details>}</section>}
 {mode==='featured'&&ready&&sourceList.length>0&&<div className="or-featured-source"><Flame size={16}/><span>{es?'Popular de':'Popular from'}</span><select aria-label={es?'Fuente de destacados':'Featured source'} value={sourceId} onChange={event=>{setItems([]);setFilterChanges({});setSourceId(event.target.value)}}>{sourceList.map(source=><option key={source.id} value={source.id}>{source.displayName||source.name} · {source.lang.toUpperCase()}</option>)}</select></div>}
 {mode==='creators'&&ready&&!creatorFilter&&<section className="or-creators-list"><div className="or-library-heading"><h2>{es?'De tu biblioteca':'From your library'}</h2><span className="or-library-count">{creatorEntries.length}</span></div>{creatorEntries.map(creator=><button type="button" key={creator.name} onClick={()=>setCreatorFilter(creator.name)} className="or-creator-row"><span className="or-creator-mark">{creator.name.slice(0,1).toUpperCase()}</span><span className="or-creator-name">{creator.name}</span><span className="or-creator-count">{creator.count} {es?'series':'series'}</span><ChevronRight size={17}/></button>)}{creatorEntries.length===0&&<p className="or-creator-empty">{es?'Suwayomi no ha devuelto autor o artista en los mangas cargados.':'Suwayomi has not returned author or artist metadata for loaded manga.'}</p>}</section>}
 {mode==='favorites'&&ready&&<section className="or-library-section"><div className="or-library-heading"><h2>{es?'Favoritos':'Favorites'}</h2><span className="or-library-count">{visibleItems.length}</span></div></section>}
 {mode==='history'&&ready&&<section className="or-library-section"><div className="or-library-heading"><h2>{es?'Historial':'History'}</h2><span className="or-library-count">{visibleItems.length}</span><a className="history-stats" href="/settings/stats">{tr('Estadísticas','Statistics')}</a></div></section>}



 {mode==='explore'&&exploreTab==='sources'&&<SuwayomiExtensionsSettings onExplore={selectSource} onChanged={()=>{setSourceId('');setSources([])}}/>}
 {mode==='explore'&&exploreTab==='picker'&&ready&&<section className="or-source-directory"><nav className="source-directory-actions"><button onClick={()=>setExploreTab('catalog')}>← {tr('Catálogo','Catalog')}</button><button onClick={showSources}>{tr('Instalar más fuentes','Install more sources')}</button></nav>
   <div className="mb-5 flex flex-wrap items-center gap-3"><label className="flex min-h-12 min-w-0 flex-1 items-center gap-3 border-b border-white/20"><Search size={18} className="shrink-0 text-zinc-400"/><span className="sr-only">{es?'Buscar fuentes':'Search sources'}</span><input value={sourceSearch} onChange={e=>setSourceSearch(e.target.value)} placeholder={es?'Buscar fuente':'Search sources'} className="w-full bg-transparent py-3 text-base outline-none placeholder:text-zinc-500"/></label><select aria-label={es?'Filtrar fuentes por idioma':'Filter sources by language'} value={language} onChange={e=>setLanguage(e.target.value)} className="min-h-11 max-w-36 bg-[#202022] px-3 text-sm text-zinc-200"><option value="all">{es?'Todos los idiomas':'All languages'}</option>{Array.from(new Set(sources.map(x=>x.lang))).sort().map(v=><option key={v} value={v}>{languageName(v,locale)}</option>)}</select></div>







    {sourceGroups.map(([lang,group])=><section key={lang} className="mb-8"><h2 className="or-section-heading flex items-center justify-between"><span>{languageName(lang,locale)}</span><span className="text-xs font-normal text-zinc-500">{group.length}</span></h2><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{group.map(source=><div key={source.id} className="or-source-row flex min-h-[72px] items-center gap-3 border border-white/10 bg-white/[.025] px-3"><button type="button" onClick={()=>selectSource(source.id)} className="flex min-w-0 flex-1 items-center gap-3 py-2 text-left"><SuwayomiImage client={client} path={imagePath(source.iconUrl,server.url)} alt={source.displayName||source.name} className="size-11 shrink-0 border border-white/10 text-base font-bold text-red-300"/><span className="min-w-0"><span className="block truncate text-base font-semibold">{source.displayName||source.name}</span><span className="mt-1 block text-xs text-zinc-500">{broken[source.id]?(es?'No respondió la última vez':'Did not answer last time'):source.supportsLatest?(es?'Populares y novedades':'Popular and latest'):(es?'Catálogo y búsqueda':'Catalog and search')}</span></span></button><button type="button" onClick={()=>togglePinnedSource(source.id)} aria-pressed={pinnedSources.includes(source.id)} aria-label={pinnedSources.includes(source.id)?(es?'Quitar fuente fijada':'Unpin source'):(es?'Fijar fuente':'Pin source')} className="grid size-11 shrink-0 place-items-center text-xl text-zinc-400 hover:text-red-300">{pinnedSources.includes(source.id)?'★':'☆'}</button></div>)}</div></section>)}
   {hiddenNote}
   {!sourceGroups.length&&<p className="py-12 text-center text-sm text-zinc-500">{es?'No hay fuentes que coincidan.':'No matching sources.'}</p>}


 </section>}
 {mode==='explore'&&exploreTab==='catalog'&&<CatalogBar client={client} sources={quickSources.map(source=>({id:source.id,name:source.displayName||source.name,icon:imagePath(source.iconUrl,server.url),broken:Boolean(broken[source.id])}))} sourceId={sourceId} onSource={selectSource} onAllSources={()=>setExploreTab('picker')} query={query} onQuery={setQuery} onSearch={()=>void browse('SEARCH',1,query)} kind={kind} latest={Boolean(selectedSource?.supportsLatest)} busy={busy} onKind={next=>{setQuery('');void browse(next,1,'')}} genres={genres} genre={genre} onGenre={setGenre} filtersOpen={menu==='filters'} onFilters={sourceFilters.length>0?()=>setMenu(menu==='filters'?'':'filters'):undefined}/>}
 {mode==='explore'&&exploreTab==='catalog'&&ready&&!busy&&!error&&!sourceId&&<div className="source-empty"><p>{tr('Todavía no tienes ninguna fuente para explorar.','You have no sources to browse yet.')}</p>{hiddenNote}<Button variant="primary" size="md" onClick={showSources}>{tr('Instalar fuentes','Install sources')}</Button></div>}
 {mode==='explore'&&exploreTab==='catalog'&&sourceId&&sourceFilters.length>0&&menu==='filters'&&<details open className="or-source-filters mb-5 border border-white/10 bg-white/[.02]"><summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-semibold">{es?'Filtros de esta fuente':'Filters for this source'}</summary><div className="grid gap-4 border-t border-white/10 p-4 sm:grid-cols-2 lg:grid-cols-3">{sourceFilters.map((filter,index)=><div key={index}>{renderSourceFilter(filter,index)}</div>)}</div><div className="flex flex-wrap justify-end gap-2 border-t border-white/10 p-3"><Button variant="ghost" size="md" disabled={!Object.keys(filterChanges).length} onClick={()=>{setFilterChanges({});void browse(kind,1,kind==='SEARCH'?query:'')}}>{es?'Restablecer':'Reset'}</Button><Button variant="primary" size="md" onClick={()=>void browse(kind,1,kind==='SEARCH'?query:'')}>{es?'Aplicar filtros':'Apply filters'}</Button></div></details>}
 {mode==='featured'&&sourceId&&ready&&<div className="or-catalog-actions"><form onSubmit={e=>{e.preventDefault();void browse('SEARCH',1,query)}} className="or-catalog-search"><Search size={18} className="shrink-0 text-zinc-400"/><input autoFocus={location.search.includes("focus=search")} value={query} onChange={e=>setQuery(e.target.value)} placeholder={es?'Buscar manga':'Search manga'} aria-label={es?'Buscar manga en esta fuente':'Search manga in this source'}/><Button type="submit" variant="secondary" size="md">{es?'Buscar':'Search'}</Button></form><div className="or-catalog-tabs"><button aria-pressed={kind==='POPULAR'} onClick={()=>void browse('POPULAR',1,'')} className={'or-filter-chip '+(kind==='POPULAR'?'is-active':'')}>{es?'Populares':'Popular'}</button><button aria-pressed={kind==='LATEST'} disabled={!sourceList.find(s=>s.id===sourceId)?.supportsLatest||!!busy} title={!sourceList.find(s=>s.id===sourceId)?.supportsLatest?(es?'Esta fuente no ofrece novedades':'This source does not support latest updates'):undefined} onClick={()=>void browse('LATEST',1,'')} className={'or-filter-chip '+(kind==='LATEST'?'is-active':'')}>{es?'Novedades':'Latest'}</button></div></div>}

 {mode==='updates'&&ready&&<>
  <Today client={client} url={server.url} open={item=>void openManga(item)}/>

 </>}
 {mode==='featured'&&visibleItems.length>0&&<p className="or-source-order-note">{es?'Orden entregado por la lista de populares de Suwayomi; no representa un ranking global.':'Order is supplied by Suwayomi’s popular list; it is not a global ranking.'}</p>}

 {busy&&<p role="status" aria-live="polite" className="flex items-center gap-2 py-5 text-sm text-zinc-400"><LoaderCircle size={16} className="animate-spin text-red-400"/>{openingChapterId?(es?'Preparando páginas; algunas fuentes tardan unos segundos…':'Preparing pages; some sources take a few seconds…'):(es?'Cargando…':'Loading…')}</p>}{error&&<div role="status" className="my-5 border-l-2 border-red-600 pl-3 text-xs text-red-200">{error}{mode==='explore'&&exploreTab==='catalog'&&ready&&!manga&&sourceId&&<span className="mt-2 flex gap-2"><Button variant="secondary" size="md" onClick={()=>void browse(kind,page)}>{tr('Reintentar','Retry')}</Button><Button variant="ghost" size="md" onClick={()=>setExploreTab('picker')}>{tr('Probar otra fuente','Try another source')}</Button></span>}{!ready&&<ButtonLink href="/settings/servers" variant="ghost" size="sm" className="ml-2 underline">{es?'Abrir Ajustes':'Open Settings'}</ButtonLink>}</div>}{notice&&<p role="status" className="py-2 text-xs text-zinc-500">{notice}</p>}
 {mode==='featured'&&(!busy||Boolean(openingChapterId))&&visibleItems.length>0&&<ol className="or-featured-list">{visibleItems.map((item,index)=><li key={String(item.id)}><span className="or-featured-rank">{index+1}</span><button type="button" onClick={()=>void openManga(item)} className="or-featured-item"><SuwayomiImage client={client} path={imagePath(item.thumbnailUrl,server.url)} alt={String(item.title||'Manga')} className="or-featured-cover"/><span className="or-featured-copy"><strong>{String(item.title||'')}</strong><span>{String(item.author||item.artist||sourceList.find(source=>source.id===String(item.sourceId||sourceId))?.displayName||sourceList.find(source=>source.id===sourceId)?.name||'')}</span>{Number(item.unreadCount)>0&&<small>{String(item.unreadCount)} {es?'capítulos sin leer':'unread chapters'}</small>}</span><ChevronRight size={18}/></button></li>)}</ol>}
 {(mode!=='explore'||exploreTab==='catalog')&&(!busy||Boolean(openingChapterId))&&mode!=='featured'&&visibleItems.length>0&&<div className="or-suwayomi-grid grid grid-cols-2 gap-x-3 gap-y-6 min-[560px]:grid-cols-3 sm:gap-x-5 sm:gap-y-8 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">{visibleItems.map(item=><button key={String(item.id)} onClick={()=>void openManga(item)} className="or-cover-card group text-left"><div className="or-cover-frame relative aspect-[2/3] overflow-hidden bg-[#101216]"><SuwayomiImage client={client} path={imagePath(item.thumbnailUrl,server.url)} alt={String(item.title||'Manga')} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.035]"/>{isFavorite(item)&&<span className="or-card-favorite" aria-label={es?'Favorito':'Favorite'}><Heart size={13} fill="currentColor"/></span>}{Number(item.unreadCount)>0&&<span className="absolute right-2 top-2 min-w-8 border border-white/10 bg-black/85 px-2 py-1 text-center text-xs font-semibold text-white">{String(item.unreadCount)}</span>}</div><span className="or-cover-title mt-3 line-clamp-2 block text-sm font-semibold leading-snug text-zinc-100">{String(item.title||'')}</span>{mode==='history'&&<span className="history-copy">{chapterText(item.lastReadChapter as Row)} · {activityDate(item.lastReadChapter as Row)}{percent(item.lastReadChapter as Row)!=null&&<span className="reading-meter"><progress max={100} value={percent(item.lastReadChapter as Row)??0}/>{percent(item.lastReadChapter as Row)}%</span>}</span>}{mode==='updates'&&Boolean(item.recentChapter)&&<span className="mt-1 block truncate text-xs text-red-300">{String(((item.recentChapter as Row).name)||'')}</span>}</button>)}</div>}{mode!=='updates'&&(mode!=='explore'||(exploreTab==='catalog'&&Boolean(sourceId)&&!error))&&!busy&&ready&&(!items.length||(((mode==='library'||mode==='home'||mode==='favorites'||mode==='history'||(mode==='creators'&&Boolean(creatorFilter)))&&!visibleItems.length)))&&<p className="py-16 text-center text-sm text-zinc-500">{mode==='library'?(es?'No hay mangas en la biblioteca de Suwayomi.':'No manga in the Suwayomi library.'):mode==='favorites'?(es?'Todavía no hay favoritos.':'No favorites yet.'):mode==='history'?(es?'Aún no hay lecturas recientes.':'No recent reading yet.'):mode==='creators'?(es?'No hay series de este creador en los mangas cargados.':'No loaded manga for this creator.'):(es?'No se encontraron mangas en esta página.':'No manga found on this page.')}</p>}
 {(mode==='explore'||mode==='featured')&&sourceId&&(mode!=='explore'||exploreTab==='catalog')&&(hasNext||page>1)&&<div className="flex justify-center gap-3 py-8"><Button variant="ghost" size="sm" disabled={page<=1||busy} onClick={()=>void browse(kind,page-1)}>{es?'Anterior':'Previous'}</Button><span className="py-2 text-xs text-zinc-500">{page}</span><Button variant="ghost" size="sm" disabled={busy||!hasNext} onClick={()=>void browse(kind,page+1)}>{es?'Siguiente':'Next'}</Button></div>}
 {(mode==='home'||mode==='library'||mode==='history'||mode==='favorites'||mode==='creators')&&libraryHasNext&&<div className="flex justify-center py-8"><Button variant="secondary" size="md" disabled={busy} onClick={()=>void loadMoreLibrary()}>{es?'Cargar más':'Load more'}</Button></div>}
 </>}
 </main></div>
}
