// Best-effort, evictable cache. Never touches the offline chapter database.
let opening:Promise<IDBDatabase>|undefined
function db(){
 return opening??=new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('ohara-media-v1',2)
  req.onupgradeneeded=()=>{req.result.createObjectStore('entries');req.result.createObjectStore('sizes').createIndex('time','time')}
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
}
type Entry={time:number;size:number;value:unknown}
export async function cached<T>(key:string,ttl=86400000):Promise<T|undefined>{
 try{
  const request=(await db()).transaction('entries').objectStore('entries').get(key)
  const entry=await new Promise<Entry>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})
  if(entry&&Date.now()-entry.time<ttl)return entry.value as T
 }catch{/* WebView storage unavailable */}
}
export async function remember(key:string,value:unknown){
 try{
  const size=value instanceof Blob?value.size:JSON.stringify(value).length*2
  if(size>2500000)return
  const tx=(await db()).transaction(['entries','sizes'],'readwrite');const store=tx.objectStore('entries');const sizes=tx.objectStore('sizes');sizes.put({time:Date.now(),size},key)
  store.put({time:Date.now(),size,value},key)
  const request=sizes.index('time').openCursor(null,'prev')
  let used=0,count=0
  request.onsuccess=()=>{
   const cursor=request.result
   if(!cursor)return
   used+=cursor.value.size
   if(++count>300||used>48*1024*1024||cursor.value.time<Date.now()-7*86400000){store.delete(cursor.primaryKey);cursor.delete()}
   cursor.continue()
  }
 }catch{/* Storage pressure must not prevent reading */}
}

export async function mediaCacheSize(){
 const request=(await db()).transaction('sizes').objectStore('sizes').getAll()
 const rows=await new Promise<{size:number}[]>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})
 return rows.reduce((total,row)=>total+row.size,0)
}
export async function clearMediaCache(){
 const tx=(await db()).transaction(['entries','sizes'],'readwrite')
 tx.objectStore('entries').clear();tx.objectStore('sizes').clear()
 await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})
}
