import { useEffect, useState } from "react";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { loans } from "@/services/suwayomi/borrowed";
import { upNext, type Following } from "@/services/suwayomi/upNext";

type Row = Record<string, unknown>;
/** What follows each finished chapter; asked again only when a position changes. */
export function useUpNext(client: SuwayomiClient, server: string, works: Row[]): Record<string, Following> {
  const lent = works.length ? loans(server) : {};
  const key = works.map((w) => { const c = w.lastReadChapter as Row | undefined; return `${w.id}:${c?.id}:${Boolean(c?.isRead)}:${Boolean(lent[String(w.id)]?.fill)}`; }).join();
  const [next, setNext] = useState<Record<string, Following>>({});
  useEffect(() => {
    let active = true;
    void upNext(client, server, works).then((found) => { if (active) setNext(found); }).catch(() => undefined);
    return () => { active = false; };
  }, [client, server, key]);
  return next;
}
