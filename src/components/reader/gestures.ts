import { flushSync } from "react-dom";
import { useLayoutEffect, useRef } from "react";
import { createCurl } from "./curl";

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
type Point = { x: number; y: number };
export function useGestures(
  index: number,
  mode: string,
  style: string,
  rtl: boolean,
  doubleTap: boolean,
  turn: (dir: number) => void,
  toggle: () => void,
  immersive: boolean,
  zoomGestures = true,
) {
  const stage = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const actions = useRef({ turn, toggle });
  actions.current = { turn, toggle };
  const move = useRef((_dir: number) => {});
  const web = mode === "webtoon";
  const curl = useRef<ReturnType<typeof createCurl>>(undefined);
  useLayoutEffect(() => {
    if (style === "curl" && !web && canvas.current && !curl.current)
      curl.current = createCurl(canvas.current);
    const el = stage.current!,
      layer = canvas.current!,
      content = el.firstElementChild as HTMLElement;
    const points = new Map<number, Point>();
    let start = { x: 0, y: 0 },
      last = start,
      time = 0,
      speed = 0,
      frame = 0,
      tap = 0,
      prev = start;
    let zoom = 1,
      x = 0,
      y = 0,
      distance = 0,
      center = start,
      moved = false,
      multi = false,
      offset = 0,
      prepared = false;
    const width = () => el.clientWidth;
    const sign = rtl ? 1 : -1;
    function scale(z: number, point: Point, from = point) {
      z = zoomGestures || doubleTap ? Math.min(6, Math.max(1, z)) : 1;
      const ratio = z / zoom;
      x = clamp(
        point.x - width() / 2 - (from.x - width() / 2 - x) * ratio,
        (width() * (z - 1)) / 2,
      );
      y = clamp(
        point.y -
          el.clientHeight / 2 -
          (from.y - el.clientHeight / 2 - y) * ratio,
        (el.clientHeight * (z - 1)) / 2,
      );
      zoom = z;
      content.style.transform =
        z === 1
          ? ""
          : "translate3d(" + x + "px," + y + "px,0) scale(" + z + ")";
      el.style.touchAction = web && z === 1 ? "pan-y" : "none";
    }
    function draw(v: number, tilt: number) {
      offset = v;
      if (web || style === "instant") return;
      const current = el.querySelector<HTMLElement>('[data-step="0"]')!;
      const target = el.querySelector<HTMLElement>(
        '[data-step="' + Math.sign(v) * sign + '"]',
      );
      const ready = !!v && target && !target.querySelector("[data-wait]");
      const paper =
        style === "curl" &&
        curl.current &&
        ready &&
        !current.querySelector("[data-wait]");
      if (paper) {
        if (!prepared) {
          curl.current!.prepare(current);
          prepared = true;
        }
        curl.current!.paint(v, tilt);
      }
      layer.style.display = paper ? "block" : "none";
      current.style.visibility = paper ? "hidden" : "visible";
      current.style.transform =
        "translate3d(" + (ready ? v * 100 : 0) + "%,0,0)";
      for (const node of el.querySelectorAll<HTMLElement>(
        '[data-step]:not([data-step="0"])',
      )) {
        node.style.visibility = ready && node === target ? "visible" : "hidden";
        if (node === target)
          node.style.transform = paper
            ? "none"
            : "translate3d(" + (v - Math.sign(v)) * 100 + "%,0,0)";
      }
    }
    const tilt = () =>
      clamp(
        (start.y / el.clientHeight - 0.5) * 0.52 -
          ((last.y - start.y) / width()) * 0.28,
        0.27,
      );
    function finish(dir: number) {
      if (frame) return;
      if (web || style === "instant") {
        offset = 0;
        if (dir) actions.current.turn(dir);
        return;
      }
      // No page on that side: the reader decides whether to open another chapter.
      if (dir && !el.querySelector('[data-step="' + dir + '"]')) {
        draw(0, 0);
        prepared = false;
        actions.current.turn(dir);
        return;
      }
      if (!dir && !offset) return;
      const goal = dir * sign,
        origin = offset,
        then = performance.now();
      const duration = Math.max(
        130,
        Math.min(
          315,
          (Math.abs(goal - origin) * 360) / (1 + Math.abs(speed) * 0.4),
        ),
      );
      function tick(now: number) {
        const t = Math.max(0, Math.min(1, (now - then) / duration));
        draw(origin + (goal - origin) * (1 - (1 - t) ** 3), tilt());
        if (t < 1) frame = requestAnimationFrame(tick);
        else {
          frame = 0;
          if (dir) flushSync(() => actions.current.turn(dir));
          draw(0, 0);
          prepared = false;
        }
      }
      frame = requestAnimationFrame(tick);
    }
    move.current = (dir) => {
      if (zoom > 1) scale(1, last);
      speed = 0;
      finish(dir);
    };
    function pair() {
      const [a, b] = points.values();
      return {
        d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
    }
    function down(e: PointerEvent) {
      if (frame || e.button !== 0 || (e.target as Element).closest("button"))
        return;
      if (
        immersive &&
        !document.fullscreenElement &&
        document.fullscreenEnabled &&
        !(window as any).OharaReaderBars
      )
        void document.documentElement.requestFullscreen().catch(() => {});
      el.setPointerCapture(e.pointerId);
      const p = { x: e.clientX, y: e.clientY };
      points.set(e.pointerId, p);
      if (points.size === 1) {
        start = last = p;
        time = e.timeStamp;
        speed = 0;
        moved = multi = false;
      } else {
        multi = true;
        draw(0, 0);
        const { d, mid } = pair();
        distance = d;
        center = mid;
        clearTimeout(tap);
        tap = 0;
      }
    }
    function drag(e: PointerEvent) {
      if (!points.has(e.pointerId)) return;
      const p = { x: e.clientX, y: e.clientY };
      points.set(e.pointerId, p);
      if (points.size > 1) {
        const { d, mid } = pair();
        if (zoomGestures) scale((zoom * d) / distance, mid, center);
        distance = d;
        center = mid;
        return;
      }
      const dx = p.x - start.x,
        dy = p.y - start.y;
      if (Math.hypot(dx, dy) > 6) moved = true;
      if (!moved) return;
      speed = (p.x - last.x) / Math.max(1, e.timeStamp - time);
      time = e.timeStamp;
      if (zoom > 1) scale(zoom, p, last);
      else if (!multi && !web && (offset || Math.abs(dx) > Math.abs(dy)))
        draw(clamp(dx / width(), 1), tilt());
      last = p;
    }
    function up(e: PointerEvent) {
      if (!points.delete(e.pointerId)) return;
      if (points.size) {
        last = points.values().next().value!;
        return;
      }
      if (multi) return;
      if (e.type === "pointercancel") {
        if (offset) finish(0);
        return;
      }
      if (moved) {
        if (offset) {
          if (e.timeStamp - time > 90) speed = 0;
          const projected = offset + (speed * 120) / width();
          finish(
            Math.abs(projected) > 0.24 && projected * offset > 0
              ? Math.sign(offset) * sign
              : 0,
          );
        }
        return;
      }
      if (tap && Math.hypot(prev.x - start.x, prev.y - start.y) < 42) {
        clearTimeout(tap);
        tap = 0;
        scale(zoom > 1 ? 1 : 2.5, start);
        return;
      }
      prev = start;
      const side = start.x / width();
      clearTimeout(tap);
      tap = window.setTimeout(
        () => {
          tap = 0;
          if (web || zoom > 1 || (side > 0.28 && side < 0.72))
            actions.current.toggle();
          else finish(side < 0.5 ? sign : -sign);
        },
        doubleTap ? 230 : 0,
      );
    }
    el.style.touchAction = web ? "pan-y" : "none";
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", drag);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(tap);
      content.style.transform = "";
      if (!web && el.querySelector('[data-step="0"]')) draw(0, 0);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", drag);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [web ? 0 : index, mode, rtl, style, doubleTap, immersive, zoomGestures]);
  return { stage, canvas, move };
}
