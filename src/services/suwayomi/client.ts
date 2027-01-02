import { offSources } from './retired';
import { tr } from '@/i18n';
import { cached as readMedia, remember } from './deviceCache'
import { invoke, isTauri } from "@/services/native";
import { normalizeSuwayomiUrl } from './servers';
import type { SuwayomiServer } from './servers';
export type LibrarySort = 'recent' | 'title' | 'unread';
export type LibraryPageOptions = { categoryId?: number; title?: string; sort?: LibrarySort };
export type SuwayomiConnection = { connected: boolean; serverUrl: string; version: string };
export type SuwayomiAbout = { aboutServer: { version: string; name: string; buildType: string } };
export const showAdultSources=()=>{try{return localStorage.getItem('ohara.preference.adult')==='1'}catch{return false}};
export type BrowseKind = 'SEARCH' | 'POPULAR' | 'LATEST';
export type BrowseResult = { fetchSourceManga: { hasNextPage: boolean; mangas: Record<string, unknown>[] } };
export type SuwayomiSourceFilter = {
  __typename: string; name: string; values?: string[]; selectDefault?: number; textDefault?: string;
  checkboxDefault?: boolean; triDefault?: string; sortDefault?: { ascending: boolean; index: number };
  filters?: SuwayomiSourceFilter[];
};
export type SourceFilterChange = {
  position: number; selectState?: number; textState?: string; checkBoxState?: boolean; triState?: "IGNORE"|"INCLUDE"|"EXCLUDE";
  sortState?: { ascending: boolean; index: number }; groupChange?: SourceFilterChange;
};

type CachedImage={blob:Blob;usedAt:number};
const imageCache=new Map<string,CachedImage>();
const imageRequests=new Map<string,Promise<Blob>>();
const imageWaiters:Array<()=>void>=[];
const IMAGE_MAX_CONCURRENCY=6;
let activeImageRequests=0;
let imageCacheBytes=0;
const IMAGE_CACHE_LIMIT=32*1024*1024;
const requestFlights=new Map<string,Promise<unknown>>();
function singleFlight<T>(key:string,load:()=>Promise<T>):Promise<T>{const existing=requestFlights.get(key);if(existing)return existing as Promise<T>;const request=Promise.resolve().then(load);requestFlights.set(key,request);request.finally(()=>{if(requestFlights.get(key)===request)requestFlights.delete(key)}).catch(()=>undefined);return request}
const IMAGE_CACHE_TTL=30*60*1000;
async function withImageSlot<T>(task:()=>Promise<T>):Promise<T>{
  if(activeImageRequests>=IMAGE_MAX_CONCURRENCY)await new Promise<void>(resolve=>imageWaiters.push(resolve));
  else activeImageRequests++;
  try{return await task()}finally{
    const next=imageWaiters.shift();
    if(next)next();
    else activeImageRequests=Math.max(0,activeImageRequests-1);
  }
}
function cacheImage(key:string,blob:Blob){
  if(blob.size>IMAGE_CACHE_LIMIT/2)return;
  const previous=imageCache.get(key);if(previous)imageCacheBytes-=previous.blob.size;
  imageCache.set(key,{blob,usedAt:Date.now()});imageCacheBytes+=blob.size;
  while(imageCacheBytes>IMAGE_CACHE_LIMIT){
    const oldest=[...imageCache.entries()].sort((a,b)=>a[1].usedAt-b[1].usedAt)[0];
    if(!oldest)break;imageCache.delete(oldest[0]);imageCacheBytes-=oldest[1].blob.size;
  }
}
function imageKey(serverUrl:string,path:string){
  const base=normalizeSuwayomiUrl(serverUrl);
  try{const url=new URL(path,base);return base+url.pathname+url.search}catch{return base+path}
}
async function retryImageRequest<T>(load:()=>Promise<T>):Promise<T>{
  for(let attempt=0;;attempt++){
    try{return await load()}catch(error){
      const message=error instanceof Error?error.message:String(error);
      const transient=error instanceof TypeError||/\b(?:503|504)\b|timeout|timed out|temporarily unavailable|connection reset/i.test(message);
      if(attempt>0||!transient)throw error;
      await new Promise(resolve=>setTimeout(resolve,180));
    }
  }
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.text();
  if (!response.ok) {
    let message = `Suwayomi respondió (${response.status})`;
    try {
      const parsed: unknown = JSON.parse(body);
      if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') {
        message = parsed.error.slice(0, 240);
      }
    } catch { /* use the stable status message */ }
    throw new Error(message);
  }
  try { return JSON.parse(body) as T; } catch { throw new Error(tr('Suwayomi devolvió una respuesta no válida','Suwayomi returned an invalid response')); }
}
export class SuwayomiClient {
  constructor(private server: SuwayomiServer) {}
  async connect(username: string, password: string): Promise<SuwayomiConnection> {
    if (isTauri()) { const data=await invoke<SuwayomiAbout>('connect_suwayomi', { serverUrl: this.server.url, username, password }); return { connected:true, serverUrl:this.server.url, version:data.aboutServer.version }; }
    return json(await fetch('/api/suwayomi/auth', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverUrl: this.server.url, username, password }) }));
  }
  async status(): Promise<SuwayomiConnection> {
    return singleFlight(`status:${normalizeSuwayomiUrl(this.server.url)}`,async()=>{
      if (isTauri()) { const data=await this.graphql<SuwayomiAbout>('query { aboutServer { version name buildType } }'); return {connected:true,serverUrl:this.server.url,version:data.aboutServer.version}; }
      const data = await json<SuwayomiConnection>(await fetch(`/api/suwayomi/auth?serverUrl=${encodeURIComponent(this.server.url)}`, { credentials: 'same-origin', cache: 'no-store' }));
      if (normalizeSuwayomiUrl(data.serverUrl) !== normalizeSuwayomiUrl(this.server.url)) throw new Error(tr('La sesión web pertenece a otro servidor Suwayomi','The web session belongs to another Suwayomi server'));
      return data;
    });
  }
  async disconnect(): Promise<void> {
    if (isTauri()) return invoke('disconnect_suwayomi', { serverUrl: this.server.url });
    await fetch(`/api/suwayomi/auth?serverUrl=${encodeURIComponent(this.server.url)}`, { method: 'DELETE', credentials: 'same-origin' });
  }
  async libraryPage(offset:number,first=100,options:LibraryPageOptions={}):Promise<{mangas:{totalCount:number;pageInfo?:{hasNextPage:boolean};nodes:Record<string,unknown>[]}}>{
    if(!Number.isInteger(offset)||offset<0||offset>100000||!Number.isInteger(first)||first<1||first>100)throw new Error('Invalid library page');
    if(options.categoryId!==undefined&&(!Number.isSafeInteger(options.categoryId)||options.categoryId<=0))throw new Error('Invalid library category');
    const title=(options.title||'').trim();if(title.length>200)throw new Error('Library search is too long');
    const filter:Record<string,unknown>={inLibrary:{equalTo:true}};
    if(options.categoryId!==undefined)filter.categoryId={equalTo:options.categoryId};
    if(title)filter.title={includesInsensitive:title};
    const orderBy=options.sort==='title'?'TITLE':'IN_LIBRARY_AT';
    const orderType=options.sort==='title'?'ASC':'DESC';
    const query='query OharaSuwayomiLibraryPage($offset:Int!,$first:Int!,$filter:MangaFilterInput!,$order:[MangaOrderInput!]){mangas(filter:$filter,order:$order,first:$first,offset:$offset){totalCount pageInfo{hasNextPage} nodes{id title url sourceId thumbnailUrl description author artist genre status inLibrary unreadCount meta{key value} categories{nodes{id name}} source{id name lang iconUrl} firstUnreadChapter{id name chapterNumber lastPageRead pageCount isRead isDownloaded} lastReadChapter{id name chapterNumber lastPageRead pageCount isRead isDownloaded}}}}';
    return this.graphql(query,{offset,first,filter,order:[{by:orderBy,byType:orderType}]});
  }
  async libraryUpdates(first=50,offset=0):Promise<{chapters:{totalCount:number;pageInfo?:{hasNextPage:boolean};nodes:Record<string,unknown>[]}}>{
    if(!Number.isInteger(first)||first<1||first>100||!Number.isInteger(offset)||offset<0||offset>100000)throw new Error('Invalid updates page');
    const query='query OharaLibraryUpdates($first:Int!,$offset:Int!){chapters(filter:{inLibrary:{equalTo:true}},first:$first,offset:$offset,order:[{by:FETCHED_AT,byType:DESC}]){totalCount pageInfo{hasNextPage} nodes{id name chapterNumber uploadDate fetchedAt pageCount manga{id title thumbnailUrl sourceId source{name lang iconUrl} user{inLibrary unreadCount lastReadChapter{id name chapterNumber lastPageRead pageCount isRead}}} user{isRead lastPageRead lastReadAt isDownloaded}}}}';
    return this.graphql(query,{first,offset});
  }
  /** Without the retired ones, unless one is asked for by id or `true` asks for all. */
  async sources(also?:string|true):Promise<{hidden:number;ids:string[];sources:{totalCount:number;nodes:Record<string,unknown>[]}}>{
    const nodes:Record<string,unknown>[]=[];
    for(;;){
      const data=await this.graphql<{sources:{totalCount:number;nodes:Record<string,unknown>[]}}>('query OharaDiscoverySources($offset:Int!) { sources(first:100,offset:$offset) { totalCount nodes{id name displayName lang supportsLatest iconUrl isNsfw} } }',{offset:nodes.length});
      if(!data.sources.nodes.length)break;
      nodes.push(...data.sources.nodes);
      if(nodes.length>=data.sources.totalCount)break;
    }
    // Adult sources stay out of browsing, search and news unless this device opts in.
    const visible=showAdultSources()?nodes:nodes.filter(source=>!source.isNsfw);
    const off=also===true?{}:offSources(this.server.url),active=visible.filter(source=>!off[String(source.id)]||String(source.id)===also);
    return {hidden:nodes.length-visible.length,ids:nodes.map(source=>String(source.id)),sources:{nodes:active,totalCount:active.length}};
  }
  async categories():Promise<{categories:{totalCount:number;nodes:Record<string,unknown>[]}}>{
    return this.graphql('query OharaCategories { categories(first:100) { totalCount nodes{id name order default includeInUpdate includeInDownload isDefaultCategory} } }');
  }
  async serverDownloads():Promise<{downloadStatus:{state:string;queue:Record<string,unknown>[]}}>{
    return singleFlight('downloads:'+normalizeSuwayomiUrl(this.server.url),()=>this.graphql('query OharaDownloadStatus { downloadStatus { state queue { state progress position tries errorMessage chapter { id name chapterNumber isDownloaded isRead } manga { id title thumbnailUrl source { id name lang } } } } }'));
  }
  async libraryUpdateStatus():Promise<Record<string,unknown>>{
    return singleFlight('library-update-status:'+normalizeSuwayomiUrl(this.server.url),()=>this.graphql('query OharaLibraryUpdateStatus { libraryUpdateStatus { jobsInfo { finishedJobs isRunning skippedCategoriesCount skippedMangasCount totalJobs } categoryUpdates { status category { id name } } mangaUpdates { status manga { id title thumbnailUrl } } } }'));
  }
  async trackers():Promise<{trackers:{totalCount:number;nodes:Record<string,unknown>[]}}>{
    return this.graphql('query OharaTrackers { trackers(first:100) { totalCount nodes{id name icon authUrl isLoggedIn isTokenExpired scores statuses{name value}} } }');
  }
  /** Sends the last read chapter to the linked sites. Optional: a later chapter catches up after a failure. */
  async trackRead(mangaId:number,borrowed?:number):Promise<void>{
    try{
      if(borrowed===undefined){await this.action('track.progress',{mangaId});return}
      // Read from another source's copy: the server does not count it, so the number is sent directly.
      for(const record of await this.trackRecords(mangaId))if(Number(record.lastChapterRead)<borrowed)await this.action('track.update',{recordId:record.id,lastChapterRead:borrowed})
    }catch{/* not linked, offline or an older server */}
  }
  async trackRecords(mangaId:number):Promise<Record<string,unknown>[]>{
    const data=await this.graphql<{trackRecords:{nodes:Record<string,unknown>[]}}>('query OharaTrackRecords($id:Int!){trackRecords(filter:{mangaId:{equalTo:$id}},first:50){nodes{id trackerId remoteId title status lastChapterRead totalChapters displayScore remoteUrl}}}',{id:mangaId});
    return data.trackRecords?.nodes||[];
  }
  async searchTracker(trackerId:number,query:string):Promise<Record<string,unknown>[]>{
    const data=await this.graphql<{searchTracker:{trackSearches:Record<string,unknown>[]}}>('query OharaSearchTracker($input:SearchTrackerInput!){searchTracker(input:$input){trackSearches{remoteId title coverUrl publishingType publishingStatus startDate totalChapters}}}',{input:{trackerId,query:query.slice(0,200)}});
    return data.searchTracker?.trackSearches||[];
  }
  async safeUserSettings():Promise<Record<string,unknown>>{
    return this.graphql('query OharaUserSettings { userSettings { autoDownloadNewChapters autoDownloadNewChaptersLimit autoDownloadIgnoreReUploads updateMangas excludeCompleted excludeEntryWithUnreadChapters excludeNotStarted excludeUnreadChapters syncYomiEnabled opdsEnablePageReadProgress opdsItemsPerPage } }');
  }
  // Only non-secret fields: never request the whole server settings object.
  async serverSettings():Promise<{settings:Record<string,boolean|number>}>{
    return this.graphql('query OharaServerSettings { settings { downloadAsCbz maxSourcesInParallel globalUpdateInterval backupInterval backupTTL autoBackupIncludeManga autoBackupIncludeCategories autoBackupIncludeChapters autoBackupIncludeHistory autoBackupIncludeTracking debugLogsEnabled } }');
  }
  async action(action:'source.preference'|'category.create'|'category.rename'|'category.delete'|'manga.categories'|'manga.loan'|'settings.user'|'settings.server'|'chapters.update'|'library.update'|'library.stopUpdate'|'downloads.enqueue'|'downloads.dequeue'|'downloads.delete'|'track.loginOAuth'|'track.login'|'track.logout'|'track.bind'|'track.progress'|'track.unbind'|'track.update',input:Record<string,unknown>):Promise<unknown>{
    if(isTauri())return invoke('suwayomi_action',{serverUrl:this.server.url,action,input});
    return json(await fetch('/api/suwayomi/action',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverUrl:this.server.url,action,input})}));
  }
  async browse(sourceId:string,kind:BrowseKind,page:number,query?:string,filters?:SourceFilterChange[],signal?:AbortSignal):Promise<BrowseResult>{
    const request={sourceId,kind,page,query:query??null,filters:filters??null};
    const key=`browse:${normalizeSuwayomiUrl(this.server.url)}:${JSON.stringify(request)}`;
    const load=async()=>{
      signal?.throwIfAborted()
      if (isTauri()) return invoke<BrowseResult>("suwayomi_browse",{serverUrl:this.server.url,...request});
      return json<BrowseResult>(await fetch("/api/suwayomi/browse",{signal,method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({serverUrl:this.server.url,...request})}));
    };
    return signal&&!isTauri()?load():singleFlight(key,load)
  }
  async sourceFilters(sourceId:string):Promise<SuwayomiSourceFilter[]>{
    if(!/^\d{1,32}$/.test(sourceId))throw new Error('Invalid Suwayomi source id');
    const query='query OharaSourceFilters($id:LongString!){source(id:$id){filters{__typename ... on HeaderFilter{name} ... on SeparatorFilter{name} ... on GroupFilter{name filters{__typename ... on HeaderFilter{name} ... on SeparatorFilter{name} ... on CheckBoxFilter{name checkboxDefault:default} ... on SelectFilter{name selectDefault:default values} ... on SortFilter{name values sortDefault:default{ascending index}} ... on TextFilter{name textDefault:default} ... on TriStateFilter{name triDefault:default}}} ... on CheckBoxFilter{name checkboxDefault:default} ... on SelectFilter{name selectDefault:default values} ... on SortFilter{name values sortDefault:default{ascending index}} ... on TextFilter{name textDefault:default} ... on TriStateFilter{name triDefault:default}}}}';
    const result=await this.graphql<{source:{filters:SuwayomiSourceFilter[]}}>(query,{id:sourceId});
    return Array.isArray(result.source?.filters)?result.source.filters:[];
  }
  async chapterPages(chapterId:number):Promise<{fetchChapterPages:{pages:string[];chapter:{id:number;pageCount:number}}}>{
    return singleFlight('pages:'+this.server.url+':'+chapterId,async()=>{
    if(isTauri())return invoke('suwayomi_chapter_pages',{serverUrl:this.server.url,chapterId});
    return json(await fetch('/api/suwayomi/chapter-pages',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverUrl:this.server.url,chapterId})}));
    })
  }
  async saveProgress(chapterId:number,page:number,done:boolean):Promise<unknown>{
    if(isTauri())return invoke('suwayomi_progress',{serverUrl:this.server.url,chapterId,page,done});
    return json(await fetch('/api/suwayomi/progress',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({serverUrl:this.server.url,chapterId,page,done})}));
  }
  async image(path:string,signal?:AbortSignal,artwork=false):Promise<Blob>{
    const key=JSON.stringify([localStorage.getItem("ohara.offline.owner"),imageKey(this.server.url,path)]),cached=imageCache.get(key);
    if(cached&&Date.now()-cached.usedAt<IMAGE_CACHE_TTL){cached.usedAt=Date.now();return cached.blob}
    if(cached){imageCache.delete(key);imageCacheBytes-=cached.blob.size}
    const running=imageRequests.get(key);if(running){
      try{return await running}catch(error){
        if(!(error instanceof DOMException && error.name==='AbortError')||signal?.aborted)throw error
        return this.image(path,signal,artwork)
      }
    }
    const request=withImageSlot(async()=>{
      signal?.throwIfAborted();
      const persist=artwork||!!signal||/thumbnail|(?:extension|source)\/icon|\/icon(?:$|\?)/.test(path)
      const saved=persist?await readMedia<Blob>(key,7*86400000):null
      if(saved?.size){cacheImage(key,saved);return saved}
      const blob=await retryImageRequest(async()=>{
        signal?.throwIfAborted();
        if(isTauri()){
          signal?.throwIfAborted()
          const bytes=new Uint8Array(await invoke<ArrayBuffer>('reader_image',{serverUrl:this.server.url,path}))
          const end=bytes.indexOf(0)
          if(end<1)throw new Error('Invalid image')
          return new Blob([bytes.subarray(end+1)],{type:new TextDecoder().decode(bytes.subarray(0,end))})
        }
        const response=await fetch('/api/suwayomi/image?serverUrl='+encodeURIComponent(this.server.url)+'&path='+encodeURIComponent(path),{credentials:'same-origin',cache:'default',signal});
        if(!response.ok){
          const body=await response.text();let detail='';
          try{detail=(JSON.parse(body) as {error?:string}).error||''}catch{detail=body.slice(0,180)}
          throw new Error(detail?response.status+': '+detail:'HTTP '+response.status);
        }
        return response.blob();
      });
      if(!blob.size||!blob.type.startsWith('image/'))throw new Error('Suwayomi returned an invalid image');
      if(persist)void remember(key,blob);cacheImage(key,blob);return blob;
    });
    imageRequests.set(key,request);try{return await request}finally{imageRequests.delete(key)}
  }
  async userProfile(): Promise<{ user: { id: number; username: string; roles: string[]; permissions: string[] } }> {
    return singleFlight('profile:'+this.server.url,async()=>{
    if (isTauri()) return invoke('suwayomi_user', { serverUrl: this.server.url });
    return json(await fetch(`/api/suwayomi/user?serverUrl=${encodeURIComponent(this.server.url)}`, { credentials: 'same-origin', cache: 'no-store' }));
    })
  }
  async updateLibrary(mangaId: number, inLibrary: boolean): Promise<unknown> {
    const body = { serverUrl: this.server.url, mangaId, inLibrary };
    if (isTauri()) return invoke('suwayomi_library_update', { serverUrl: this.server.url, mangaId, inLibrary });
    return json(await fetch('/api/suwayomi/library', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  }
  async fetchManga(mangaId: number): Promise<{ fetchMangaAndChapters: { manga: Record<string, unknown>; chapters: Record<string, unknown>[] } }> {
    if(!Number.isSafeInteger(mangaId)||mangaId<=0)throw new Error('Invalid Suwayomi manga id');
    return singleFlight(`manga:${normalizeSuwayomiUrl(this.server.url)}:${mangaId}`,async()=>{
      const body = { serverUrl: this.server.url, mangaId };
      if (isTauri()) return invoke('suwayomi_fetch_manga', { serverUrl: this.server.url, mangaId });
      return json(await fetch('/api/suwayomi/fetch-manga', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
    });
  }
  async extensions(action: 'refresh'|'stores'|'addStore'|'removeStore'|'install'|'update'|'uninstall', options: { indexUrl?: string; packageName?: string } = {}): Promise<unknown> {
    const body = { serverUrl: this.server.url, action, ...options };
    if (isTauri()) return invoke('suwayomi_extensions', { serverUrl: this.server.url, action, indexUrl: options.indexUrl ?? null, packageName: options.packageName ?? null });
    return json(await fetch('/api/suwayomi/extensions', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  }
  async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const key=`graphql:${normalizeSuwayomiUrl(this.server.url)}:${query}:${JSON.stringify(variables??null)}`;
    return singleFlight(key,async()=>{
      if (isTauri()) return invoke<T>('suwayomi_graphql', { serverUrl: this.server.url, query, variables: variables ?? null });
      return json(await fetch('/api/suwayomi/graphql', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverUrl: this.server.url, query, variables }) }));
    });
  }
}
