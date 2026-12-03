// The images a photo can be shared as: the photo itself, or the photo with its
// composition guide drawn on. Browser-only.

import type { Overlay } from "@/state/types";
import { drawGuides } from "./analysis/drawGuides";
import { canvasToBlob, drawToCanvas, type DrawableImage } from "./image";
import { fileStamp } from "./sheet";

/** Big enough for Instagram and a phone screen, small enough to send quickly. */
export const SHARE_MAX_DIM = 2560;
/**
 * Lines are scaled as if the photo were shown this many pixels across, about
 * a phone's width in a feed, so the guide reads as boldly as it does in the app.
 */
const GUIDE_VIEW_WIDTH = 640;

/** A share-ready file name, e.g. "photoeye_20261203_101500.jpg". */
export function shareName(kind: "photo" | "guide"): string {
  return `photoeye_${kind === "guide" ? "guide_" : ""}${fileStamp(new Date())}.jpg`;
}

async function toFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.92);
  return new File([blob], name, { type: "image/jpeg" });
}

/** The photo alone, at most SHARE_MAX_DIM on its long side. */
export function photoFile(image: DrawableImage): Promise<File> {
  return toFile(drawToCanvas(image, SHARE_MAX_DIM), shareName("photo"));
}

/** The photo with the composition guide drawn over it, lines scaled to the photo. */
export function photoWithGuideFile(image: DrawableImage, overlay: Overlay): Promise<File> {
  const canvas = drawToCanvas(image, SHARE_MAX_DIM);
  const guide = document.createElement("canvas");
  guide.width = canvas.width;
  guide.height = canvas.height;
  drawGuides(guide, overlay, Math.max(1, Math.max(canvas.width, canvas.height) / GUIDE_VIEW_WIDTH));
  canvas.getContext("2d")!.drawImage(guide, 0, 0);
  return toFile(canvas, shareName("guide"));
}

/** A stored photo as it is, without decoding and re-encoding it. */
export function storedPhotoFile(blob: Blob): File {
  return new File([blob], shareName("photo"), { type: blob.type || "image/jpeg" });
}

/** A stored photo with a guide drawn on: decoded first, then built like photoWithGuideFile. */
export async function storedPhotoWithGuideFile(blob: Blob, overlay: Overlay): Promise<File> {
  const bitmap = await createImageBitmap(blob);
  try {
    return await photoWithGuideFile(bitmap, overlay);
  } finally {
    bitmap.close();
  }
}
