import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RAW_THEMES } from "@/lib/content/catalog";
import { themeById } from "@/lib/content/themes";
import type { RoomGroupWalk, RoomSnapshot } from "@/lib/rooms/protocol";
import { roomsApi } from "@/lib/roomsApi";
import { computeElapsedHours } from "@/lib/walk";
import { useAccount } from "@/state/account";
import { getData, update, useAppStore } from "@/state/appStore";
import { defaultState } from "@/state/defaults";
import type { ActiveWalk } from "@/state/types";
import { useToasts } from "@/state/ui";
import { joinedWalk, planOf, resetGroupWalkSync, startGroupWalk, startGroupWalkSync } from "./groupWalk";
import { useRoom } from "./roomStore";

vi.mock("./roomImages", () => ({ pruneRoomImages: vi.fn(async () => {}) }));

const MIN = 60_000;
const reflections = RAW_THEMES.find((th) => th.id === "reflections")!;
const walk = (over: Partial<ActiveWalk> = {}): ActiveWalk => ({
  mode: "guided", themeId: "reflections", startedAt: null, durationMin: 30,
  challengesChecked: [false, false, false], challengePicks: [0, 2, 5],
  nudges: [], pausedAt: null, frames: [], ...over,
});
const groupWalk = (over: Partial<RoomGroupWalk> = {}): RoomGroupWalk => ({
  id: "w1", starterId: "ana", themeId: "reflections", title: reflections.title, brief: reflections.brief,
  challenges: [reflections.challenges[0], reflections.challenges[2]], picks: [0, 2], durationMin: 30,
  startedAt: 1_000_000, endsAt: 1_000_000 + 30 * MIN, closedAt: null,
  ticks: [{ userId: "ana", done: [true, false] }, { userId: "ken", done: [false, true] }], ...over,
});
const room = (): RoomSnapshot => ({
  code: "ABC234", theme: "", hostId: "ana", version: 2, createdAt: 0, lastActivityAt: 0, expiresAt: 0,
  members: ["ana"], people: {}, photos: [], notes: [], groupWalk: null,
});

describe("the plan a group walk hands out", () => {
  it("sends a built-in theme in English, with each challenge's place in the theme", () => {
    expect(planOf(walk(), themeById("reflections")!)).toEqual({
      themeId: "reflections", title: reflections.title, brief: reflections.brief,
      challenges: [reflections.challenges[0], reflections.challenges[2], reflections.challenges[5]],
      picks: [0, 2, 5], durationMin: 30,
    });
  });

  it("sends a custom theme in its owner's words, without picks", () => {
    const custom = { id: "mine", title: "赤いもの", brief: "赤を探す", concepts: [], challenges: ["赤いドア", "赤い傘"] };
    expect(planOf(walk({ themeId: "mine", challengePicks: [0, 1], challengesChecked: [false, false] }), custom))
      .toMatchObject({ title: "赤いもの", challenges: ["赤いドア", "赤い傘"], picks: [] });
  });
});

describe("starting a group walk", () => {
  it("asks to finish the walk already running first, and leaves it be", () => {
    useAppStore.setState(defaultState(), true);
    useToasts.setState({ toasts: [] });
    update((d) => { d.activeWalk = walk({ startedAt: 1_000 }); });
    startGroupWalk("ABC234");
    expect(useToasts.getState().toasts.map((toast) => toast.message)).toEqual(["Finish your current walk first."]);
    expect(getData().activeWalk?.group).toBeUndefined();
  });
});

describe("joining a group walk", () => {
  it("runs on the group's clock and theme, keeping what I'd ticked, with past nudges spent", () => {
    const now = 1_000_000 + 20 * MIN;
    const mine = joinedWalk(groupWalk(), "ABC234", "ken", now);
    expect(mine).toMatchObject({
      mode: "guided", themeId: "reflections", startedAt: 1_000_000, durationMin: 30,
      challengePicks: [0, 2], challengesChecked: [false, true],
      group: { code: "ABC234", walkId: "w1", starter: false, joinedAt: now },
    });
    expect(mine.group?.theme).toBeUndefined();
    expect(mine.nudges.map((n) => n.fired)).toEqual([true, false, false]);
  });

  it("carries a custom theme on the walk instead of adding it to mine", () => {
    const mine = joinedWalk(groupWalk({ themeId: "aki-red", title: "Red", brief: "", challenges: ["Door", "Umbrella"], picks: [] }), "ABC234", "mia", 1_000_000);
    expect(mine.themeId).toBe("group:w1");
    expect(mine.challengePicks).toEqual([0, 1]);
    expect(mine.challengesChecked).toEqual([false, false]);
    expect(mine.group?.theme).toEqual({ id: "group:w1", title: "Red", brief: "", concepts: [], challenges: ["Door", "Umbrella"] });
  });

  it("banks hours from when I joined, though the clock is the group's", () => {
    const joined = joinedWalk(groupWalk(), "ABC234", "ken", 1_000_000 + 20 * MIN);
    expect(computeElapsedHours(joined, 1_000_000 + 30 * MIN)).toBeCloseTo(10 / 60, 5);
  });
});

describe("keeping the room up to date", () => {
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000 + 5 * MIN);
    localStorage.clear();
    useAppStore.setState(defaultState(), true);
    useRoom.setState({ room: null, syncedAt: null, offline: false, paused: false });
    useAccount.setState({ user: { id: "ana", name: "Ana", email: "ana@example.com", image: null }, status: "signed-in" });
    resetGroupWalkSync();
  });
  afterEach(() => {
    stop?.();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const flush = () => vi.advanceTimersByTimeAsync(1_000);
  const running = (starter: boolean) => walk({
    startedAt: 1_000_000, challengesChecked: [false, false, false],
    group: { code: "ABC234", walkId: "w1", starter, joinedAt: 1_000_000 },
  });

  it("sends my ticks, a few quick taps as one, and nothing for a walk that isn't a group's", async () => {
    const tick = vi.spyOn(roomsApi, "tickWalk").mockResolvedValue({ ok: true, data: { room: room() } });
    update((d) => { d.currentRoom = "ABC234"; d.activeWalk = walk({ startedAt: 1_000_000 }); });
    stop = startGroupWalkSync();
    await flush();
    expect(tick).not.toHaveBeenCalled();

    update((d) => { d.activeWalk = running(false); });
    await flush();
    update((d) => { d.activeWalk!.challengesChecked[0] = true; });
    update((d) => { d.activeWalk!.challengesChecked[2] = true; });
    await flush();
    expect(tick.mock.calls).toEqual([["w1", [false, false, false]], ["w1", [true, false, true]]]);
  });

  it("closes the walk to newcomers when its starter finishes early, not when time is up", async () => {
    vi.spyOn(roomsApi, "tickWalk").mockResolvedValue({ ok: true, data: { room: room() } });
    const close = vi.spyOn(roomsApi, "closeWalk").mockResolvedValue({ ok: true, data: { room: room() } });
    update((d) => { d.currentRoom = "ABC234"; d.activeWalk = running(true); });
    stop = startGroupWalkSync();
    await flush();
    update((d) => { d.activeWalk = null; });
    await flush();
    expect(close).toHaveBeenCalledWith("w1");

    close.mockClear();
    resetGroupWalkSync();
    update((d) => { d.activeWalk = running(true); });
    await flush();
    vi.setSystemTime(1_000_000 + 31 * MIN);
    update((d) => { d.activeWalk = null; });
    await flush();
    expect(close).not.toHaveBeenCalled();
  });

  it("catches up when the connection comes back", async () => {
    const tick = vi.spyOn(roomsApi, "tickWalk").mockResolvedValueOnce({ ok: false, error: "offline" })
      .mockResolvedValue({ ok: true, data: { room: room() } });
    update((d) => { d.currentRoom = "ABC234"; d.activeWalk = running(false); });
    stop = startGroupWalkSync();
    await flush();
    window.dispatchEvent(new Event("online"));
    await flush();
    expect(tick).toHaveBeenCalledTimes(2);
    expect(useRoom.getState().room?.code).toBe("ABC234");
  });
});
