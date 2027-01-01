import { LoaderCircle } from "lucide-react";
import { tr } from "@/i18n";

export type RescueState = { chapter: string; status: "searching" | "none" } | { chapter: string; status: "found"; source: string };
export default function ChapterRescue({ state, onRead }: { state: RescueState; onRead: () => void }) {
  return <div className="chapter-rescue" role="status">
    {state.status === "searching" && <><LoaderCircle size={17} className="animate-spin" /><span>{tr("Buscándolo en tus otras fuentes…", "Looking in your other sources…")}</span></>}
    {state.status === "none" && <span>{tr("Ninguna otra fuente tuya lo tiene.", "None of your other sources has it.")}</span>}
    {state.status === "found" && <><span>{tr("Está en ", "Found in ")}<b>{state.source}</b></span><button type="button" onClick={onRead}>{tr("Leer aquí", "Read it there")}</button></>}
  </div>;
}
