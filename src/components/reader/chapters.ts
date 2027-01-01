export type ChapterOption = {
  id: string;
  title: string;
  number?: number;
  /** Scanlator. The same number from another group is the same chapter again. */
  group?: string;
};
export type ChapterEdge = "start" | "end";

/** Next (1) or previous (-1) chapter; `options` goes from oldest to newest. */
export function adjacentChapter(
  options: ChapterOption[] | undefined,
  id: string | undefined,
  dir: number,
): ChapterOption | undefined {
  const at = options?.findIndex((c) => c.id === id) ?? -1;
  if (!options || at < 0) return undefined;
  const here = options[at];
  const numbered = (c: ChapterOption) => c.number != null && c.number >= 0;
  for (let i = at + dir; i >= 0 && i < options.length; i += dir) {
    const first = options[i];
    if (!numbered(here) || !numbered(first)) return first;
    if (first.number === here.number && first.group !== here.group) continue;
    // Several groups may publish that number: stay with the one being read.
    for (
      let j = i;
      j >= 0 && j < options.length && options[j].number === first.number;
      j += dir
    )
      if (options[j].group === here.group) return options[j];
    return first;
  }
  return undefined;
}
