import type { SuwayomiClient } from "@/services/suwayomi/client";
import { genreNames } from "@/services/workText";

type Row = Record<string, unknown>;
export type Reading = { at: number; work: string; title: string; genres: string[] };
export type Summary = { days: { day: string; count: number }[]; month: number; streak: number; best: number; genres: [string, number][]; works: [string, number][] };
const PAGES = 20;
export const DAYS = 30;
const dayOf = (at: number | Date) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const shift = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export async function readings(client: SuwayomiClient): Promise<{ total: number; recent: Reading[] }> {
  const recent: Reading[] = [];
  const total = (await client.graphql<{ chapters: { totalCount: number } }>("query OharaReadTotal{chapters(first:1,filter:{isRead:{equalTo:true}}){totalCount}}")).chapters.totalCount;
  for (let page = 0; page < PAGES; page++) {
    const { nodes, pageInfo } = (await client.graphql<{ chapters: { nodes: Row[]; pageInfo: { hasNextPage: boolean } } }>('query OharaReadings($offset:Int!){chapters(first:100,offset:$offset,filter:{lastReadAt:{greaterThan:"0"}},order:[{by:LAST_READ_AT,byType:DESC}]){pageInfo{hasNextPage} nodes{lastReadAt isRead manga{id title genre}}}}', { offset: page * 100 })).chapters;
    for (const c of nodes) {
      const at = Number(c.lastReadAt), manga = (c.manga || {}) as Row;
      if (c.isRead && at > 0) recent.push({ at: at < 1e11 ? at * 1000 : at, work: String(manga.id), title: String(manga.title || ""), genres: genreNames(manga.genre) });
    }
    if (!pageInfo.hasNextPage) break;
  }
  return { total, recent };
}
const top = (values: string[], size: number) => [...values.reduce((all, v) => all.set(v, (all.get(v) || 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, size);

/** Streaks count days with at least one finished chapter; today may still be empty. */
export function summarize(list: Reading[], now = new Date()): Summary {
  const perDay = new Map<string, number>();
  for (const r of list) { const day = dayOf(r.at); perDay.set(day, (perDay.get(day) || 0) + 1); }
  const days = Array.from({ length: DAYS }, (_, i) => { const day = dayOf(shift(now, i - DAYS + 1)); return { day, count: perDay.get(day) || 0 }; });
  let streak = 0;
  for (let i = perDay.has(dayOf(now)) ? 0 : 1; perDay.has(dayOf(shift(now, -i))); i++) streak++;
  let best = 0;
  for (const day of perDay.keys()) {
    const [y, m, d] = day.split("-").map(Number), start = new Date(y, m - 1, d);
    if (perDay.has(dayOf(shift(start, -1)))) continue;
    let run = 1;
    while (perDay.has(dayOf(shift(start, run)))) run++;
    best = Math.max(best, run);
  }
  const from = days[0].day, month = list.filter((r) => dayOf(r.at) >= from);
  return { days, month: month.length, streak, best, genres: top(month.flatMap((r) => r.genres), 6), works: top(month.map((r) => r.title), 5) };
}
