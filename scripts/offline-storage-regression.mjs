import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = 3012;
const server = spawn('node_modules/.bin/vite', ['--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (let i=0;i<60;i++) { try { const r=await fetch(`http://127.0.0.1:${port}/offline`); if(r.ok){ready=true;break;} } catch {} await delay(250); }
  if(!ready) throw new Error('Vite offline test server did not start');
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext();
  const page=await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/offline`);
  const result=await page.evaluate(async()=>{
    const storage=await import('/src/services/offline/storage.ts');
    window.offlineTestLoad=storage.loadOfflinePage; window.offlineTestStorage=storage;
    const ownerId='offline-test-account-a';
    localStorage.setItem('ohara.offline.owner',ownerId);
    const id=storage.chapterKey({ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'chapter-1'});
    const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
    const blob=new Blob([png],{type:'image/png'});
    await storage.beginOfflineChapter({id,ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'chapter-1',title:'Synthetic Offline Page',pageCount:2});
    await storage.putOfflinePage(id,0,blob);
    const interrupted=(await storage.getOfflineChapter(id)).pages.length;
    await storage.beginOfflineChapter({id,ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'chapter-1',title:'Synthetic Offline Page',pageCount:2});
    await storage.putOfflinePage(id,1,blob);
    await storage.finishOfflineChapter(id);
    const completeBefore=await storage.getOfflineChapter(id);
    const completeAfter=await storage.beginOfflineChapter({id,ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'chapter-1',title:'Synthetic Offline Page',pageCount:2});
    const completedDownloadPreserved=completeAfter.status==='complete'&&completeAfter.pages.length===2;
    const finishId='offline-finish-integrity-test';await storage.beginOfflineChapter({id:finishId,ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:finishId,title:'Finish integrity',pageCount:1});await storage.putOfflinePage(finishId,0,blob);const finishDir=await (await navigator.storage.getDirectory()).getDirectoryHandle('ohara-reader-offline-v1'),finishHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(finishId)))].map(x=>x.toString(16).padStart(2,'0')).join(''),finishChapterDir=await finishDir.getDirectoryHandle(finishHash),finishHandle=await finishChapterDir.getFileHandle('page-0.bin'),finishWriter=await finishHandle.createWritable();await finishWriter.write(new Uint8Array([0,1,2]));await finishWriter.close();let finishTamperRejected=false;try{await storage.finishOfflineChapter(finishId)}catch{finishTamperRejected=true}const tamperedFinishState=await storage.getOfflineChapter(finishId,ownerId);await storage.removeOfflineChapter(finishId,ownerId);
    storage.setOfflineLimit(ownerId,512*1024*1024);
    const quotaId='quota-reservation';
    await storage.beginOfflineChapter({id:quotaId,ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'quota-reservation',title:'Quota reservation',pageCount:1});
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('ohara-offline-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    await new Promise((resolve,reject)=>{const tx=db.transaction('chapters','readwrite'),get=tx.objectStore('chapters').get(quotaId);get.onsuccess=()=>{const m=get.result;m.pages=[{index:0,mime:'image/png',bytes:512*1024*1024,sha256:'0'.repeat(64)}];tx.objectStore('chapters').put(m)};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});
    await storage.beginOfflineChapter({id:'quota-new-chapter',ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'quota-new-chapter',title:'Quota limited',pageCount:1});
    let quotaRejected=false;try{await storage.putOfflinePage('quota-new-chapter',0,blob)}catch(error){quotaRejected=String(error).includes('Configured offline storage limit')}
    await storage.removeOfflineChapter('quota-new-chapter',ownerId)
    db.close();await storage.removeOfflineChapter(quotaId,ownerId);storage.setOfflineLimit(ownerId,10*1024*1024*1024);
    const accountB=await storage.listOfflineChapters('offline-test-account-b');
    const accountA=await storage.listOfflineChapters(ownerId);
    const backend=accountA[0].storageBackend;
    const queueA=storage.chapterKey({ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'queued-1'});
    const queueB=storage.chapterKey({ownerId:'offline-test-account-b',provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'queued-1'});
    const now=new Date().toISOString();
    await storage.saveOfflineJob({id:queueA,ownerId,provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'queued-1',title:'Queued resume',pageCount:10,completedPages:4,status:'paused',createdAt:now,updatedAt:now});
    await storage.saveOfflineJob({id:queueB,ownerId:'offline-test-account-b',provider:'suwayomi',serverId:'https://test.invalid',sourceId:'',workId:'series-1',chapterId:'queued-1',title:'Account B',pageCount:10,completedPages:0,status:'queued',createdAt:now,updatedAt:now});
    const queueForA=await storage.listOfflineJobs(ownerId),queueForB=await storage.listOfflineJobs('offline-test-account-b');
    const queueIsolated=queueForA.length===1&&queueForB.length===1&&queueForA[0].status==='paused'&&queueForA[0].completedPages===4;
    await storage.saveOfflineJob({...queueForA[0],status:'downloading'});
    const persistedQueue=await storage.listOfflineJobs(ownerId);
    await storage.saveOfflineJob({...persistedQueue[0],status:'paused'});
    await storage.saveOfflineProgress(id,1); const pending=(await storage.getOfflineChapter(id)).pendingProgress; const staleSnapshot=await storage.getOfflineChapter(id); await storage.saveOfflineProgress(id,0); const staleAckRejected=!(await storage.acknowledgeOfflineProgress(id,staleSnapshot)); const newerProgressRetained=(await storage.getOfflineChapter(id)).lastPage===0&&(await storage.getOfflineChapter(id)).pendingProgress; const freshSnapshot=await storage.getOfflineChapter(id); const freshAck=await storage.acknowledgeOfflineProgress(id,freshSnapshot); const acked=freshAck&&!(await storage.getOfflineChapter(id)).pendingProgress;
    return {queueA,queueB,id,ownerId,backend,accountA:accountA.length,accountB:accountB.length,queueIsolated,queueSurvivesReload:persistedQueue.length===1&&persistedQueue[0].status==='downloading',completedDownloadPreserved,finishTamperRejected,finishStayedIncomplete:tamperedFinishState.status==='downloading',quotaRejected,checksum:accountA[0].pages[0].sha256,resumedFromPages:interrupted,pendingProgress:pending,staleAckRejected,newerProgressRetained,acknowledged:acked};
  });
  await page.evaluate(({ownerId})=>localStorage.setItem('ohara.offline.owner',ownerId),result);
  await page.reload();
  const queueAfterReload=await page.evaluate(async ownerId=>{const s=await import('/src/services/offline/storage.ts');return s.listOfflineJobs(ownerId)},result.ownerId);
  const queueReloadVerified=queueAfterReload.length===1&&queueAfterReload[0].status==='paused'&&queueAfterReload[0].completedPages===4;
  if(!queueReloadVerified)throw new Error('Persistent download queue did not survive reload');
  await page.evaluate(async ({queueA,queueB})=>{const s=await import('/src/services/offline/storage.ts');await s.removeOfflineJob(queueA,'offline-test-account-a');await s.removeOfflineJob(queueB,'offline-test-account-b')},result);
  await page.goto(`http://127.0.0.1:${port}/offline`);
  await page.getByText(/Gestionar almacenamiento|Manage storage/i).click();
  const storageLimit=page.getByRole('combobox',{name:/límite de almacenamiento offline|offline storage limit/i});await storageLimit.waitFor({state:'visible'});await storageLimit.selectOption('2');if(await storageLimit.inputValue()!=='2')throw new Error('Offline quota selector did not persist its configured value');await storageLimit.selectOption('10');
  await mkdir('/tmp/ohara-offline-storage-regression',{recursive:true}); await page.screenshot({path:'/tmp/ohara-offline-storage-regression/offline-library-desktop.png'});
  const stored=await page.evaluate(async ({id,ownerId})=>{const s=await import('/src/services/offline/storage.ts');window.offlineTestLoad=s.loadOfflinePage;window.offlineTestStorage=s;const b=await s.loadOfflinePage(id,0,ownerId);return {type:b.type,size:b.size}},result); console.log('STORED',stored);
  const offlineApiRequests=[]; page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/'))offlineApiRequests.push(new URL(request.url()).pathname)});
  await page.getByRole('button',{name:/Synthetic Offline Page/}).click();
  await page.waitForFunction(()=>[...document.images].some(i=>i.naturalWidth===1)); await page.screenshot({path:'/tmp/ohara-offline-storage-regression/offline-reader-desktop.png'});
  await context.setOffline(true);
  await page.getByRole('button',{name:/página siguiente|next page/i}).click();
  await page.getByText('2 / 2').waitFor({timeout:5000}); await page.waitForFunction(()=>[...document.images].some(i=>i.naturalWidth===1));
  const decoded=await page.evaluate(async({id,ownerId})=>{
    const blob=await window.offlineTestLoad(id,0,ownerId);
    const url=URL.createObjectURL(blob);
    const image=new Image();image.src=url;await image.decode();URL.revokeObjectURL(url);
    return {width:image.naturalWidth,height:image.naturalHeight,bytes:blob.size};
  },result);
  const tamperRejected=await page.evaluate(async({id})=>{const storage=window.offlineTestStorage;const root=await navigator.storage.getDirectory(),base=await root.getDirectoryHandle('ohara-reader-offline-v1'),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id)))].map(x=>x.toString(16).padStart(2,'0')).join('');const dir=await base.getDirectoryHandle(hash),h=await dir.getFileHandle('page-0.bin'),w=await h.createWritable();await w.write(new Uint8Array([0,1,2]));await w.close();try{await storage.loadOfflinePage(id,0,ownerId);return false}catch{return true}},result);
  if(result.accountA!==1||result.accountB!==0||!result.queueIsolated||!result.queueSurvivesReload||!result.completedDownloadPreserved||!result.finishTamperRejected||!result.finishStayedIncomplete||!result.quotaRejected||decoded.width!==1||decoded.height!==1||result.resumedFromPages!==1||!result.pendingProgress||!result.staleAckRejected||!result.newerProgressRetained||!result.acknowledged||!tamperRejected||offlineApiRequests.length!==0) throw new Error('Offline isolation or decode check failed');
  console.log(JSON.stringify({ok:true,...result,queueReloadVerified,offlineNetworkBlocked:true,readerOpenedOffline:true,offlineApiRequests,tamperRejected,decoded}));
  await page.evaluate(async id=>{const s=await import('/src/services/offline/storage.ts');await s.removeOfflineChapter(id,localStorage.getItem('ohara.offline.owner'))},result.id);
} catch(error) { console.error(error); process.exitCode=1; }
finally { await browser?.close(); server.kill('SIGTERM'); }
