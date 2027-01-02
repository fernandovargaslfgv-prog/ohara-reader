import { applyAppearance } from "@/services/preferences/app";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  BookOpen,
  BookOpenText,
  Smartphone,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Settings,
  Star,
  List,
  Layers,
  StickyNote,
  Zap,
  Download,
  Pause,
  Check,
  EyeOff,
  LoaderCircle,
} from "lucide-react";
import { useI18n } from "@/i18n";
import {
  loadLocalReaderSettings,
  saveReaderOverride,
  type ReaderSettings,
} from "./preferences";
import { usePages, slow } from "./pages";
import { incognito, onIncognito, setIncognito } from "@/services/incognito";
import { hasVolumeKeys, setReading, stopReading } from "@/services/appBridge";
import {
  adjacentChapter,
  type ChapterEdge,
  type ChapterOption,
} from "./chapters";
import { useGestures } from "./gestures";
import "./reader.css";
import {
  beginOfflineChapter,
  chapterKey,
  failOfflineChapter,
  finishOfflineChapter,
  getOfflineChapter,
  loadOfflinePage,
  putOfflinePage,
  removeOfflineChapter,
  saveOfflineProgress,
  type OfflineProvider,
} from "@/services/offline/storage";
type Props = {
  chapterNumber?: string;
  favorite?: boolean;
  onFavorite?: () => void;
  onVisible?: (index: number, done: boolean) => void;
  prefetch?: (id: string, signal: AbortSignal) => void;
  workKey: string;
  title: string;
  pageIndex: number;
  pageCount: number;
  loadPage: (index: number, signal?: AbortSignal) => Promise<Blob>;
  onPageChange: (index: number) => void;
  onClose: () => void;
  offlineIdentity?: {
    ownerId: string;
    provider: OfflineProvider;
    serverId: string;
    sourceId?: string;
    workId: string;
    chapterId: string;
  };
  offlineId?: string;
  offlineOwnerId?: string;
  startPage?: number;
  chapterOptions?: ChapterOption[];
  chapterId?: string;
  /** Resolves to an error message when the chapter could not be opened. */
  onChapterSelect?: (
    id: string,
    edge?: ChapterEdge,
  ) => void | Promise<string | void>;
  /** What is being done about a chapter that failed to open. */
  rescue?: ReactNode;
  /** The page on screen could not be loaded. */
  onBroken?: () => void;
  /** Other source lending the pages of this chapter. */
  via?: string;
};
function retryableDownloadError(error: unknown) {
  if (error instanceof TypeError) return true;
  const message = error instanceof Error ? error.message : String(error);
  const status = message.match(
    /\b(?:HTTP|status|respondió|responded)\D{0,8}(\d{3})\b/i,
  );
  if (status) return Number(status[1]) === 429 || Number(status[1]) >= 500;
  return /network|fetch|timeout|temporar|connection|conexión|red/i.test(
    message,
  );
}

export default function ReaderShell(props: Props) {
  // Keep one history entry across chapter changes and StrictMode remounts.
  useLayoutEffect(() => {
    if (!history.state?.oharaReaderOverlay || location.hash !== "#ohara-reader") {
      history.pushState({ oharaReaderOverlay: true }, "", "#ohara-reader");
    }
  }, []);
  return <Reader key={(props.offlineId || props.chapterId) + ":" + (props.via || "")} {...props} />;
}
function Reader({
  chapterNumber,
  favorite,
  onFavorite,
  onVisible,
  prefetch,
  workKey,
  title,
  pageIndex,
  pageCount,
  loadPage,
  onPageChange,
  onClose,
  offlineIdentity,
  offlineId,
  offlineOwnerId,
  chapterOptions,
  chapterId,
  onChapterSelect,
  rescue,
  onBroken,
  via,
}: Props) {
  const { locale } = useI18n();
  const es = locale === "es";
  const [offlineState, setOfflineState] = useState<
    "none" | "ready" | "downloading" | "paused" | "error"
  >("none");
  const [offlineProgress, setOfflineProgress] = useState(0);
  const stopDownload = useRef(false);
  const cancelDownloadRequested = useRef(false);
  const chapterOfflineId =
    offlineId ||
    (offlineIdentity
      ? chapterKey({
          ...offlineIdentity,
          sourceId: offlineIdentity.sourceId || "",
          chapterId: offlineIdentity.chapterId,
        })
      : "");
  const [settings, setSettings] = useState<ReaderSettings>(() =>
    loadLocalReaderSettings(workKey),
  );

  const [controls, setControls] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const afterSheet = useRef<(() => void) | null>(null);
  const currentOnClose = useRef(onClose);
  const readerBackActive = useRef(false);
  const activeSheet = useRef<"settings" | "chapters" | null>(null);
  currentOnClose.current = onClose;
  useEffect(() => {
    readerBackActive.current = true;
    const handleBack = () => {
      if (activeSheet.current === "settings") {
        activeSheet.current = null;
        setSettingsOpen(false);
        return;
      }
      if (activeSheet.current === "chapters") {
        activeSheet.current = null;
        setChaptersOpen(false);
        afterSheet.current?.();
        afterSheet.current = null;
        return;
      }
      if (!readerBackActive.current) return;
      readerBackActive.current = false;
      currentOnClose.current();
    };
    window.addEventListener("popstate", handleBack);
    return () => {
      window.removeEventListener("popstate", handleBack);
    };
  }, []);
  const closeReader = useCallback(() => {
    if (readerBackActive.current && window.location.hash === "#ohara-reader") {
      window.history.back();
      return;
    }
    currentOnClose.current();
  }, []);
  const openSheet = useCallback((sheet: "settings" | "chapters") => {
    if (activeSheet.current) return;
    activeSheet.current = sheet;
    window.history.pushState(
      { oharaReaderOverlay: true, oharaReaderSheet: sheet },
      "",
      window.location.href,
    );
    setControls(true);
    if (sheet === "settings") setSettingsOpen(true);
    else setChaptersOpen(true);
  }, []);
  const closeSheet = useCallback(() => {
    if (activeSheet.current) {
      window.history.back();
      return;
    }
    setSettingsOpen(false);
    setChaptersOpen(false);
  }, []);
  const downloadChapter = async () => {
    if (!offlineIdentity || !chapterOfflineId || offlineState === "downloading")
      return;
    stopDownload.current = false;
    cancelDownloadRequested.current = false;
    setOfflineState("downloading");
    try {
      const manifest = await beginOfflineChapter({
        id: chapterOfflineId,
        ...offlineIdentity,
        sourceId: offlineIdentity.sourceId || "",
        title,
        pageCount,
        settingsKey: workKey,
      });
      let completed = manifest.pages.length;
      setOfflineProgress(completed);
      for (let index = 0; index < pageCount; index++) {
        if (stopDownload.current) {
          if (cancelDownloadRequested.current) {
            await removeOfflineChapter(
              chapterOfflineId,
              offlineIdentity.ownerId,
            );
            setOfflineState("none");
          } else setOfflineState("paused");
          return;
        }
        if (manifest.pages.some((p) => p.index === index)) continue;
        let blob: Blob;
        let attempts = 0;
        while (true) {
          try {
            blob = await loadPage(index);
            break;
          } catch (error) {
            if (
              ++attempts >= 3 ||
              stopDownload.current ||
              !retryableDownloadError(error)
            )
              throw error;
            await new Promise((r) => setTimeout(r, 500 * attempts));
          }
        }
        await putOfflinePage(chapterOfflineId, index, blob);
        completed++;
        setOfflineProgress(completed);
      }
      await finishOfflineChapter(chapterOfflineId);
      setOfflineState("ready");
    } catch (error) {
      if (stopDownload.current) {
        if (cancelDownloadRequested.current) {
          await removeOfflineChapter(
            chapterOfflineId,
            offlineIdentity?.ownerId,
          );
          setOfflineState("none");
        } else setOfflineState("paused");
        return;
      }
      setOfflineState("error");
      await failOfflineChapter(
        chapterOfflineId,
        error instanceof Error ? error.message : "Download failed",
      ).catch(() => undefined);
    }
  };
  const updateSetting = (patch: Partial<ReaderSettings>) => {
    setSettings((value) => ({ ...value, ...patch }));
    try {
      saveReaderOverride(workKey, patch);
    } catch {
      warn(true);
    }
  };
  const t = (a: string, b: string) => (es ? a : b);
  const web = settings.mode === "webtoon",
    pair = settings.mode === "double",
    rtl = settings.direction === "rtl" && !web;
  useEffect(() => {
    document.documentElement.dataset.reading = "1";
    applyAppearance();
    return () => { delete document.documentElement.dataset.reading; applyAppearance(); };
  }, []);
  const immersive = settings.immersive !== false;
  const owner = offlineIdentity?.ownerId || offlineOwnerId || "";
  const { assets, retry } = usePages(
    pageIndex,
    pageCount,
    pair,
    chapterOfflineId,
    owner,
    !!offlineId,
    loadPage,
    settings.preload,
    // A long strip relies on its blank space.
    !!settings.crop && !web,
  );
  const stuck = assets.get(pageIndex) === null;
  const currentOnBroken = useRef(onBroken);
  currentOnBroken.current = onBroken;
  useEffect(() => {
    if (stuck) currentOnBroken.current?.();
  }, [stuck]);
  const next = (n: number, d: number) =>
    pair
      ? n === 0 && d > 0
        ? 1
        : Math.max(n === 1 && d < 0 ? 0 : -1, n + d * 2)
      : n + d;
  const scroller = useRef<HTMLDivElement>(null);
  const adjacent = (d: number) =>
    adjacentChapter(chapterOptions, chapterId, d);
  const following = adjacent(1);
  const listed = !!chapterOptions?.some((c) => c.id === chapterId);
  const switching = useRef(false);
  const [opening, setOpening] = useState("");
  const [hint, setHint] = useState<{ text: string; retry?: () => void }>();
  useEffect(() => {
    if (!hint || hint.retry) return;
    const timer = setTimeout(() => setHint(undefined), 2600);
    return () => clearTimeout(timer);
  }, [hint]);
  // A failed chapter stops mattering once the reader moves on.
  useEffect(() => setHint(undefined), [pageIndex]);
  async function openOption(option: ChapterOption, edge?: ChapterEdge) {
    if (switching.current) return;
    switching.current = true;
    setHint(undefined);
    setOpening(option.title);
    let problem: string | void;
    try {
      problem = await onChapterSelect?.(option.id, edge);
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
    // On success this reader has already been replaced by the new chapter.
    switching.current = false;
    setOpening("");
    if (problem)
      setHint({ text: problem, retry: () => void openOption(option, edge) });
  }
  const turnChapter = (d: number) => {
    const option = adjacent(d);
    if (option) return void openOption(option, d > 0 ? "start" : "end");
    setHint({
      text: !listed
        ? t("Cargando la lista de capítulos…", "Loading the chapter list…")
        : d < 0
          ? t("Este es el primer capítulo", "This is the first chapter")
          : offlineId
            ? t(
                "No tienes más capítulos descargados",
                "No more downloaded chapters",
              )
            : t(
                "Has llegado al último capítulo disponible",
                "You have reached the latest chapter",
              ),
    });
  };
  const jump = (n: number) => {
    if (switching.current) return;
    if (n < 0 || n >= pageCount) return turnChapter(n < 0 ? -1 : 1);
    if (web) {
      anchor.current = { index: n, fraction: 0 };
      scroller.current?.children[n]?.scrollIntoView({ block: "start" });
    }
    onPageChange(n);
  };
  const { stage, canvas, move } = useGestures(
    pageIndex,
    settings.mode,
    settings.transition || "slide",
    rtl,
    settings.doubleTap !== false,
    (d) => jump(next(pageIndex, d)),
    () => setControls((c) => !c),
    immersive,
    settings.zoomGestures !== false,
  );
  const callbacks = useRef({ onVisible, prefetch });
  callbacks.current = { onVisible, prefetch };
  const [warning, warn] = useState(false);
  const [star, setStar] = useState(
    () => localStorage.getItem("reader.star." + chapterOfflineId) === "1",
  );
  useEffect(() => {
    if (chapterOfflineId)
      void getOfflineChapter(chapterOfflineId, owner)
        .then((m) => {
          if (m?.status === "complete") setOfflineState("ready");
          else if (m?.pages.length) {
            setOfflineProgress(m.pages.length);
            setOfflineState("paused");
          }
        })
        .catch(() => {});
    return () => {
      stopDownload.current = true;
    };
  }, [chapterOfflineId, owner]);
  useEffect(() => {
    const bars = (
      window as Window & {
        OharaReaderBars?: { immersive: (b: boolean) => void };
      }
    ).OharaReaderBars;
    bars?.immersive(immersive);
    return () => {
      bars?.immersive(false);
      if (document.fullscreenElement === document.documentElement)
        void document.exitFullscreen().catch(() => {});
    };
  }, [immersive]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        window.history.back();
        return;
      }
      if (settingsOpen || chaptersOpen || e.target instanceof HTMLInputElement)
        return;
      if (e.key === "ArrowRight" || e.key === "ArrowLeft")
        move.current((e.key === "ArrowRight" ? 1 : -1) * (rtl ? -1 : 1));
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [settingsOpen, chaptersOpen, rtl]);
  const [hidden, setHidden] = useState(incognito);
  useEffect(() => onIncognito(() => setHidden(incognito())), []);
  const keepAwake = settings.keepAwake !== false,
    volumeKeys = !!settings.volumeKeys;
  useEffect(() => {
    // The browser drops its wake lock whenever the page is hidden.
    const apply = () => {
      if (!document.hidden) setReading(keepAwake, volumeKeys);
    };
    apply();
    document.addEventListener("visibilitychange", apply);
    return () => {
      document.removeEventListener("visibilitychange", apply);
      stopReading();
    };
  }, [keepAwake, volumeKeys]);
  const press = useRef((_d: number) => {});
  press.current = (d) => {
    if (settingsOpen || chaptersOpen || switching.current) return;
    const box = scroller.current;
    if (!web || !box) return move.current(d);
    if (d > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2)
      return turnChapter(1);
    box.scrollBy({ top: d * box.clientHeight * 0.8, behavior: "smooth" });
  };
  useEffect(() => {
    const volume = (e: Event) =>
      press.current((e as CustomEvent<number>).detail > 0 ? 1 : -1);
    window.addEventListener("ohara:volume", volume);
    return () => window.removeEventListener("ohara:volume", volume);
  }, []);
  const last =
    pair && pageIndex > 0 ? Math.min(pageCount - 1, pageIndex + 1) : pageIndex;
  const ready = !!assets.get(pageIndex) && !!assets.get(last);
  const [bottom, setBottom] = useState(false);
  const positionKey =
    "reader.scroll." + (chapterOfflineId || workKey + chapterId);
  const sizes = useRef(new Map<number, number>());
  for (const [i, a] of assets)
    if (a) sizes.current.set(i, a.image.naturalWidth / a.image.naturalHeight);
  const anchor = useRef({ index: pageIndex, fraction: 0 });
  const restored = useRef(false);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!web || !box) {
      restored.current = false;
      return;
    }
    if (!restored.current) {
      restored.current = true;
      const [n, f] = (localStorage.getItem(positionKey) || "")
        .split(":")
        .map(Number);
      anchor.current = {
        index: pageIndex,
        fraction: n === pageIndex && f ? f : 0,
      };
    }
    const row = box.children[anchor.current.index] as HTMLElement;
    if (row)
      box.scrollTop =
        row.offsetTop + anchor.current.fraction * row.offsetHeight;
  }, [web, assets, positionKey]);
  function track() {
    const box = scroller.current;
    if (!box) return;
    const final = box.children[pageCount - 1] as HTMLElement;
    const end =
      box.scrollTop + box.clientHeight >=
      final.offsetTop + final.offsetHeight - 2;
    setBottom(end);
    let lo = 0,
      hi = pageCount - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if ((box.children[mid] as HTMLElement).offsetTop <= box.scrollTop + 1)
        lo = mid;
      else hi = mid - 1;
    }
    const i = end ? pageCount - 1 : lo,
      row = box.children[i] as HTMLElement;
    const fraction =
      (box.scrollTop - row.offsetTop) / Math.max(row.offsetHeight, 1);
    anchor.current = { index: i, fraction };
    if (!incognito()) try {
      localStorage.setItem(positionKey, i + ":" + fraction);
    } catch {}
    if (i !== pageIndex) onPageChange(i);
  }
  useLayoutEffect(() => {
    if (web && ready) track();
  }, [web, ready, pageIndex]);
  // Webtoon: keep pulling up once the strip is over to open the next chapter.
  const advance = useRef(() => {});
  advance.current = () => turnChapter(1);
  useEffect(() => {
    const box = scroller.current;
    if (!web || !box) return;
    const over = () => box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    let from: number | null = null,
      pull = 0;
    const begin = (e: TouchEvent) => {
      from = e.touches.length === 1 && over() ? e.touches[0].clientY : null;
      pull = 0;
    };
    const drag = (e: TouchEvent) => {
      if (from === null) return;
      pull = e.touches.length === 1 && over() ? from - e.touches[0].clientY : 0;
    };
    const release = () => {
      if (from !== null && pull > 70) advance.current();
      from = null;
    };
    const drop = () => {
      from = null;
    };
    box.addEventListener("touchstart", begin, { passive: true });
    box.addEventListener("touchmove", drag, { passive: true });
    box.addEventListener("touchend", release);
    box.addEventListener("touchcancel", drop);
    return () => {
      box.removeEventListener("touchstart", begin);
      box.removeEventListener("touchmove", drag);
      box.removeEventListener("touchend", release);
      box.removeEventListener("touchcancel", drop);
    };
  }, [web]);
  const offlineWrite = useRef(Promise.resolve());
  const done = last === pageCount - 1 && (!web || bottom);
  useLayoutEffect(() => {
    if (!ready || (web && pageIndex !== anchor.current.index)) return;
    callbacks.current.onVisible?.(pageIndex, done);
    if (offlineState === "ready" && !incognito())
      offlineWrite.current = offlineWrite.current
        .then(() => saveOfflineProgress(chapterOfflineId, pageIndex, done))
        .catch(() => warn(true));
  }, [pageIndex, ready, offlineState, done]);
  const upcoming =
    pageCount - last <= 3 && ready && !slow && navigator.onLine
      ? adjacent(1)?.id
      : undefined;
  useEffect(() => {
    if (!upcoming) return;
    const c = new AbortController();
    const timer = setTimeout(
      () => callbacks.current.prefetch?.(upcoming, c.signal),
      500,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [upcoming]);
  const renderPage = (i: number) => {
    const a = assets.get(i);
    return a ? (
      <img
        key={i}
        alt={t("Página ", "Page ") + (i + 1)}
        src={a.url}
        draggable={false}
      />
    ) : (
      <div data-wait key={i}>
        {a === null ? (
          <div className="oh-broken">
            <p>{t("La fuente no envía esta página.", "The source is not sending this page.")}</p>
            <button onClick={() => retry(i)}>{t("Reintentar", "Retry")}</button>
            {i === pageIndex && rescue}
          </div>
        ) : (
          <LoaderCircle className="animate-spin" />
        )}
      </div>
    );
  };
  const label = chapterNumber != null ? "#" + chapterNumber : title;
  const fav = onFavorite ? favorite : star;
  const button = (side: number, chapter = false) => {
    const d = rtl ? -side : side,
      option = adjacent(d);
    const Icon = chapter
      ? side < 0
        ? ChevronsLeft
        : ChevronsRight
      : side < 0
        ? ChevronLeft
        : ChevronRight;
    const n = next(pageIndex, d);
    return (
      <button
        aria-label={
          chapter
            ? d > 0
              ? t("Capítulo siguiente", "Next chapter")
              : t("Capítulo anterior", "Previous chapter")
            : d > 0
              ? t("Página siguiente", "Next page")
              : t("Página anterior", "Previous page")
        }
        disabled={!!opening || (!option && (chapter || n < 0 || n >= pageCount))}
        onClick={() =>
          chapter ? option && void openOption(option) : move.current(d)
        }
      >
        <Icon />
      </button>
    );
  };
  const choice = (
    Icon: typeof Star,
    name: string,
    sub: string,
    active: boolean,
    patch: Partial<ReaderSettings>,
  ) => (
    <button
      className="or-choice"
      aria-pressed={active}
      onClick={() => updateSetting(patch)}
    >
      <Icon />
      <span>
        {name}
        <small>{sub}</small>
      </span>
      <i />
    </button>
  );
  const toggle = (
    key:
      | "doubleTap"
      | "immersive"
      | "counter"
      | "mode"
      | "keepAwake"
      | "volumeKeys"
      | "crop",
    name: string,
  ) => {
    const checked =
      key === "mode"
        ? pair
        : key === "volumeKeys" || key === "crop"
          ? !!settings[key]
          : settings[key] !== false;
    return (
      <button
        className="or-toggle"
        role="switch"
        aria-checked={checked}
        onClick={() =>
          updateSetting(
            key === "mode"
              ? { mode: pair ? "single" : "double" }
              : { [key]: !checked },
          )
        }
      >
        {name}
        <i />
      </button>
    );
  };
  const transition = settings.transition || "slide";
  return createPortal(
    <div className={"oh-reader" + (settings.dim ? " is-dim" : "")}>
      <div ref={stage} className="oh-stage">
        {web ? (
          <div ref={scroller} className="oh-strip" onScroll={track}>
            {Array.from({ length: pageCount }, (_, i) => (
              <div
                key={i}
                data-page={i}
                style={{ aspectRatio: String(sizes.current.get(i) || 0.68) }}
              >
                {renderPage(i)}
              </div>
            ))}
            <div className="oh-next">
              {following ? (
                <button onClick={() => turnChapter(1)}>
                  <span>
                    <small>{t("Siguiente capítulo", "Next chapter")}</small>
                    {following.title}
                  </span>
                  <ChevronRight />
                </button>
              ) : (
                listed && (
                  <small>{t("No hay más capítulos", "No more chapters")}</small>
                )
              )}
            </div>
          </div>
        ) : (
          <div className="oh-deck">
            {[-1, 0, 1].map((step) => {
              const n = step ? next(pageIndex, step) : pageIndex;
              if (n < 0 || n >= pageCount) return null;
              return (
                <div
                  key={step}
                  data-step={step}
                  aria-hidden={!!step}
                  style={{
                    flexDirection: rtl ? "row-reverse" : "row",
                    visibility: step ? "hidden" : "visible",
                    transform: "none",
                  }}
                >
                  {renderPage(n)}
                  {pair && n > 0 && n + 1 < pageCount && renderPage(n + 1)}
                </div>
              );
            })}
          </div>
        )}
        <canvas ref={canvas} />
      </div>
      {controls && (
        <>
          <div className="oh-top">
            <button aria-label={t("Volver", "Back")} onClick={closeReader}>
              <ArrowLeft />
            </button>
            <strong>
              {label}
              {via && <small>{t("Desde ", "From ") + via}</small>}
            </strong>
            {hidden && (
              <span className="oh-incognito" role="status">
                <EyeOff />
                {t("Incógnito", "Incognito")}
              </span>
            )}
            <button
              aria-label={t("Favorito", "Favorite")}
              aria-pressed={!!fav}
              onClick={() => {
                if (onFavorite) return onFavorite();
                localStorage.setItem(
                  "reader.star." + chapterOfflineId,
                  star ? "0" : "1",
                );
                setStar(!star);
              }}
            >
              <Star fill={fav ? "currentColor" : "none"} />
            </button>
            <button
              aria-label={t("Ajustes del lector", "Reader settings")}
              onClick={() => openSheet("settings")}
            >
              <Settings />
            </button>
            <button
              aria-label={t("Capítulos", "Chapters")}
              onClick={() => openSheet("chapters")}
            >
              <List />
            </button>
          </div>
          <div className="oh-bottom">
            {settings.progressBar !== false && <input
              className="or-reader-progress-range"
              type="range"
              dir={rtl ? "rtl" : "ltr"}
              aria-label={t("Progreso del capítulo", "Chapter progress")}
              min={0}
              max={pageCount - 1}
              value={pageIndex}
              style={{
                background:
                  "linear-gradient(to " + (rtl ? "left" : "right") + ",var(--red) " +
                  (100 * pageIndex) / Math.max(1, pageCount - 1) +
                  "%,#555 0) center / 100% 4px no-repeat",
              }}
              onChange={(e) => jump(+e.target.value)}
            />}
            <div>
              {button(-1, true)}
              {button(-1)}
              {settings.counter !== false && (
                <b>
                  {pageIndex + 1}
                  {last !== pageIndex ? "–" + (last + 1) : ""}{" "}
                  <span>/ {pageCount}</span>
                </b>
              )}
              {button(1)}
              {button(1, true)}
            </div>
          </div>
        </>
      )}
      {opening ? (
        <div className="oh-hint" role="status">
          <LoaderCircle className="animate-spin" />
          <span>
            {t("Abriendo ", "Opening ")}
            {opening}…
          </span>
        </div>
      ) : (
        hint && (
          <div className="oh-hint" role="status">
            <span>{hint.text}</span>
            {hint.retry && (
              <>
                <button onClick={hint.retry}>{t("Reintentar", "Retry")}</button>
                <button onClick={() => setHint(undefined)}>
                  {t("Cerrar", "Close")}
                </button>
                {rescue}
              </>
            )}
          </div>
        )
      )}
      {warning && (
        <div role="alert">{t("Error al guardar", "Save failed")}</div>
      )}
      {(settingsOpen || chaptersOpen) && (
        <div className="oh-mask" onClick={closeSheet}>
          <div
            className="oh-panel"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="oh-heading">
              <button
                autoFocus
                aria-label={t("Volver", "Back")}
                onClick={closeSheet}
              >
                <ArrowLeft />
              </button>
              {settingsOpen
                ? t("Ajustes del lector", "Reader settings")
                : t("Capítulos", "Chapters")}
            </div>
            {settingsOpen ? (
              <>
                <h3>{t("Modo de lectura", "Reading mode")}</h3>
                {choice(
                  BookOpenText,
                  "Manga",
                  t("Derecha a izquierda", "Right to left"),
                  rtl,
                  { mode: pair ? "double" : "single", direction: "rtl" },
                )}
                {choice(
                  BookOpen,
                  t("Occidental", "Western"),
                  t("Izquierda a derecha", "Left to right"),
                  !rtl && !web,
                  { mode: pair ? "double" : "single", direction: "ltr" },
                )}
                {choice(
                  Smartphone,
                  "Webtoon",
                  t(
                    "Desplazamiento vertical continuo",
                    "Continuous vertical scrolling",
                  ),
                  web,
                  { mode: "webtoon" },
                )}
                {!web && (
                  <>
                    <h3>{t("Transición de página", "Page transition")}</h3>
                    {choice(
                      Layers,
                      t("Deslizamiento", "Slide"),
                      t(
                        "Las páginas siguen el gesto",
                        "Pages follow your swipe",
                      ),
                      transition === "slide",
                      { transition: "slide" },
                    )}
                    {choice(
                      StickyNote,
                      t("Papel 3D", "3D paper"),
                      t("Pliegue y sombras", "Curl and shadows"),
                      transition === "curl",
                      { transition: "curl" },
                    )}
                    {choice(
                      Zap,
                      t("Instantáneo", "Instant"),
                      t("Sin animación", "No animation"),
                      transition === "instant",
                      { transition: "instant" },
                    )}
                  </>
                )}
                <div className="oh-switches">
                  {!web &&
                    toggle(
                      "crop",
                      t("Recortar márgenes blancos", "Crop white margins"),
                    )}
                  {toggle(
                    "keepAwake",
                    t("Mantener la pantalla encendida", "Keep screen on"),
                  )}
                  {hasVolumeKeys() &&
                    toggle(
                      "volumeKeys",
                      t(
                        "Pasar página con el volumen",
                        "Turn pages with volume keys",
                      ),
                    )}
                  <button
                    className="or-toggle"
                    role="switch"
                    aria-checked={hidden}
                    onClick={() => setIncognito(!hidden)}
                  >
                    {t("Modo incógnito", "Incognito mode")}
                    <i />
                  </button>
                  {!web && toggle("mode", t("Páginas dobles", "Double pages"))}
                  {toggle(
                    "doubleTap",
                    t("Doble toque para ampliar", "Double tap to zoom"),
                  )}
                  {toggle(
                    "counter",
                    t("Mostrar número de página", "Show page number"),
                  )}
                  {toggle(
                    "immersive",
                    t("Ocultar barras del sistema", "Hide system bars"),
                  )}
                </div>
              </>
            ) : (
              <>
                {offlineIdentity && (
                  <button
                    className="or-choice"
                    disabled={offlineState === "ready"}
                    onClick={() => {
                      if (offlineState === "downloading")
                        stopDownload.current = true;
                      else void downloadChapter();
                    }}
                  >
                    {offlineState === "ready" ? (
                      <Check />
                    ) : offlineState === "downloading" ? (
                      <Pause />
                    ) : (
                      <Download />
                    )}
                    {offlineState === "ready"
                      ? t("Descargado", "Downloaded")
                      : offlineState === "downloading"
                        ? t("Pausar", "Pause")
                        : offlineState === "error"
                          ? t("Reintentar", "Retry")
                          : t("Descargar capítulo", "Download chapter")}{" "}
                    {offlineProgress > 0 && offlineProgress + "/" + pageCount}
                  </button>
                )}
                {offlineState === "downloading" && (
                  <button
                    className="or-choice"
                    onClick={() => {
                      cancelDownloadRequested.current = true;
                      stopDownload.current = true;
                    }}
                  >
                    {t("Cancelar descarga", "Cancel download")}
                  </button>
                )}
                {chapterOptions
                  ?.slice()
                  .reverse()
                  .map((c) => (
                    <button
                      key={c.id}
                      className="or-choice"
                      aria-pressed={chapterId === c.id}
                      ref={(node) => {
                        if (node && chapterId === c.id)
                          node.scrollIntoView({ block: "center" });
                      }}
                      onClick={() => {
                        if (c.id !== chapterId) afterSheet.current = () => void openOption(c);
                        closeSheet();
                      }}
                    >
                      {c.title}
                    </button>
                  ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
