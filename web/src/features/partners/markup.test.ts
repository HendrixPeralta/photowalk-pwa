import { describe, expect, it } from "vitest";
import { cropForRatio, cropPixels, dragCorner, FULL_CROP, isFullCrop, MIN_CROP, moveCrop, type CropRect } from "./markup";

/** Width over height in pixels, for a crop on a photo of `aspect`. */
const pixelRatio = (c: CropRect, aspect: number) => (c.w * aspect) / c.h;
const inside = (c: CropRect) => c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9;

describe("crop shapes", () => {
  it("are the largest of their ratio that fits, centred", () => {
    // A 3:2 photo cropped square: full height, two thirds of the width, in the middle.
    const square = cropForRatio(FULL_CROP, 1, 1.5);
    expect(square.h).toBeCloseTo(1);
    expect(square.w).toBeCloseTo(2 / 3);
    expect(square.x).toBeCloseTo(1 / 6);
    expect(pixelRatio(square, 1.5)).toBeCloseTo(1);
    // 16:9 on the same photo: full width, shorter.
    const wide = cropForRatio(FULL_CROP, 16 / 9, 1.5);
    expect(wide.w).toBeCloseTo(1);
    expect(pixelRatio(wide, 1.5)).toBeCloseTo(16 / 9);
    // 4:5 on a portrait 3:4 photo.
    const portrait = cropForRatio(FULL_CROP, 4 / 5, 3 / 4);
    expect(pixelRatio(portrait, 3 / 4)).toBeCloseTo(4 / 5);
    expect(inside(portrait)).toBe(true);
  });

  it("stay centred on the current crop as far as the photo allows", () => {
    const nearLeft = cropForRatio({ x: 0, y: 0, w: 0.2, h: 1 }, 1, 1.5);
    expect(nearLeft.x).toBe(0);
    expect(inside(nearLeft)).toBe(true);
  });

  it("go back to the whole photo when free", () => {
    expect(cropForRatio({ x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, null, 1.5)).toEqual(FULL_CROP);
  });
});

describe("dragging a corner", () => {
  it("moves that corner, the opposite one staying put", () => {
    const c = dragCorner(FULL_CROP, "se", { x: 0.6, y: 0.5 }, null, 1.5);
    expect(c).toEqual({ x: 0, y: 0, w: 0.6, h: 0.5 });
    const nw = dragCorner(FULL_CROP, "nw", { x: 0.25, y: 0.1 }, null, 1.5);
    expect(nw.x).toBeCloseTo(0.25);
    expect(nw.y).toBeCloseTo(0.1);
    expect(nw.x + nw.w).toBeCloseTo(1);
    expect(nw.y + nw.h).toBeCloseTo(1);
  });

  it("never folds the crop past its opposite corner or below the minimum", () => {
    const c = dragCorner({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "se", { x: 0, y: 0 }, null, 1);
    expect(c.w).toBeCloseTo(MIN_CROP);
    expect(c.h).toBeCloseTo(MIN_CROP);
    expect(c.x).toBeCloseTo(0.2);
  });

  it("keeps a ratio, inside the photo, however far the pointer goes", () => {
    const start = cropForRatio(FULL_CROP, 1, 1.5);
    const shrunk = dragCorner(start, "se", { x: 0.4, y: 0.9 }, 1, 1.5);
    expect(pixelRatio(shrunk, 1.5)).toBeCloseTo(1);
    expect(shrunk.x).toBeCloseTo(start.x);
    expect(shrunk.y).toBeCloseTo(0);
    const pulled = dragCorner(shrunk, "se", { x: 5, y: 5 }, 1, 1.5);
    expect(pixelRatio(pulled, 1.5)).toBeCloseTo(1);
    expect(inside(pulled)).toBe(true);
    const wide = dragCorner(FULL_CROP, "ne", { x: 0.9, y: 0.8 }, 16 / 9, 1);
    expect(pixelRatio(wide, 1)).toBeCloseTo(16 / 9);
    expect(inside(wide)).toBe(true);
  });
});

describe("moving the crop", () => {
  it("stays inside the photo", () => {
    expect(moveCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 0.2, -0.05)).toEqual({ x: 0.30000000000000004, y: 0.05, w: 0.5, h: 0.5 });
    expect(moveCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 1, 1)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(moveCrop({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, -1, -1)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
  });
});

describe("crop pixels", () => {
  it("are whole pixels within the photo", () => {
    expect(cropPixels(FULL_CROP, 900, 600)).toEqual({ sx: 0, sy: 0, sw: 900, sh: 600 });
    expect(cropPixels({ x: 1 / 6, y: 0, w: 2 / 3, h: 1 }, 900, 600)).toEqual({ sx: 150, sy: 0, sw: 600, sh: 600 });
    expect(cropPixels({ x: 0.999, y: 0.999, w: 0.5, h: 0.5 }, 900, 600)).toEqual({ sx: 899, sy: 599, sw: 1, sh: 1 });
  });

  it("know the whole photo when they see it", () => {
    expect(isFullCrop(FULL_CROP)).toBe(true);
    expect(isFullCrop({ x: 0, y: 0, w: 0.99, h: 1 })).toBe(false);
  });
});
