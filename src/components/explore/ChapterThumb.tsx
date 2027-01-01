import { useEffect, useRef, useState } from 'react';
import { cached, remember } from '@/services/suwayomi/deviceCache';
import { loadOfflinePage } from '@/services/offline/storage';
import type { SuwayomiClient } from '@/services/suwayomi/client';

const thumbQueues=[Promise.resolve(),Promise.resolve()]
let nextThumb=0
export default function ChapterThumb({id,owner,number,client,chapterId,firstPage}:{firstPage?:string;id:string;owner:string;number:string;client:SuwayomiClient;chapterId:number}){
 const target=useRef<HTMLSpanElement>(null)
 const [image,setImage]=useState('')
 useEffect(()=>{
  let stopped=false,url=''
  setImage('')
  if(!target.current||!owner)return
  const io=new IntersectionObserver(([entry])=>{
   if(!entry.isIntersecting)return
   io.disconnect()
   const show=(blob:Blob)=>{if(!stopped){url=URL.createObjectURL(blob);setImage(url)}}
   const key='thumb:'+id
   void cached<Blob|'gone'>(key).then(hit=>{
    if(stopped||hit==='gone')return
    if(hit)return show(hit)
    const slot=nextThumb++%thumbQueues.length
    thumbQueues[slot]=thumbQueues[slot].then(async()=>{
     if(stopped||!target.current)return
     if(target.current.getBoundingClientRect().bottom<0||target.current.getBoundingClientRect().top>innerHeight){io.observe(target.current);return}
     let blob=await loadOfflinePage(id,0,owner).catch(()=>null)
     if(!blob&&!stopped&&navigator.onLine){
      const path=firstPage||(await client.chapterPages(chapterId)).fetchChapterPages.pages[0]
      if(path&&!stopped)blob=await client.image(path)
     }
     if(!blob||stopped)return
     const bitmap=await createImageBitmap(blob)
     const canvas=document.createElement('canvas')
     canvas.width=160;canvas.height=96
     const scale=Math.max(160/bitmap.width,96/bitmap.height)
     canvas.getContext('2d')?.drawImage(bitmap,(160-bitmap.width*scale)/2,(96-bitmap.height*scale)*.27,bitmap.width*scale,bitmap.height*scale)
     bitmap.close()
     canvas.toBlob(b=>{if(b){void remember(key,b);show(b)}},'image/jpeg',.78)
    }).catch(error=>{
     // The source no longer serves that page: keep the number and do not ask again for a day.
     if(/\b(?:404|410)\b/.test(error instanceof Error?error.message:String(error)))void remember(key,'gone')
    })
   })
  })
  io.observe(target.current)
  return ()=>{stopped=true;io.disconnect();if(url)URL.revokeObjectURL(url)}
 },[id,owner,client,chapterId,firstPage])
 return <span className="chapter-thumb" ref={target}>{image?<img className="size-10 object-cover" alt="" src={image}/>:number}</span>
}
