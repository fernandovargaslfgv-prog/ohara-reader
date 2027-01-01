import { useEffect, useState } from "react";
import { tr, useI18n } from "@/i18n";
import { Label } from "@/components/settings/controls";
import { SuwayomiClient } from "@/services/suwayomi/client";
import { loadSuwayomiServers } from "@/services/suwayomi/servers";
import { readings, summarize, type Summary } from "@/services/stats";
import "./stats.css";

const count = (n: number) => n === 1 ? tr("1 capítulo", "1 chapter") : tr(`${n} capítulos`, `${n} chapters`);
function Ranking({ rows }: { rows: [string, number][] }) {
  const most = Math.max(1, ...rows.map(([, n]) => n));
  return <ul className="stat-ranking">{rows.map(([name, n]) => <li key={name}><span>{name}</span><b>{n}</b><i style={{ width: `${n / most * 100}%` }} /></li>)}</ul>;
}
export default function Stats() {
  const { locale } = useI18n();
  const [data, setData] = useState<(Summary & { total: number }) | null>(null);
  const [message, setMessage] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    const server = loadSuwayomiServers()[0];
    if (!server) { setMessage(tr("Conecta primero un servidor.", "Connect a server first.")); return; }
    let active = true;
    void readings(new SuwayomiClient(server)).then(({ total, recent }) => { if (active) setData({ total, ...summarize(recent) }); })
      .catch((error) => { if (active) setMessage(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; };
  }, []);
  if (message) return <p role="alert" className="st-note">{message}</p>;
  if (!data) return <p role="status" className="st-note">{tr("Cargando…", "Loading…")}</p>;
  const date = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(locale, { day: "numeric", month: "short" }); };
  const most = Math.max(1, ...data.days.map((d) => d.count)), shown = picked === null ? null : data.days[picked];
  const days = (n: number) => n === 1 ? tr("1 día", "1 day") : tr(`${n} días`, `${n} days`);
  return <div className="stats">
    <dl className="stat-tiles">
      <div><dt>{tr("Leídos en total", "Read in total")}</dt><dd>{data.total.toLocaleString(locale)}</dd></div>
      <div><dt>{tr("Racha actual", "Current streak")}</dt><dd>{days(data.streak)}</dd></div>
      <div><dt>{tr("Mejor racha", "Best streak")}</dt><dd>{days(data.best)}</dd></div>
    </dl>
    <Label>{tr("Últimos 30 días", "Last 30 days")}</Label>
    <section className="stat-days">
      <p role="status">{shown ? <><b>{date(shown.day)}</b> · {count(shown.count)}</> : count(data.month)}</p>
      <div className="stat-bars" onPointerLeave={() => setPicked(null)}>{data.days.map((d, i) => <button type="button" key={d.day} aria-label={`${date(d.day)}: ${count(d.count)}`} aria-pressed={picked === i} onPointerEnter={() => setPicked(i)} onFocus={() => setPicked(i)} onClick={() => setPicked(i)}><i style={{ height: d.count ? `max(4px,${d.count / most * 100}%)` : 0 }} /></button>)}</div>
      <footer><span>{date(data.days[0].day)}</span><span>{tr("hoy", "today")}</span></footer>
    </section>
    {data.genres.length > 0 && <><Label>{tr("Géneros que más lees", "Genres you read most")}</Label><Ranking rows={data.genres} /></>}
    {data.works.length > 0 && <><Label>{tr("Obras más leídas", "Most read titles")}</Label><Ranking rows={data.works} /></>}
    <p className="st-note">{tr("Según tu historial de Suwayomi. Los capítulos marcados a mano cuentan en el total, pero no tienen fecha.", "From your Suwayomi history. Chapters marked by hand count in the total but have no date.")}</p>
  </div>;
}
