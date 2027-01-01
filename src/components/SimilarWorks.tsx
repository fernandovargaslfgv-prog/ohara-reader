import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { tr } from "@/i18n";
import { similarTo, type Similar } from "@/services/catalog/similar";

export default function SimilarWorks({ title }: { title: string }) {
  const [list, setList] = useState<Similar[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const run = new AbortController();
    setList(null); setFailed(false);
    similarTo(title, run.signal).then(setList).catch(() => { if (!run.signal.aborted) setFailed(true); });
    return () => run.abort();
  }, [title, attempt]);
  return <section className="similar">
    {!list && !failed && <p role="status"><LoaderCircle size={17} className="animate-spin" />{tr("Buscando obras parecidas…", "Looking for similar titles…")}</p>}
    {failed && <p role="alert">{tr("AniList no respondió.", "AniList did not answer.")}<button type="button" onClick={() => retry((n) => n + 1)}>{tr("Reintentar", "Retry")}</button></p>}
    {list?.length === 0 && <p>{tr("AniList no tiene recomendaciones para esta obra.", "AniList has no recommendations for this title.")}</p>}
    {!!list?.length && <>
      <div>{list.map((work) => <a key={work.id} href={"/?view=search&q=" + encodeURIComponent(work.search)}>
        <img src={work.cover} alt="" loading="lazy" referrerPolicy="no-referrer" /><strong>{work.title}</strong><small>{work.note}</small></a>)}</div>
      <p>{tr("Recomendadas por lectores de AniList. Toca una para buscarla en tus fuentes.", "Recommended by AniList readers. Tap one to find it in your sources.")}</p>
    </>}
  </section>;
}
