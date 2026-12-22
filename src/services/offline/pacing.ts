// Sources throttle or ban clients that request too much, too fast.
export const GROUP_SIZE = 5;
export const RETRY_BASE_MS = 2_000;
export const MAX_FAILURES_IN_A_ROW = 3;

/** Downloads start at the normal pace and drop to the careful one as soon as a source complains. */
export const PACES = {
  normal: { pagesAtOnce: 3, pagePause: 100, chapterPause: 1_500, groupPause: 15_000 },
  careful: { pagesAtOnce: 1, pagePause: 200, chapterPause: 3_000, groupPause: 30_000 },
};
export type Pace = (typeof PACES)[keyof typeof PACES];

/** Wait before the next chapter, given how many have already hit the source. */
export const pauseAfter = (fetched: number, pace: Pace) =>
  fetched === 0 ? 0 : fetched % GROUP_SIZE === 0 ? pace.groupPause : pace.chapterPause;
