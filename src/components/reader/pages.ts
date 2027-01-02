import { useEffect, useRef, useState } from "react";
import { cropMargins } from "./crop";
import { getOfflineChapter, loadOfflinePage } from "@/services/offline/storage";

const device = navigator as Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};
export const slow =
  device.connection?.saveData ||
  /2g|3g/.test(device.connection?.effectiveType || "");
const small = (device.deviceMemory ?? 4) <= 4;
const budget = (small ? 64 : 128) * 1024 * 1024;
type Asset = { url: string; image: HTMLImageElement };
type Loader = (i: number, signal?: AbortSignal) => Promise<Blob>;

export function usePages(
  index: number,
  count: number,
  spread: boolean,
  id: string,
  owner: string,
  offline: boolean,
  load: Loader,
  preload?: number,
  crop = false,
) {
  const latest = useRef(load);
  latest.current = load;
  const [assets, set] = useState(new Map<number, Asset | null>());
  const plan = useRef({ index, spread });
  plan.current = { index, spread };
  const refresh = useRef((_retry?: number) => {});
  useEffect(() => {
    let alive = true,
      queue: number[] = [],
      bytes = 0;
    const pool = new Map<number, Asset | null>(),
      running = new Map<number, AbortController>();
    const local =
      id && !offline
        ? getOfflineChapter(id, owner).catch(() => null)
        : Promise.resolve(null);
    async function fetchOne(i: number, signal: AbortSignal) {
      let blob: Blob | undefined;
      if (offline || (await local)?.status === "complete") {
        try {
          blob = await loadOfflinePage(id, i, owner);
        } catch (e) {
          if (offline || !navigator.onLine) throw e;
        }
      }
      signal.throwIfAborted();
      if (!blob) {
        try {
          blob = await latest.current(i, signal);
        } catch (e) {
          // Image servers stumble for a moment; a missing page stays missing.
          if (signal.aborted || !navigator.onLine || /\b4\d\d\b/.test(e instanceof Error ? e.message : String(e))) throw e;
          await new Promise((r) => setTimeout(r, 1200));
          signal.throwIfAborted();
          blob = await latest.current(i, signal);
        }
      }
      signal.throwIfAborted();
      if (!blob.type.startsWith("image/")) throw Error();
      let image = new Image(),
        url = URL.createObjectURL(blob);
      image.src = url;
      try {
        await image.decode();
        signal.throwIfAborted();
        const cut = crop ? await cropMargins(image, blob).catch(() => blob) : blob;
        if (cut && cut !== blob) {
          URL.revokeObjectURL(url);
          url = URL.createObjectURL(cut);
          image = new Image();
          image.src = url;
          await image.decode();
          signal.throwIfAborted();
        }
      } catch (e) {
        URL.revokeObjectURL(url);
        throw e;
      }
      bytes = Math.max(bytes, 4 * image.naturalWidth * image.naturalHeight);
      pool.set(i, { image, url });
    }
    function schedule(retry?: number) {
      if (!alive) return;
      if (retry != null && pool.get(retry) === null) pool.delete(retry);
      const { index: n, spread: pair } = plan.current;
      const ahead = preload || (slow || small ? 3 : 5);
      const order = pair
        ? [0, 1, 2, 3, -1, -2, 4, 5]
        : [0, 1, -1, 2, 3, -2, 4, 5];
      queue = order
        .filter((d) => d <= ahead)
        .map((d) => n + d)
        .filter((i) => i >= 0 && i < count)
        .slice(
          0,
          Math.max(pair ? 6 : 3, Math.floor(budget / Math.max(1, bytes))),
        );
      for (const [i, c] of running) if (!queue.includes(i)) c.abort();
      let changed = false;
      for (const [i, a] of pool)
        if (!queue.includes(i)) {
          if (a) URL.revokeObjectURL(a.url);
          pool.delete(i);
          changed = true;
        }
      if (changed) set(new Map(pool));
      for (const i of queue) {
        if (running.size >= (!pool.size ? 1 : slow ? 2 : 3)) break;
        if (pool.has(i) || running.has(i)) continue;
        const c = new AbortController();
        running.set(i, c);
        void fetchOne(i, c.signal)
          .catch(() => {
            if (!c.signal.aborted) pool.set(i, null);
          })
          .finally(() => {
            running.delete(i);
            if (!alive) return;
            if (!c.signal.aborted) set(new Map(pool));
            schedule();
          });
      }
    }
    refresh.current = schedule;
    schedule();
    return () => {
      alive = false;
      for (const c of running.values()) c.abort();
      for (const a of pool.values()) if (a) URL.revokeObjectURL(a.url);
    };
  }, [id, count, owner, offline, crop]);
  useEffect(() => refresh.current(), [index, spread]);
  return { assets, retry: (i: number) => refresh.current(i) };
}
