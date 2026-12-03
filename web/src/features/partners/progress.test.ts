import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RAW_THEMES } from "@/lib/content/catalog";
import type { RoomSnapshot } from "@/lib/rooms/protocol";
import { roomsApi } from "@/lib/roomsApi";
import { useAccount } from "@/state/account";
import { getData, update, useAppStore } from "@/state/appStore";
import { defaultState } from "@/state/defaults";
import type { ActiveWalk } from "@/state/types";
import { resetProgressSharing, startProgressSharing, walkProgressOf } from "./progress";
import { useRoom } from "./roomStore";

vi.mock("./roomImages", () => ({ pruneRoomImages: vi.fn(async () => {}) }));

const reflections = RAW_THEMES.find((th) => th.id === "reflections")!;
const walk = (over: Partial<ActiveWalk> = {}): ActiveWalk => ({
  mode: "guided", themeId: "reflections", startedAt: 1_000, durationMin: 30,
  challengesChecked: [false, true, false], challengePicks: [0, 2, 5],
  nudges: [], pausedAt: null, frames: [], ...over,
});
const room = (code = "ABC234"): RoomSnapshot => ({
  code, theme: "", hostId: "ana", version: 2, createdAt: 0, lastActivityAt: 0, expiresAt: 0,
  members: ["ana"], people: {}, photos: [], notes: [], progress: [],
});

describe("what a walk shares", () => {
  it("sends a built-in theme's challenges in English, whatever language is on screen", () => {
    expect(walkProgressOf({ activeWalk: walk(), customThemes: [] })).toEqual({
      themeId: "reflections",
      title: reflections.title,
      challenges: [reflections.challenges[0], reflections.challenges[2], reflections.challenges[5]],
      done: [false, true, false],
      startedAt: 1_000,
      finishedAt: null,
    });
  });

  it("sends a custom theme in its owner's words", () => {
    const custom = { id: "mine", title: "赤いもの", brief: "", concepts: [], challenges: ["赤いドア", "赤い傘"] };
    const shared = walkProgressOf({
      activeWalk: walk({ themeId: "mine", challengePicks: [0, 1], challengesChecked: [true, false] }),
      customThemes: [custom],
    });
    expect(shared).toMatchObject({ title: "赤いもの", challenges: ["赤いドア", "赤い傘"], done: [true, false] });
  });

  it("shares nothing for a casual walk or one still on its brief", () => {
    expect(walkProgressOf({ activeWalk: walk({ mode: "casual", challengePicks: [], challengesChecked: [] }), customThemes: [] })).toBeNull();
    expect(walkProgressOf({ activeWalk: walk({ startedAt: null }), customThemes: [] })).toBeNull();
    expect(walkProgressOf({ activeWalk: null, customThemes: [] })).toBeNull();
  });
});

describe("sharing with the room", () => {
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    useAppStore.setState(defaultState(), true);
    useRoom.setState({ room: null, syncedAt: null, offline: false, paused: false });
    useAccount.setState({ user: { id: "ana", name: "Ana", email: "ana@example.com", image: null }, status: "signed-in" });
    resetProgressSharing();
  });
  afterEach(() => {
    stop?.();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const flush = () => vi.advanceTimersByTimeAsync(1_000);

  it("sends the walk to the room when it starts and on each tick, a few quick taps as one", async () => {
    const send = vi.spyOn(roomsApi, "progress").mockResolvedValue({ ok: true, data: { room: room() } });
    update((d) => { d.currentRoom = "ABC234"; d.activeWalk = walk(); });
    stop = startProgressSharing();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith("ABC234", expect.objectContaining({ done: [false, true, false] }));

    update((d) => { d.activeWalk!.challengesChecked[0] = true; });
    update((d) => { d.activeWalk!.challengesChecked[2] = true; });
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith("ABC234", expect.objectContaining({ done: [true, true, true] }));

    // Nothing the room sees changed: nothing is sent.
    update((d) => { d.activeWalk!.pausedAt = 5_000; });
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("marks the walk finished in its room when it ends, even after moving rooms", async () => {
    const send = vi.spyOn(roomsApi, "progress").mockResolvedValue({ ok: true, data: { room: room() } });
    update((d) => { d.currentRoom = "ABC234"; d.activeWalk = walk(); });
    stop = startProgressSharing();
    await flush();
    update((d) => { d.activeWalk = null; d.currentRoom = "XYZ789"; });
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith("ABC234", expect.objectContaining({ finishedAt: expect.any(Number) }));
    // The room on screen is the new one, so the old room's answer isn't shown.
    expect(getData().currentRoom).toBe("XYZ789");
  });

  it("shares nothing outside a room, and catches up when the connection comes back", async () => {
    const send = vi.spyOn(roomsApi, "progress").mockResolvedValueOnce({ ok: false, error: "offline" })
      .mockResolvedValue({ ok: true, data: { room: room() } });
    update((d) => { d.activeWalk = walk(); });
    stop = startProgressSharing();
    await flush();
    expect(send).not.toHaveBeenCalled();

    update((d) => { d.currentRoom = "ABC234"; });
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(useRoom.getState().room?.code).toBe("ABC234");
  });
});
