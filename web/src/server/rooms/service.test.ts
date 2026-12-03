// @vitest-environment node

import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LIMITS, ROOM_LIFETIME_MS, type PhotoMeta, type WalkProgress } from "@/lib/rooms/protocol";
import { memoryBlobStore, type BlobStore } from "../blob";
import type { Db } from "../db";
import { user } from "../db/auth-schema";
import { blobTrash, blobUsage, roomMembers, roomPhotos, rooms as roomRows } from "../db/rooms-schema";
import { createTestDb } from "../db/testDb";
import * as rooms from "./service";
import { MONTHLY_UPLOAD_BUDGET, type RoomDeps } from "./service";

const T0 = new Date("2026-10-07T10:00:00Z");
const JPEG = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: "image/jpeg" });
const META: PhotoMeta = { note: "Golden hour", width: 900, height: 600, exif: { shutter: "1/250s" }, themeId: "reflections" };

let db: Db;
let client: PGlite;
let blobs: ReturnType<typeof memoryBlobStore>;
let pending: Promise<unknown>[];

const people = {
  ana: { id: "ana", name: "Ana Sato", image: null },
  ken: { id: "ken", name: "Ken Ito", image: "https://example.com/ken.png" },
  mia: { id: "mia", name: "Mia Mori", image: null },
  zoe: { id: "zoe", name: "Zoe Ueda", image: null },
};
type Who = keyof typeof people;

function as(who: Who, now = T0, extra: Partial<RoomDeps> = {}): RoomDeps {
  return {
    db, blobs: () => blobs as BlobStore, user: people[who], now,
    later: (work) => { pending.push(work()); },
    ...extra,
  };
}
const settle = () => Promise.all(pending.splice(0));
const later = (ms: number) => new Date(T0.getTime() + ms);

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  await db.insert(user).values(Object.values(people).map((p) => ({ ...p, email: `${p.id}@example.com` })));
});
afterAll(() => client.close());
beforeEach(async () => {
  await client.exec("delete from rooms; delete from blob_trash; delete from blob_usage;");
  blobs = memoryBlobStore();
  pending = [];
});

async function roomWith(...guests: Who[]) {
  const room = await rooms.createRoom(as("ana"), "Reflections");
  for (const guest of guests) await rooms.joinRoom(as(guest), room.code);
  return room;
}

describe("creating and joining", () => {
  it("makes a room with its host in it", async () => {
    const room = await rooms.createRoom(as("ana"), "  Reflections  ");
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(room).toMatchObject({ theme: "Reflections", hostId: "ana", members: ["ana"], photos: [], notes: [] });
    expect(room.expiresAt).toBe(T0.getTime() + ROOM_LIFETIME_MS);
    expect(room.people.ana).toEqual(people.ana);
  });

  it("tries another code when one is taken", async () => {
    const first = await rooms.createRoom(as("ana", T0, { random: (b) => b.fill(0) }), "");
    expect(first.code).toBe("AAAAAA");
    let calls = 0;
    const second = await rooms.createRoom(as("ana", T0, { random: (b) => b.fill(calls++ === 0 ? 0 : 1) }), "");
    expect(second.code).toBe("BBBBBB");
  });

  it("limits how many open rooms one person hosts", async () => {
    for (let i = 0; i < LIMITS.hostedRooms; i++) await rooms.createRoom(as("ana"), "");
    await expect(rooms.createRoom(as("ana"), "")).rejects.toMatchObject({ status: 409, code: "too_many_rooms" });
  });

  it("lets anyone signed in join with the code, typed any way, or the invite link", async () => {
    const room = await rooms.createRoom(as("ana"), "");
    const joined = await rooms.joinRoom(as("ken"), room.code.toLowerCase());
    expect(joined.members).toEqual(["ana", "ken"]);
    expect(joined.version).toBe(room.version + 1);
    const again = await rooms.joinRoom(as("ken"), `https://photoeye-wine.vercel.app/partners/?room=${room.code}`);
    expect(again.members).toEqual(["ana", "ken"]);
    expect(again.version).toBe(joined.version);
  });

  it("says when a code is malformed or unknown", async () => {
    await expect(rooms.joinRoom(as("ken"), "nope")).rejects.toMatchObject({ status: 400, code: "invalid_code" });
    await expect(rooms.joinRoom(as("ken"), "ZZZZZZ")).rejects.toMatchObject({ status: 404, code: "room_not_found" });
  });

  it("stops at the member limit", async () => {
    const room = await rooms.createRoom(as("ana"), "");
    const crowd = Array.from({ length: LIMITS.membersPerRoom - 1 }, (_, i) => `guest-${i}`);
    await db.insert(user).values(crowd.map((id) => ({ id, name: id, email: `${id}@example.com` }))).onConflictDoNothing();
    const [row] = await db.select().from(roomMembers);
    await db.insert(roomMembers).values(crowd.map((userId) => ({ roomId: row.roomId, userId })));
    await expect(rooms.joinRoom(as("ken"), room.code)).rejects.toMatchObject({ status: 409, code: "room_full" });
  });

  it("lists the rooms I'm in", async () => {
    const room = await roomWith("ken");
    const [mine] = await rooms.listMyRooms(as("ken"));
    expect(mine).toMatchObject({ code: room.code, isHost: false, memberCount: 2, photoCount: 0 });
    expect(await rooms.listMyRooms(as("mia"))).toEqual([]);
  });
});

describe("who may do what", () => {
  it("keeps outsiders out", async () => {
    const room = await roomWith("ken");
    await expect(rooms.roomState(as("mia"), room.code, null)).rejects.toMatchObject({ status: 403, code: "not_member" });
    await expect(rooms.addNote(as("mia"), room.code, "hi", [])).rejects.toMatchObject({ code: "not_member" });
  });

  it("lets only the host remove someone, who then can't come back", async () => {
    const room = await roomWith("ken", "mia");
    await expect(rooms.removeMember(as("ken"), room.code, "mia")).rejects.toMatchObject({ status: 403, code: "host_only" });
    const after = await rooms.removeMember(as("ana"), room.code, "mia");
    expect(after?.members).toEqual(["ana", "ken"]);
    await expect(rooms.roomState(as("mia"), room.code, null)).rejects.toMatchObject({ status: 403, code: "removed" });
    await expect(rooms.joinRoom(as("mia"), room.code)).rejects.toMatchObject({ status: 403, code: "removed" });
  });

  it("lets a member leave and come back, but the host closes instead of leaving", async () => {
    const room = await roomWith("ken");
    await expect(rooms.removeMember(as("ana"), room.code, "ana")).rejects.toMatchObject({ status: 409, code: "host_cannot_leave" });
    expect(await rooms.removeMember(as("ken"), room.code, "ken")).toBeNull();
    await expect(rooms.roomState(as("ken"), room.code, null)).rejects.toMatchObject({ code: "not_member" });
    expect((await rooms.joinRoom(as("ken"), room.code)).members).toEqual(["ana", "ken"]);
  });

  it("lets only the host close a room, which deletes it and its pictures", async () => {
    const room = await roomWith("ken");
    await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    await expect(rooms.closeRoom(as("ken"), room.code)).rejects.toMatchObject({ status: 403, code: "host_only" });
    await rooms.closeRoom(as("ana"), room.code);
    await settle();
    expect(blobs.files.size).toBe(0);
    expect(await db.select().from(blobTrash)).toEqual([]);
    await expect(rooms.joinRoom(as("ken"), room.code)).rejects.toMatchObject({ code: "room_not_found" });
  });

  it("lets the poster or the host take a photo down, nobody else", async () => {
    const room = await roomWith("ken", "mia");
    const { photo } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    await expect(rooms.deletePhoto(as("mia"), photo.id)).rejects.toMatchObject({ status: 403, code: "forbidden" });
    const after = await rooms.deletePhoto(as("ana"), photo.id);
    await settle();
    expect(after.photos).toEqual([]);
    expect(blobs.files.size).toBe(0);
    const { photo: own } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    expect((await rooms.deletePhoto(as("ken"), own.id)).photos).toEqual([]);
  });

  it("hands a photo's picture only to members", async () => {
    const room = await roomWith("ken");
    const { photo } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    const stored = await rooms.readPhoto(as("ana"), photo.id);
    expect(stored).toMatchObject({ contentType: "image/jpeg", size: 7 });
    await expect(rooms.readPhoto(as("mia"), photo.id)).rejects.toMatchObject({ code: "not_member" });
    await expect(rooms.readPhoto(as("ana"), "no-such-photo")).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});

describe("posting", () => {
  it("adds a photo with its details, author, and a fresh version", async () => {
    const room = await roomWith("ken");
    const { photo, room: after } = await rooms.addPhoto(as("ken", later(60_000)), room.code, JPEG(), META);
    expect(photo).toMatchObject({ userId: "ken", note: "Golden hour", width: 900, height: 600, exif: { shutter: "1/250s" }, themeId: "reflections", comments: [] });
    expect(after.people.ken).toEqual(people.ken);
    expect(after.lastActivityAt).toBe(later(60_000).getTime());
    expect([...blobs.files.keys()]).toEqual([expect.stringMatching(/^rooms\/[\w-]+\/[\w-]+\.jpg$/)]);
    const [usage] = await db.select().from(blobUsage);
    expect(usage).toEqual({ month: "2026-10", puts: 1 });
  });

  it("counts what still fits the same way it refuses uploads", async () => {
    const room = await roomWith("ken");
    const [{ id: roomId }] = await db.select({ id: roomRows.id }).from(roomRows).where(eq(roomRows.code, room.code));
    const rows = (userId: string, n: number, at: Date) => Array.from({ length: n }, (_, i) => ({
      id: `${userId}-${at.getTime()}-${i}`, roomId, userId, blobPathname: "x", width: 1, height: 1, bytes: 1, createdAt: at,
    }));
    // Ken posted 59 in the last day and 10 the day before, which no longer count against today.
    await db.insert(roomPhotos).values([...rows("ken", 59, later(-60_000)), ...rows("ken", 10, later(-25 * 3600_000))]);
    expect(await rooms.photoQuota(as("ken"), room.code)).toEqual({ roomLeft: LIMITS.photosPerRoom - 69, todayLeft: 1 });
    expect(await rooms.photoQuota(as("ana"), room.code)).toEqual({ roomLeft: LIMITS.photosPerRoom - 69, todayLeft: LIMITS.photosPerUserPerDay });

    await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    expect((await rooms.photoQuota(as("ken"), room.code)).todayLeft).toBe(0);
    await expect(rooms.addPhoto(as("ken"), room.code, JPEG(), META)).rejects.toMatchObject({ status: 429, code: "too_many_photos" });

    // Fill the room: then nobody can post, and the count says so.
    await db.insert(roomPhotos).values(rows("ana", LIMITS.photosPerRoom - 70, later(-48 * 3600_000)));
    expect(await rooms.photoQuota(as("ana"), room.code)).toEqual({ roomLeft: 0, todayLeft: LIMITS.photosPerUserPerDay });
    await expect(rooms.addPhoto(as("ana"), room.code, JPEG(), META)).rejects.toMatchObject({ status: 409, code: "too_many_photos" });
    await expect(rooms.photoQuota(as("mia"), room.code)).rejects.toMatchObject({ status: 403, code: "not_member" });
  });

  it("stops uploads short of the month's Blob allowance", async () => {
    const room = await roomWith();
    await db.insert(blobUsage).values({ month: "2026-10", puts: MONTHLY_UPLOAD_BUDGET });
    await expect(rooms.addPhoto(as("ana"), room.code, JPEG(), META)).rejects.toMatchObject({ status: 503, code: "upload_budget" });
    expect(blobs.files.size).toBe(0);
  });

  it("doesn't count an upload that failed", async () => {
    const room = await roomWith();
    blobs.put = async () => { throw new Error("Blob is down"); };
    await expect(rooms.addPhoto(as("ana"), room.code, JPEG(), META)).rejects.toThrow("Blob is down");
    expect(await db.select().from(blobUsage)).toEqual([]);
  });

  it("adds comments and notes with canonical tags, checking their length", async () => {
    const room = await roomWith("ken");
    const { photo } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    const commented = await rooms.addComment(as("ana"), photo.id, "  Nice rim light  ");
    expect(commented.photos[0].comments).toEqual([expect.objectContaining({ userId: "ana", text: "Nice rim light" })]);
    const noted = await rooms.addNote(as("ken"), room.code, "Try lower", ["#LowAngle", "#Backlit", "#LowAngle"]);
    expect(noted.notes).toEqual([expect.objectContaining({ userId: "ken", text: "Try lower", tags: ["#LowAngle", "#Backlit"] })]);
    await expect(rooms.addNote(as("ken"), room.code, "x", ["#ローアングル"])).rejects.toMatchObject({ status: 400, code: "invalid" });
    await expect(rooms.addNote(as("ken"), room.code, "   ", [])).rejects.toMatchObject({ code: "invalid" });
    await expect(rooms.addComment(as("ken"), photo.id, "x".repeat(LIMITS.commentText + 1))).rejects.toMatchObject({ code: "invalid" });
  });

  it("rates other people's photos, one rating each, showing totals and only my own stars", async () => {
    const room = await roomWith("ken", "mia");
    const { photo, room: posted } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    expect(posted.photos[0].rating).toEqual({ average: 0, count: 0, mine: null });

    await rooms.ratePhoto(as("ana", later(60_000)), photo.id, 4);
    const rated = await rooms.ratePhoto(as("mia"), photo.id, 5);
    expect(rated.photos[0].rating).toEqual({ average: 4.5, count: 2, mine: 5 });
    // Changing a rating replaces it rather than adding another.
    const changed = await rooms.ratePhoto(as("ana"), photo.id, 3);
    expect(changed.photos[0].rating).toEqual({ average: 4, count: 2, mine: 3 });
    // The poster sees the totals but has no stars of their own.
    const seen = await rooms.roomState(as("ken"), room.code, null);
    if (!seen.changed) throw new Error("expected the room");
    expect(seen.room.photos[0].rating).toEqual({ average: 4, count: 2, mine: null });
    // A rating moves the version, not the closing date.
    expect(seen.room.version).toBeGreaterThan(posted.version);
    expect(seen.room.lastActivityAt).toBe(posted.lastActivityAt);

    const cleared = await rooms.ratePhoto(as("ana"), photo.id, null);
    expect(cleared.photos[0].rating).toEqual({ average: 5, count: 1, mine: null });
  });

  it("refuses rating your own photo, odd star counts, and outsiders", async () => {
    const room = await roomWith("ken");
    const { photo } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    await expect(rooms.ratePhoto(as("ken"), photo.id, 5)).rejects.toMatchObject({ status: 403, code: "forbidden" });
    for (const stars of [0, 6, 2.5]) {
      await expect(rooms.ratePhoto(as("ana"), photo.id, stars)).rejects.toMatchObject({ status: 400, code: "invalid" });
    }
    await expect(rooms.ratePhoto(as("zoe"), photo.id, 3)).rejects.toMatchObject({ status: 403, code: "not_member" });
    await expect(rooms.ratePhoto(as("ana"), "nope", 3)).rejects.toMatchObject({ status: 404 });
  });

  it("likes other people's photos once each, and refuses liking your own", async () => {
    const room = await roomWith("ken", "mia");
    const { photo, room: posted } = await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    expect(posted.photos[0].likes).toEqual({ count: 0, mine: false });
    await rooms.likePhoto(as("ana"), photo.id, true);
    // Liking twice is still one like.
    const twice = await rooms.likePhoto(as("ana"), photo.id, true);
    expect(twice.photos[0].likes).toEqual({ count: 1, mine: true });
    const both = await rooms.likePhoto(as("mia"), photo.id, true);
    expect(both.photos[0].likes).toEqual({ count: 2, mine: true });
    const seen = await rooms.roomState(as("ken"), room.code, null);
    if (!seen.changed) throw new Error("expected the room");
    expect(seen.room.photos[0].likes).toEqual({ count: 2, mine: false });
    expect(seen.room.lastActivityAt).toBe(posted.lastActivityAt);
    const unliked = await rooms.likePhoto(as("ana"), photo.id, false);
    expect(unliked.photos[0].likes).toEqual({ count: 1, mine: false });
    await expect(rooms.likePhoto(as("ken"), photo.id, true)).rejects.toMatchObject({ status: 403, code: "forbidden" });
    await expect(rooms.likePhoto(as("zoe"), photo.id, true)).rejects.toMatchObject({ status: 403, code: "not_member" });
  });

  it("answers a poll with nothing new until something changes", async () => {
    const room = await roomWith("ken");
    const first = await rooms.roomState(as("ken"), room.code, null);
    if (!first.changed) throw new Error("expected the room");
    expect(await rooms.roomState(as("ken"), room.code, first.room.version)).toEqual({ changed: false, version: first.room.version });
    await rooms.addNote(as("ana"), room.code, "Meet at the bridge", []);
    expect((await rooms.roomState(as("ken"), room.code, first.room.version)).changed).toBe(true);
  });
});

describe("walk progress", () => {
  const WALK: WalkProgress = {
    themeId: "reflections", title: "Reflections",
    challenges: ["Find a puddle", "Shoot a window", "Catch a mirror"],
    done: [true, false, false], startedAt: T0.getTime(), finishedAt: null,
  };

  it("shows each member's latest walk to the whole room, without keeping the room open longer", async () => {
    const room = await roomWith("ken", "mia");
    const before = await rooms.roomState(as("mia"), room.code, null);
    if (!before.changed) throw new Error("expected the room");
    expect(before.room.progress).toEqual([]);

    await rooms.shareProgress(as("ken", later(60_000)), room.code, WALK);
    await rooms.shareProgress(as("ana", later(90_000)), room.code, { ...WALK, themeId: "mine", title: "My theme", challenges: ["Red door"], done: [false] });
    const seen = await rooms.roomState(as("mia"), room.code, before.room.version);
    if (!seen.changed) throw new Error("expected the room");
    // Member order: the host first.
    expect(seen.room.progress?.map((p) => p.userId)).toEqual(["ana", "ken"]);
    expect(seen.room.progress?.[1]).toEqual({ ...WALK, userId: "ken", ts: later(60_000).getTime() });
    expect(seen.room.lastActivityAt).toBe(before.room.lastActivityAt);
  });

  it("replaces a member's walk with each update, and keeps it once finished", async () => {
    const room = await roomWith("ken");
    await rooms.shareProgress(as("ken"), room.code, WALK);
    await rooms.shareProgress(as("ken"), room.code, { ...WALK, done: [true, true, false] });
    const finished = await rooms.shareProgress(as("ken"), room.code, { ...WALK, done: [true, true, true], finishedAt: later(3_600_000).getTime() });
    expect(finished.progress).toHaveLength(1);
    expect(finished.progress?.[0]).toMatchObject({ done: [true, true, true], finishedAt: later(3_600_000).getTime() });
    // The next walk takes over.
    const next = await rooms.shareProgress(as("ken"), room.code, { ...WALK, startedAt: later(DAYS(1)).getTime(), done: [false, false, false] });
    expect(next.progress?.[0]).toMatchObject({ startedAt: later(DAYS(1)).getTime(), finishedAt: null, done: [false, false, false] });
  });

  it("drops a member's walk when they leave or are removed", async () => {
    const room = await roomWith("ken", "mia");
    await rooms.shareProgress(as("ken"), room.code, WALK);
    await rooms.shareProgress(as("mia"), room.code, WALK);
    await rooms.removeMember(as("ken"), room.code, "ken");
    const afterRemove = await rooms.removeMember(as("ana"), room.code, "mia");
    expect(afterRemove?.progress).toEqual([]);
    // Coming back starts with nothing shared.
    const back = await rooms.joinRoom(as("ken"), room.code);
    expect(back.progress).toEqual([]);
  });

  it("refuses outsiders and walks that don't add up", async () => {
    const room = await roomWith("ken");
    await expect(rooms.shareProgress(as("zoe"), room.code, WALK)).rejects.toMatchObject({ status: 403, code: "not_member" });
    for (const bad of [
      { ...WALK, done: [true] },
      { ...WALK, challenges: [], done: [] },
      { ...WALK, challenges: ["x".repeat(LIMITS.challengeText + 1), "b", "c"] },
      { ...WALK, finishedAt: WALK.startedAt - 1 },
      { ...WALK, title: " " },
      null,
    ]) {
      await expect(rooms.shareProgress(as("ken"), room.code, bad)).rejects.toMatchObject({ status: 400, code: "invalid" });
    }
  });
});

describe("expiry", () => {
  it("treats a room as gone 30 days after its last post, and joining doesn't keep it alive", async () => {
    const room = await roomWith();
    await rooms.addNote(as("ana", later(DAYS(10))), room.code, "Day ten", []);
    await rooms.joinRoom(as("ken", later(DAYS(39))), room.code);
    const lastPost = later(DAYS(10));
    await expect(rooms.roomState(as("ana", new Date(lastPost.getTime() + ROOM_LIFETIME_MS + 1)), room.code, null))
      .rejects.toMatchObject({ code: "room_not_found" });
  });

  it("cleans up expired rooms and their pictures, and is safe to run again", async () => {
    const room = await roomWith("ken");
    await rooms.addPhoto(as("ken"), room.code, JPEG(), META);
    const keep = await rooms.createRoom(as("mia", later(DAYS(20))), "");
    const runAt = later(ROOM_LIFETIME_MS + 1);
    expect(await rooms.expireRooms(db, blobs, runAt)).toEqual({ expiredRooms: 1, deletedBlobs: 1 });
    expect(blobs.files.size).toBe(0);
    expect(await rooms.expireRooms(db, blobs, runAt)).toEqual({ expiredRooms: 0, deletedBlobs: 0 });
    expect((await rooms.roomState(as("mia", runAt), keep.code, null)).changed).toBe(true);
  });

  it("retries pictures Blob couldn't delete on the next run", async () => {
    const room = await roomWith();
    await rooms.addPhoto(as("ana"), room.code, JPEG(), META);
    const del = blobs.del;
    blobs.del = async () => { throw new Error("Blob is down"); };
    const runAt = later(ROOM_LIFETIME_MS + 1);
    expect(await rooms.expireRooms(db, blobs, runAt)).toEqual({ expiredRooms: 1, deletedBlobs: 0 });
    expect(await db.select().from(blobTrash)).toHaveLength(1);
    blobs.del = del;
    expect(await rooms.expireRooms(db, blobs, runAt)).toEqual({ expiredRooms: 0, deletedBlobs: 1 });
    expect(blobs.files.size).toBe(0);
  });
});

function DAYS(n: number) {
  return n * 24 * 60 * 60 * 1000;
}
