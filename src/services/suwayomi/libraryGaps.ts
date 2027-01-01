import type { SuwayomiClient } from "./client";
import { loanOf, missingRanges, type Range } from "./borrowed";
import { allLibrary, libraryChapters } from "./libraryChapters";
import { adoptLoans } from "./sharedLoans";

type Row = Record<string, unknown>;
export type Gap = { work: Row; ranges: Range[]; missing: number[] };
export const numbersIn = (ranges: Range[]) => ranges.flatMap(([a, b]) => Array.from({ length: Math.min(3000, b - a + 1) }, (_, i) => a + i));

/** Every library title whose list skips chapters and is not completed yet. Reads only what the server already knows. */
export async function libraryGaps(client: SuwayomiClient, server: string, signal: AbortSignal): Promise<Gap[]> {
  const works = await allLibrary(client, signal);
  adoptLoans(server, works);
  const numbers = await libraryChapters(client, signal);
  return works.flatMap((work) => {
    if (loanOf(server, work.id)?.fill) return [];
    const ranges = missingRanges(numbers.get(String(work.id)) || []);
    return ranges.length ? [{ work, ranges, missing: numbersIn(ranges) }] : [];
  });
}
