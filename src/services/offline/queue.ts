import { tr as text } from "@/i18n";
import { invoke, isTauri } from "@/services/native";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { copyOfChapter } from "@/services/suwayomi/rescue";
import { isSourceFault } from "@/services/suwayomi/sourceHealth";
import { MAX_FAILURES_IN_A_ROW, PACES, RETRY_BASE_MS, pauseAfter } from "@/services/offline/pacing";
import { beginOfflineChapter, currentOfflineOwner, failOfflineChapter, finishOfflineChapter, getOfflineChapter, listOfflineJobs, putOfflinePage, removeOfflineChapter, saveOfflineJob, type OfflineDownloadJob } from "@/services/offline/storage";

export type Prepare = (chapterId:string)=>Promise<{ pageCount:number; loadPage:(index:number)=>Promise<Blob>; /** Set when another source serves the pages. */ from?:string }>;
export type StopAction = "pause"|"cancel";
export type QueueState = { busy:boolean; resting:number; notice:""|"failures"|"wifi" };
type Bridge = { start:(text:string)=>void; startQuietly?:(text:string)=>void; askNotifications?:()=>void; update:(text:string)=>void; stop:()=>void; unmetered:()=>boolean };
const bridge=()=>(window as unknown as {OharaReaderDownloads?:Bridge}).OharaReaderDownloads;
const WIFI_KEY="ohara.downloads.wifiOnly";
export const askNotifications=()=>bridge()?.askNotifications?.();
export const wifiOnly=()=>localStorage.getItem(WIFI_KEY)==="1";
export const setWifiOnly=(value:boolean)=>localStorage.setItem(WIFI_KEY,value?"1":"0");
// Android throttles web timers in the background; the native timer keeps the pace there.
const sleep=(ms:number)=>isTauri()?invoke<void>("wait_ms",{ms:Math.round(ms)}):new Promise<void>(resolve=>setTimeout(resolve,ms));

let state:QueueState={busy:false,resting:0,notice:""};
const pending:OfflineDownloadJob[]=[];
const preparers=new Map<string,Prepare>();
const stops=new Map<string,StopAction>();
const owned=new Set<string>();
const listeners=new Set<(job?:OfflineDownloadJob)=>void>();
const publish=(patch:Partial<QueueState>,job?:OfflineDownloadJob)=>{state={...state,...patch};for(const listener of listeners)listener(job)};
export const queueState=()=>state;
export const isQueued=(id:string)=>owned.has(id);
export function subscribe(listener:(job?:OfflineDownloadJob)=>void){listeners.add(listener);return()=>{listeners.delete(listener)}}
export function stopJob(id:string,action:StopAction){if(owned.has(id))stops.set(id,action)}

async function persist(job:OfflineDownloadJob,patch:Partial<OfflineDownloadJob>){const next={...job,...patch,updatedAt:new Date().toISOString()};await saveOfflineJob(next);publish({},next);return next}
function notify(job:OfflineDownloadJob){const left=pending.length;bridge()?.update(`${job.title} · ${job.completedPages}/${job.pageCount||"?"}`+(left?text(` · ${left} en cola`,` · ${left} queued`):""))}
async function waitForNetwork(id:string){
  while(wifiOnly()&&bridge()&&!bridge()!.unmetered()&&!stops.has(id)){publish({notice:"wifi"});bridge()?.update(text("Esperando Wi-Fi…","Waiting for Wi-Fi…"));await sleep(5000)}
  if(state.notice==="wifi")publish({notice:""});
}

export function enqueue(jobs:OfflineDownloadJob[],prepare:Prepare,quiet=false){
  for(const job of jobs){preparers.set(job.id,prepare);stops.delete(job.id);if(!owned.has(job.id)){owned.add(job.id);pending.push(job)}}
  if(!state.busy&&pending.length)void run(quiet);
}

async function run(quiet:boolean){
  publish({busy:true,notice:""});
  const native=bridge(),label=text("Preparando descarga…","Preparing download…");
  if(quiet&&native?.startQuietly)native.startQuietly(label);else native?.start(label);
  let fetched=0,failures=0,pause=0,pace=PACES.normal;
  const retried=new Set<string>();
  try{
    for(let next=pending.shift();next;next=pending.shift()){
      let job:OfflineDownloadJob=next;
      try{
if(failures>=MAX_FAILURES_IN_A_ROW){const current=(await listOfflineJobs(job.ownerId)).find(item=>item.id===job.id);if(current?.status==="queued")await persist(current,{status:"paused"});continue}
if(pause){for(let left=pause;left>0&&!stops.has(job.id);left-=500){publish({resting:Math.ceil(left/1000)});await sleep(500)}pause=0;publish({resting:0})}
await waitForNetwork(job.id);if(currentOfflineOwner()!==job.ownerId){await persist(job,{status:"paused",error:text("En pausa: cambió la cuenta activa","Paused: active account changed")});continue}const savedJobs=await listOfflineJobs(job.ownerId);const savedJob=savedJobs.find(item=>item.id===job.id);const pendingAction=stops.get(job.id);if(pendingAction==="cancel"||savedJob?.status==="cancelled"){stops.delete(job.id);await persist(savedJob||job,{status:"cancelled",error:undefined});continue}if(pendingAction==="pause"||savedJob?.status==="paused"){stops.delete(job.id);await persist(savedJob||job,{status:"paused"});continue}if(!savedJob||savedJob.status==="complete")continue;job=savedJob;stops.delete(job.id);try{let local=await getOfflineChapter(job.id,job.ownerId);if(local?.status==="complete"){await persist(job,{status:"complete",pageCount:local.pageCount,completedPages:local.pageCount,error:undefined});continue}fetched++;pause=pauseAfter(fetched,pace);const prepare=preparers.get(job.id);if(!prepare)throw new Error(text("Vuelve a abrir la obra para reanudar","Open the work again to resume"));const prepared=await prepare(job.chapterId);if(!Number.isInteger(prepared.pageCount)||prepared.pageCount<1||prepared.pageCount>2000)throw new Error(text("El proveedor no devolvió un número válido de páginas","Provider returned an invalid page count"));job=await persist(job,{status:"downloading",pageCount:prepared.pageCount,error:undefined});const settingsKey=`${job.provider}:${job.serverId}:${job.workId}`+(prepared.from?":"+prepared.from:"");/* Never mix pages of two sources in one chapter. */if(local?.pages.length&&local.settingsKey!==settingsKey){await removeOfflineChapter(job.id,job.ownerId);local=null}const manifest=await beginOfflineChapter({id:job.id,ownerId:job.ownerId,provider:job.provider,serverId:job.serverId,sourceId:job.sourceId,workId:job.workId,chapterId:job.chapterId,title:job.title,pageCount:prepared.pageCount,settingsKey});let done=new Set(manifest.pages.map(p=>p.index));job=await persist(job,{completedPages:done.size});const fetchPage=async(index:number)=>{for(let attempt=0;;attempt++){try{return await prepared.loadPage(index)}catch(error){if(attempt>=2||!transient(error)||stops.has(job.id))throw error;pace=PACES.careful;await sleep(RETRY_BASE_MS*2**attempt+Math.random()*180)}}};
        while(done.size<prepared.pageCount){
          await waitForNetwork(job.id);
          const action=stops.get(job.id),changed=currentOfflineOwner()!==job.ownerId;
          if(action==="cancel"){await failOfflineChapter(job.id,text("Descarga cancelada","Download cancelled")).catch(()=>undefined);job=await persist(job,{status:"cancelled",error:undefined});break}
          if(action||changed){job=await persist(job,{status:"paused",error:changed?text("En pausa: cambió la cuenta activa","Paused: active account changed"):undefined});break}
          const batch:number[]=[];
          for(let index=0;index<prepared.pageCount&&batch.length<pace.pagesAtOnce;index++)if(!done.has(index))batch.push(index);
          // Keep the pages that did arrive before reporting the one that failed.
          const results=await Promise.allSettled(batch.map(fetchPage));
          if(currentOfflineOwner()!==job.ownerId)continue;
          for(const [i,result] of results.entries())if(result.status==="fulfilled"){await putOfflinePage(job.id,batch[i],result.value);done.add(batch[i])}
          job=await persist(job,{completedPages:done.size});notify(job);
          const failed=results.find(result=>result.status==="rejected");
          if(failed&&!stops.has(job.id))throw failed.reason;
          await sleep(pace.pagePause);
        }
        if(job.status==="downloading"){await finishOfflineChapter(job.id);job=await persist(job,{status:"complete",completedPages:prepared.pageCount,error:undefined});failures=0}}catch(error){const message=error instanceof Error?error.message:text("Error de descarga","Download failed");const current=await getOfflineChapter(job.id,job.ownerId).catch(()=>null);if(current?.status==="complete"&&current.pages.length===current.pageCount){job=await persist(job,{status:"complete",pageCount:current.pageCount,completedPages:current.pageCount,error:undefined})}else{await failOfflineChapter(job.id,message).catch(()=>undefined);pace=PACES.careful;if(!retried.has(job.id)){retried.add(job.id);job=await persist(job,{status:"queued",error:undefined});pending.unshift(job);pause=PACES.careful.groupPause}else{job=await persist(job,{status:"failed",error:message.slice(0,200)});if(++failures===MAX_FAILURES_IN_A_ROW)publish({notice:"failures"})}}}
      }finally{if(!pending.some(item=>item.id===job.id)){owned.delete(job.id);stops.delete(job.id)}}
    }
  }finally{
    pending.length=0;owned.clear();stops.clear();
    bridge()?.stop();
    publish({busy:false,resting:0});
  }
}
function transient(error:unknown){if(error instanceof TypeError)return true;const m=error instanceof Error?error.message:String(error);const s=m.match(/\b(?:HTTP|status|respondió|responded)\D{0,8}(\d{3})\b/i);return s?Number(s[1])===429||Number(s[1])>=500:/network|fetch|timeout|temporar|connection|conexión|red/i.test(m)}

/** A chapter its own source cannot serve is saved from another one, like the reader does. */
export const suwayomiPrepare=(client:SuwayomiClient,serverUrl:string):Prepare=>async chapterId=>{
  const serve=(pages:string[],from?:string)=>({pageCount:pages.length,loadPage:(index:number)=>client.image(pages[index]),from});
  try{
    const pages=(await client.chapterPages(Number(chapterId))).fetchChapterPages?.pages||[];
    if(!pages.length)throw new Error(text("El capítulo no tiene páginas disponibles","This chapter has no pages"));
    // Some sources list pages they no longer serve.
    await client.image(pages[0]);
    return serve(pages);
  }catch(error){
    if(!isSourceFault(error instanceof Error?error.message:String(error)))throw error;
    const copy=await copyOfChapter(client,serverUrl,Number(chapterId)).catch(()=>null);
    if(!copy)throw error;
    return serve(copy.pages,copy.sourceId);
  }
};
/** The queue lives in memory: pick up what a closed or updated app left unfinished. Paused jobs stay paused. */
export async function resumeInterrupted(client:SuwayomiClient,serverUrl:string,ownerId:string){
  const jobs=await listOfflineJobs(ownerId,{provider:"suwayomi",serverId:serverUrl});
  const unfinished=jobs.filter(job=>(job.status==="queued"||job.status==="downloading")&&!owned.has(job.id));
  if(unfinished.length)enqueue(unfinished,suwayomiPrepare(client,serverUrl));
}
