type Entry={expiresAt:number;promise:Promise<unknown>};
const pages=new Map<string,Entry>();
const TTL_MS=45_000;
const MAX_ENTRIES=250;
/** In-memory request de-duplication and short TTL for account-scoped catalog pages. */
export function cachedCatalogPage<T>(key:string,load:()=>Promise<T>,now=Date.now()):Promise<T>{
 const existing=pages.get(key);
 if(existing&&(existing.expiresAt===0||existing.expiresAt>now))return existing.promise as Promise<T>;
 const entry:Entry={expiresAt:0,promise:Promise.resolve().then(load)};
 pages.set(key,entry);
 while(pages.size>MAX_ENTRIES){const oldest=pages.keys().next().value;if(oldest===undefined)break;pages.delete(oldest)}
 entry.promise=entry.promise.then(value=>{entry.expiresAt=Date.now()+TTL_MS;return value},error=>{if(pages.get(key)===entry)pages.delete(key);throw error});
 return entry.promise as Promise<T>;
}
export function clearCatalogCache(prefix?:string):void{
 if(!prefix){pages.clear();return}
 for(const key of pages.keys())if(key.startsWith(prefix))pages.delete(key);
}
