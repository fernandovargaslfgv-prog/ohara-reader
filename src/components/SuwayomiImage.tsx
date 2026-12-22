import { memo, useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { SuwayomiClient } from '@/services/suwayomi/client';

type Props = { client: SuwayomiClient; path: string | null; alt: string; className: string };

/** Authenticated, lazy Suwayomi image loader shared by covers, icons and reader artwork. */
function SuwayomiImage({ client, path, alt, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(!path);

  useEffect(() => {
    let active = true;
    setNearViewport(false);
    setSrc('');
    setFailed(!path);
    const node = container.current;
    if (!path || !node) return;
    if (!('IntersectionObserver' in window)) {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        if (active) setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: '160px 0px' });
    observer.observe(node);
    return () => { active = false; observer.disconnect(); };
  }, [path]);

  useEffect(() => {
    if (!path || !nearViewport || failed) return;
    let active = true;
    const request=new AbortController();
    let objectUrl = '';
    void (async () => {
      for (let attempt = 0; attempt < 2 && active; attempt++) {
        try {
          const blob = await client.image(path,request.signal,true);
          objectUrl = URL.createObjectURL(blob);
          if (active) setSrc(objectUrl);
          else URL.revokeObjectURL(objectUrl);
          return;
        } catch {
          if (attempt === 0) await new Promise(resolve => window.setTimeout(resolve, 220));
        }
      }
      if (active) setFailed(true);
    })();
    return () => { active = false; request.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [client, path, nearViewport, failed]);

  return <div ref={container} role="img" aria-label={alt} className={`${className} relative grid place-items-center overflow-hidden bg-[#111318] ${failed ? 'or-image-placeholder' : ''}`}>
    {src && !failed ? <img src={src} alt="" decoding="async" onError={() => { setFailed(true); setSrc(''); }} className="absolute inset-0 h-full w-full object-cover" /> : <>
      <span className={`absolute inset-0 ${nearViewport && !failed ? 'animate-pulse bg-white/[.025]' : 'bg-[#111318]'}`} aria-hidden="true" />
      <span className="relative z-[1] grid size-10 place-items-center bg-white/[.05] text-red-300" aria-hidden="true"><BookOpen size={19} /></span>
    </>}
  </div>;
}

export default memo(SuwayomiImage);
