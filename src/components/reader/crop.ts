export type Box = { x: number; y: number; w: number; h: number };
const TOLERANCE = 28, NOISE = 0.006, LIMIT = 0.3;

/** The drawn area of an RGBA thumbnail, or null when there is no clean margin worth removing. */
export function contentBox(data: ArrayLike<number>, w: number, h: number): Box | null {
  const grey = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  };
  // Scans one side inwards while its lines stay one flat, near-white or near-black colour.
  const margin = (length: number, across: number, at: (line: number, along: number) => number) => {
    const first = Array.from({ length: across }, (_, k) => at(0, k)).sort((a, b) => a - b);
    const paper = first[across >> 1];
    if (paper > 32 && paper < 223) return 0;
    const most = Math.floor(length * LIMIT);
    let line = 0;
    for (; line < most; line++) {
      let marks = 0;
      for (let k = 0; k < across; k++) if (Math.abs(at(line, k) - paper) > TOLERANCE) marks++;
      if (marks > across * NOISE) break;
    }
    // Reaching the limit means an almost empty page: leave it whole.
    return line >= most ? 0 : Math.max(0, line - 1);
  };
  const top = margin(h, w, (l, k) => grey(k, l)), bottom = margin(h, w, (l, k) => grey(k, h - 1 - l));
  const left = margin(w, h, (l, k) => grey(l, k)), right = margin(w, h, (l, k) => grey(w - 1 - l, k));
  if ((left + right) / w < 0.02 && (top + bottom) / h < 0.02) return null;
  return { x: left / w, y: top / h, w: 1 - (left + right) / w, h: 1 - (top + bottom) / h };
}

/** Returns the page without its margins, or the same blob when nothing can be removed. */
export async function cropMargins(image: HTMLImageElement, blob: Blob): Promise<Blob> {
  const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)));
  const h = (canvas.height = Math.max(1, Math.round(image.naturalHeight * scale)));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return blob;
  ctx.drawImage(image, 0, 0, w, h);
  const box = contentBox(ctx.getImageData(0, 0, w, h).data, w, h);
  if (!box) return blob;
  canvas.width = Math.round(image.naturalWidth * box.w);
  canvas.height = Math.round(image.naturalHeight * box.h);
  canvas.getContext("2d")!.drawImage(image, -Math.round(image.naturalWidth * box.x), -Math.round(image.naturalHeight * box.y));
  return new Promise((done) => canvas.toBlob((out) => done(out || blob), "image/jpeg", 0.95));
}
