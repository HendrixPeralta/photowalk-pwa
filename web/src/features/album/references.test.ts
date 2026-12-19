import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { albumRecord } from "@/lib/analysis/album";
import { getData, update, useAppStore } from "@/state/appStore";
import { defaultState } from "@/state/defaults";
import { useToasts } from "@/state/ui";
import { clearStarterAlbum, deleteReference, maybeSeedStarterAlbum, NOTE_MAX, STARTER_PHOTOS, updateReferenceInfo } from "./references";

const stored = new Set<string>();
vi.mock("@/lib/db", () => ({
  putImage: async (id: string) => { stored.add(id); },
  deleteImage: async (id: string) => { stored.delete(id); },
  revokeImageUrl: () => {},
}));
vi.mock("@/lib/image", () => ({
  loadImage: async () => ({ naturalWidth: 1600, naturalHeight: 1067 }),
}));
vi.mock("@/lib/exif", () => ({ readExif: async () => null }));
vi.mock("@/lib/analysis/album", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analysis/album")>()),
  measureForAlbum: () => ({ avgLum: 120, palette: [{ r: 200, g: 40, b: 40 }] }),
}));

let fetches = 0;
const missing = new Set<string>();

beforeEach(() => {
  stored.clear();
  missing.clear();
  fetches = 0;
  localStorage.clear();
  useAppStore.setState(defaultState(), true);
  useToasts.setState({ toasts: [] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => {
    fetches++;
    return missing.has(url) ? { ok: false, status: 404 } : { ok: true, blob: async () => new Blob(["x"]) };
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the starter album", () => {
  it("is added once, in order, even when asked for twice at the same time", async () => {
    const [a, b] = await Promise.all([maybeSeedStarterAlbum(), maybeSeedStarterAlbum()]);
    expect([a, b]).toEqual([STARTER_PHOTOS.length, STARTER_PHOTOS.length]);
    expect(getData().album.map((i) => i.seedName)).toEqual(STARTER_PHOTOS);
    expect(getData().seededAlbum?.count).toBe(STARTER_PHOTOS.length);
    expect(fetches).toBe(STARTER_PHOTOS.length);

    // Never again once it has run, even after the user deletes some.
    update((d) => { d.album = []; });
    expect(await maybeSeedStarterAlbum()).toBe(0);
    expect(getData().album).toEqual([]);
  });

  it("skips a photo that can't be read instead of failing the set", async () => {
    missing.add("/photos/a.jpg");
    expect(await maybeSeedStarterAlbum()).toBe(STARTER_PHOTOS.length - 1);
    expect(getData().album.map((i) => i.seedName)).not.toContain("a.jpg");
  });

  it("can be taken back out without touching the user's own references", async () => {
    const mine = albumRecord({ imageId: "mine", width: 1, height: 1, avgLum: 100 });
    update((d) => { d.album.push(mine); });
    stored.add("mine");
    await maybeSeedStarterAlbum();

    expect(await clearStarterAlbum()).toBe(STARTER_PHOTOS.length);
    expect(getData().album.map((i) => i.id)).toEqual([mine.id]);
    expect(getData().seededAlbum).toBeNull();
    expect([...stored]).toEqual(["mine"]);
  });
});

describe("deleting a reference", () => {
  it("removes it and its stored photo", async () => {
    await maybeSeedStarterAlbum();
    const [first] = getData().album;
    await deleteReference(first.id);
    expect(getData().album).toHaveLength(STARTER_PHOTOS.length - 1);
    expect(stored.has(first.imageId)).toBe(false);
    expect(useToasts.getState().toasts.map((x) => x.message)).toEqual(["Removed from Reference Album."]);
  });
});

describe("editing a reference's tags and note", () => {
  const add = () => {
    const record = albumRecord({ imageId: "img-1", width: 10, height: 10, avgLum: 100, palette: [], exif: null, tags: ["old"] });
    update((d) => { d.album.unshift(record); });
    return record.id;
  };

  it("replaces the tags, trimmed and without repeats, and keeps the note", () => {
    const id = add();
    updateReferenceInfo(id, { tags: " bridge, sunset ,, bridge ", note: "  Shot from the east end.\n" });
    const item = getData().album[0];
    expect(item.tags).toEqual(["bridge", "sunset"]);
    expect(item.note).toBe("Shot from the east end.");
    expect(useToasts.getState().toasts.map((t) => t.message)).toEqual(["Reference updated."]);
  });

  it("clears both when they're emptied, and caps a long note", () => {
    const id = add();
    updateReferenceInfo(id, { tags: " , ", note: "   " });
    expect(getData().album[0]).toMatchObject({ tags: [], note: null });
    updateReferenceInfo(id, { tags: "", note: "x".repeat(NOTE_MAX + 50) });
    expect(getData().album[0].note).toHaveLength(NOTE_MAX);
  });

  it("does nothing for a reference that was deleted meanwhile", () => {
    updateReferenceInfo("gone", { tags: "a", note: "b" });
    expect(getData().album).toEqual([]);
    expect(useToasts.getState().toasts).toEqual([]);
  });
});
