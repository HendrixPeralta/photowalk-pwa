// Marking up a room photo: freehand pen strokes (and crop geometry, which
// the redesigned viewer doesn't offer), worked out on their own so the viewer
// (RoomPhotoView.tsx) only handles pointers and drawing. Everything is in fractions of the photo (0 to 1 across and down),
// so it holds at any size the photo is shown at and maps straight onto the
// picture when it is exported.

/** The pen colours: red, yellow, white, blue. Bright enough to read on most photos. */
export const PEN_COLORS = ["#ff3b30", "#ffcc00", "#ffffff", "#0a84ff"] as const;

/** Pen width, as a fraction of the photo's long side. */
export const PEN_WIDTH = 0.008;

export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  color: string;
  points: Point[];
}

/** A crop: its top-left corner and size, as fractions of the photo. */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 };

/** The smallest crop, as a fraction of each side, so a handle can't fold it away. */
export const MIN_CROP = 0.08;

export interface CropRatio {
  /** Shown on the chip. */
  label: string;
  /** Width over height in pixels, or null for a free crop. */
  ratio: number | null;
}

export const CROP_RATIOS: readonly CropRatio[] = [
  { label: "Free", ratio: null },
  { label: "1:1", ratio: 1 },
  { label: "4:5", ratio: 4 / 5 },
  { label: "16:9", ratio: 16 / 9 },
];

export type Corner = "nw" | "ne" | "sw" | "se";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * A pixel ratio (width over height) as a ratio of fractions on this photo:
 * a square crop on a 3:2 photo is 2/3 as wide, in fractions, as it is tall.
 */
const fractionRatio = (ratio: number, aspect: number) => ratio / aspect;

/**
 * The largest crop of `ratio` that fits the photo, centred on the current
 * crop's centre as far as it can be. Null ratio: the whole photo.
 * `aspect` is the photo's width over its height.
 */
export function cropForRatio(current: CropRect, ratio: number | null, aspect: number): CropRect {
  if (ratio === null) return FULL_CROP;
  const r = fractionRatio(ratio, aspect);
  const w = r >= 1 ? 1 : r;
  const h = r >= 1 ? 1 / r : 1;
  const cx = current.x + current.w / 2;
  const cy = current.y + current.h / 2;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

/**
 * The crop after dragging one corner to `to`, the opposite corner staying
 * put. With a ratio the crop keeps its shape, growing to whichever side the
 * pointer went further along, and never past the photo's edges.
 */
export function dragCorner(rect: CropRect, corner: Corner, to: Point, ratio: number | null, aspect: number): CropRect {
  const west = corner === "nw" || corner === "sw";
  const north = corner === "nw" || corner === "ne";
  const ax = west ? rect.x + rect.w : rect.x;
  const ay = north ? rect.y + rect.h : rect.y;
  // Room to grow from the anchor towards the dragged corner.
  const maxW = west ? ax : 1 - ax;
  const maxH = north ? ay : 1 - ay;
  let w = clamp(west ? ax - to.x : to.x - ax, MIN_CROP, maxW);
  let h = clamp(north ? ay - to.y : to.y - ay, MIN_CROP, maxH);
  if (ratio !== null) {
    const r = fractionRatio(ratio, aspect);
    if (w / h > r) w = h * r;
    else h = w / r;
    // Too small for the minimum on one side: grow both, within the room there is.
    const grow = Math.max(MIN_CROP / w, MIN_CROP / h, 1);
    w = Math.min(w * grow, maxW, maxH * r);
    h = w / r;
  }
  return { x: west ? ax - w : ax, y: north ? ay - h : ay, w, h };
}

/** The crop moved by (dx, dy), kept inside the photo. */
export function moveCrop(rect: CropRect, dx: number, dy: number): CropRect {
  return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.w), y: clamp(rect.y + dy, 0, 1 - rect.h) };
}

export const isFullCrop = (rect: CropRect) => rect.x <= 0 && rect.y <= 0 && rect.w >= 1 && rect.h >= 1;

/**
 * Draws strokes onto a canvas context showing the photo at `width` by
 * `height`, offset so that fraction (0, 0) of the photo lands at (ox, oy).
 */
export function drawStrokes(
  ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], width: number, height: number, ox = 0, oy = 0,
): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, PEN_WIDTH * Math.max(width, height));
  for (const stroke of strokes) {
    const [first, ...rest] = stroke.points;
    if (!first) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    if (!rest.length) {
      // A tap: a dot.
      ctx.beginPath();
      ctx.arc(ox + first.x * width, oy + first.y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(ox + first.x * width, oy + first.y * height);
    for (const p of rest) ctx.lineTo(ox + p.x * width, oy + p.y * height);
    ctx.stroke();
  }
  ctx.restore();
}

/** The crop in whole pixels of a photo `width` by `height`, at least one pixel each way. */
export function cropPixels(rect: CropRect, width: number, height: number): { sx: number; sy: number; sw: number; sh: number } {
  const sx = Math.round(rect.x * width);
  const sy = Math.round(rect.y * height);
  const sw = Math.max(1, Math.min(width - sx, Math.round(rect.w * width)));
  const sh = Math.max(1, Math.min(height - sy, Math.round(rect.h * height)));
  return { sx, sy, sw, sh };
}

/**
 * The marked-up copy: the cropped part of the photo with the strokes drawn
 * over it, as one canvas, its long side at most `maxDim`.
 */
export function renderMarkup(
  image: CanvasImageSource, width: number, height: number, strokes: readonly Stroke[], crop: CropRect, maxDim: number,
): HTMLCanvasElement {
  const { sx, sy, sw, sh } = cropPixels(crop, width, height);
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
  // The pen is as thick as it looked over the whole photo, wherever the crop is.
  drawStrokes(ctx, strokes, width, height, -sx, -sy);
  return canvas;
}
