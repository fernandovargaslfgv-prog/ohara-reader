import { ChevronRight } from "lucide-react";
import { tr } from "@/i18n";
import SuwayomiImage from "@/components/SuwayomiImage";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { upToDate, type Following } from "@/services/suwayomi/upNext";
import { chapterText, imagePath, percent } from "@/services/workText";

type Row = Record<string, unknown>;
/** A finished chapter is never offered again: the card shows the next one, or that the work is up to date. */
export default function ContinueRail({ client, url, works, next, onRead, onOpen }: { client: SuwayomiClient; url: string; works: Row[]; next: Record<string, Following>; onRead: (work: Row, chapter: Row) => void; onOpen: (work: Row) => void }) {
  const label = tr("Continuar leyendo", "Continue reading");
  const cards = works.slice(0, 12).map((work) => {
    const last = work.lastReadChapter as Row;
    const following = last.isRead ? next[String(work.id)] : undefined;
    return { work, chapter: following?.next || last, done: following?.next === null, unread: following?.unread || 0 };
  }).sort((a, b) => Number(a.done) - Number(b.done));
  return <section className="or-home-continue" aria-label={label}>
    <div className="or-home-section-heading"><h2>{label}</h2></div>
    <div className="or-home-continue__rail">{cards.map(({ work, chapter, done, unread }) => {
      const title = String(work.title || ""), progress = done ? null : percent(chapter);
      return <button type="button" key={String(work.id)} onClick={() => done ? onOpen(work) : onRead(work, chapter)} className="or-continue-card" aria-label={`${done ? tr("Al día", "Up to date") : label} ${title}`}>
        <span className="or-continue-card__cover"><SuwayomiImage client={client} path={imagePath(work.thumbnailUrl, url)} alt={title || "Manga"} className="h-full w-full object-cover" /></span>
        <span className="or-continue-card__copy">
          <span className="or-continue-card__title">{title}</span>
          <span className={"or-continue-card__chapter" + (done ? " is-done" : "")}>{done ? upToDate(unread) : chapterText(chapter)}</span>
          {progress !== null && <span className="or-continue-card__progress" role="progressbar" aria-label={tr("Progreso de lectura", "Reading progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></span>}
          <span className="or-continue-card__action">{tr("Seguir leyendo", "Continue reading")} <ChevronRight size={15} /></span>
        </span>
      </button>;
    })}</div>
  </section>;
}
