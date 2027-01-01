import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { tr } from "@/i18n";
import type { SuwayomiClient } from "@/services/suwayomi/client";
import { findFilling, type Filling } from "@/services/suwayomi/rescue";
import { rangeText, type Loan, type Range } from "@/services/suwayomi/borrowed";

/** Chapters the source skips, and where to get them. Nothing is searched until the reader asks. */
export default function ChapterGaps({ client, server, title, sourceId, ranges, loan, onAdd, onRemove }: {
  client: SuwayomiClient; server: string; title: string; sourceId: string; ranges: Range[]; loan?: Loan; onAdd: (found: Filling) => void; onRemove: () => void;
}) {
  const [state, setState] = useState<"idle" | "searching" | "none">("idle");
  const [found, setFound] = useState<Filling | null>(null);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  const numbers = ranges.flatMap(([a, b]) => Array.from({ length: Math.min(3000, b - a + 1) }, (_, i) => a + i));
  function search() {
    const controller = run.current = new AbortController();
    setState("searching"); setFound(null);
    void findFilling(client, server, { title, sourceId }, numbers, controller.signal).catch(() => null).then((hit) => {
      if (!controller.signal.aborted) { setFound(hit); setState(hit ? "idle" : "none"); }
    });
  }
  if (!loan && !numbers.length) return null;
  return <div className="chapter-gaps" role="status">
    {loan && <p><span>{tr("Completado con ", "Completed from ")}<b>{loan.source}</b></span><button type="button" onClick={onRemove}>{tr("Quitar", "Remove")}</button></p>}
    {numbers.length > 0 && <p><span>{numbers.length === 1 ? tr("Falta el capítulo ", "Missing chapter ") : tr(`Faltan ${numbers.length} capítulos: `, `${numbers.length} chapters missing: `)}{rangeText(ranges)}</span>
      {!loan && state === "idle" && !found && <button type="button" onClick={search}>{tr("Buscarlos", "Find them")}</button>}</p>}
    {state === "searching" && <p><LoaderCircle size={17} className="animate-spin" /><span>{tr("Buscando en tus otras fuentes…", "Looking in your other sources…")}</span></p>}
    {state === "none" && <p><span>{tr("Ninguna otra fuente tuya los tiene.", "None of your other sources has them.")}</span></p>}
    {found && !loan && <p><span><b>{found.source}</b>{tr(` tiene ${found.has} de ${numbers.length}`, ` has ${found.has} of ${numbers.length}`)}</span><button type="button" onClick={() => onAdd(found)}>{tr("Añadirlos", "Add them")}</button></p>}
  </div>;
}
