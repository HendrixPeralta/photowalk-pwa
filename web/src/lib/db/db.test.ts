// @vitest-environment node
// Node's own Blob and structuredClone, because fake-indexeddb can't clone
// jsdom's Blob (it comes from another realm). Browsers have no such issue.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORE_IMAGES, STORE_INBOX, DB_NAME } from "./schema";
import { allImageIds, clearImages, deleteImage, getImage, getThumb, imageUrl, openDb, putImage, takeSharedFiles, thumbUrl } from "./index";

// Node has no canvas, so the thumbnail maker is a stand-in that tags its input.
const makeThumbnail = vi.hoisted(() => vi.fn(async (blob: Blob): Promise<Blob | null> => new Blob(["thumb:", blob])));
vi.mock("@/lib/image", () => ({ makeThumbnail }));

/** Writes a photo straight into the store, like one saved before thumbnails existed. */
async function putLegacyImage(id: string, blob: Blob) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, "readwrite");
    tx.objectStore(STORE_IMAGES).put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

const text = (blob: Blob | undefined) => blob?.text();

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:test/${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  makeThumbnail.mockClear();
});

describe("photo store", () => {
  it("stores, lists and deletes photos", async () => {
    await putImage("a", new Blob(["pixels"], { type: "image/jpeg" }));
    expect((await getImage("a"))?.size).toBe(6);
    expect(await allImageIds()).toContain("a");
    await deleteImage("a");
    expect(await getImage("a")).toBeUndefined();
  });

  it("hands out one object URL per photo, and doesn't remember a miss", async () => {
    expect(await imageUrl("late")).toBeNull();
    await putImage("late", new Blob(["x"]));
    const first = await imageUrl("late");
    expect(first).toMatch(/^blob:test\//);
    expect(await imageUrl("late")).toBe(first);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("empties the share inbox when the app takes the files", async () => {
    const db = await openDb();
    expect(db.name).toBe(DB_NAME);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_INBOX, "readwrite");
      tx.objectStore(STORE_INBOX).add(new File(["1"], "one.jpg"));
      tx.objectStore(STORE_INBOX).add(new File(["2"], "two.jpg"));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    expect((await takeSharedFiles()).map((f) => f.name)).toEqual(["one.jpg", "two.jpg"]);
    expect(await takeSharedFiles()).toEqual([]);
  });
});

describe("thumbnails", () => {
  it("makes a thumbnail when a photo is saved, and grids get its URL", async () => {
    await putImage("t1", new Blob(["big"]));
    const url = await thumbUrl("t1");
    expect(url).toMatch(/^blob:test\//);
    expect(await text(await getThumb("t1"))).toBe("thumb:big");
    expect(await thumbUrl("t1")).toBe(url);
    expect(url).not.toBe(await imageUrl("t1"));
    expect(makeThumbnail).toHaveBeenCalledTimes(1);
  });

  it("fills in a thumbnail for a photo saved before thumbnails existed", async () => {
    await putLegacyImage("old", new Blob(["legacy"]));
    expect(await getThumb("old")).toBeUndefined();
    await thumbUrl("old");
    expect(await text(await getThumb("old"))).toBe("thumb:legacy");
  });

  it("falls back to the full image when a thumbnail can't be made", async () => {
    makeThumbnail.mockResolvedValue(null);
    await putLegacyImage("plain", new Blob(["full"]));
    const url = await thumbUrl("plain");
    expect(url).toBe(await imageUrl("plain"));
    expect(await getThumb("plain")).toBeUndefined();
    makeThumbnail.mockImplementation(async (blob: Blob) => new Blob(["thumb:", blob]));
    // The miss wasn't remembered, so a later try still makes one.
    expect(await thumbUrl("plain")).not.toBe(url);
    expect(await getThumb("plain")).toBeDefined();
  });

  it("replaces the thumbnail when the photo is saved again", async () => {
    await putImage("again", new Blob(["one"]));
    const first = await thumbUrl("again");
    await putImage("again", new Blob(["two"]));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
    expect(await thumbUrl("again")).not.toBe(first);
    expect(await text(await getThumb("again"))).toBe("thumb:two");
  });

  it("deleting a photo removes its thumbnail and revokes its URL", async () => {
    await putImage("gone", new Blob(["x"]));
    const url = await thumbUrl("gone");
    await deleteImage("gone");
    expect(await getThumb("gone")).toBeUndefined();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
  });

  it("clearing data removes every thumbnail", async () => {
    await putImage("c1", new Blob(["1"]));
    await putImage("c2", new Blob(["2"]));
    const url = await thumbUrl("c1");
    await thumbUrl("c2");
    await clearImages();
    expect(await getThumb("c1")).toBeUndefined();
    expect(await getThumb("c2")).toBeUndefined();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
  });
});
