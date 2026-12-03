// Group walks: someone in a room starts a Challenge Walk for everyone, and
// whoever joins gets the same theme, the same mini-challenges and the same
// clock (it ends for everyone at once, and can't be paused). Each person's
// ticks go to the room, which shows who has done which challenge.
//
// Built-in themes travel as their id and each challenge's place in the
// theme, so everyone reads them in their own language. A custom theme
// travels whole, and a joiner carries it on their walk instead of adding it
// to their own themes.

import { RAW_THEMES } from "@/lib/content/catalog";
import type { Theme } from "@/lib/content/themes";
import { t } from "@/lib/i18n/core";
import { navigate } from "@/lib/nav";
import type { GroupWalkPlan, RoomGroupWalk } from "@/lib/rooms/protocol";
import { roomsApi, roomsEnabled } from "@/lib/roomsApi";
import { nudgePlan } from "@/lib/walk";
import { useAccount } from "@/state/account";
import { getData, update, useAppStore } from "@/state/appStore";
import type { ActiveWalk } from "@/state/types";
import { showToast } from "@/state/ui";
import { beginShooting, launchWalk } from "@/features/walks/actions";
import { useWalkUi, walkTheme } from "@/features/walks/walkUi";
import { roomErrorMessage } from "./roomErrors";
import { joinRoom } from "./rooms";
import { applySnapshot, handleRoomFailure, nudgeRoomSync } from "./roomStore";

/* ---------- Starting ---------- */

/** "Start a group walk" in the room: opens a Challenge Walk's brief, to be shared with this room once shooting starts. */
export function startGroupWalk(code: string): void {
  if (getData().activeWalk) { showToast(t("Finish your current walk first.")); return; }
  useWalkUi.setState({ mode: "guided" });
  launchWalk();
  update((d) => {
    if (d.activeWalk && !d.activeWalk.startedAt) d.activeWalk.group = { code, walkId: null, starter: true, joinedAt: null };
  });
}

/** What the brief's walk hands everyone who joins. */
export function planOf(walk: ActiveWalk, theme: Theme): GroupWalkPlan {
  const picks = walk.challengePicks ?? walk.challengesChecked.map((_, i) => i);
  const raw = RAW_THEMES.find((th) => th.id === theme.id);
  // Built-in: the English text, which is what each language looks up.
  const source = raw ?? theme;
  return {
    themeId: theme.id,
    title: source.title,
    brief: source.brief,
    challenges: picks.map((i) => source.challenges[i]).filter((c) => c !== undefined),
    picks: raw ? picks : [],
    durationMin: walk.durationMin ?? 30,
  };
}

/**
 * "Start shooting" on a group walk's brief: the room gets the walk first, and
 * its clock becomes the walk's. False when the room couldn't take it (the
 * brief stays open to try again).
 */
export async function beginGroupShooting(): Promise<boolean> {
  const walk = getData().activeWalk;
  const theme = walkTheme();
  const code = walk?.group?.code;
  if (!walk || !theme || !code || walk.startedAt) return false;
  const res = await roomsApi.startWalk(code, planOf(walk, theme));
  if (!res.ok) {
    showToast(roomErrorMessage(res.error));
    return false;
  }
  const started = res.data.room.groupWalk;
  if (!started) return false;
  applySnapshot(res.data.room);
  beginShooting(started.startedAt, started.id);
  nudgeRoomSync();
  showToast(t("Group walk started. Everyone in the room can join it."));
  return true;
}

/* ---------- Joining ---------- */

/** The walk a joiner gets: the group's theme, challenges and clock, with whatever they ticked before. */
export function joinedWalk(gw: RoomGroupWalk, code: string, me: string, now: number): ActiveWalk {
  const builtIn = gw.picks.length > 0 && RAW_THEMES.some((th) => th.id === gw.themeId);
  const themeId = builtIn ? gw.themeId : `group:${gw.id}`;
  const done = gw.ticks.find((tk) => tk.userId === me)?.done ?? gw.challenges.map(() => false);
  return {
    mode: "guided",
    themeId,
    startedAt: gw.startedAt,
    durationMin: gw.durationMin,
    challengesChecked: [...done],
    challengePicks: builtIn ? [...gw.picks] : gw.challenges.map((_, i) => i),
    // Nudges already past for the group are spent.
    nudges: nudgePlan(gw.startedAt, gw.durationMin).map((n) => ({ ...n, fired: n.at <= now })),
    pausedAt: null,
    frames: [],
    group: {
      code,
      walkId: gw.id,
      starter: gw.starterId === me,
      joinedAt: now,
      ...(builtIn ? {} : { theme: { id: themeId, title: gw.title, brief: gw.brief, concepts: [], challenges: [...gw.challenges] } }),
    },
  };
}

/** Join in the room: the group's walk starts on this phone, and Live Walk opens. */
export async function joinGroupWalk(gw: RoomGroupWalk, code: string): Promise<void> {
  const open = getData().activeWalk;
  if (open?.group?.walkId === gw.id) { navigate("hud"); return; }
  if (open) { showToast(t("Finish your current walk before joining.")); return; }
  const me = useAccount.getState().user?.id;
  if (!me) return;
  const res = await roomsApi.joinWalk(gw.id);
  if (!res.ok) { handleRoomFailure(res.error); return; }
  applySnapshot(res.data.room);
  const latest = res.data.room.groupWalk?.id === gw.id ? res.data.room.groupWalk : gw;
  update((d) => { d.activeWalk = joinedWalk(latest, code, me, Date.now()); });
  useWalkUi.setState({ mode: "guided", theme: null, reason: "" });
  navigate("hud");
}

/** From Live Walk: the group walk's room, where everyone's ticks show. */
export async function openGroupRoom(code: string): Promise<void> {
  if (getData().currentRoom !== code) {
    const problem = await joinRoom(code);
    if (problem) { showToast(problem); return; }
  }
  navigate("share");
}

/* ---------- Keeping the room up to date ---------- */

/** Waits this long after a tick, so a few quick taps go as one request. */
const SEND_DELAY = 600;

interface Shared {
  code: string;
  walkId: string;
  starter: boolean;
  endsAt: number;
  done: boolean[];
  /** The walk is over on this phone. */
  ended: boolean;
}

let shared: Shared | null = null;
/** What the server last took, so the same ticks aren't sent twice. */
let sentKey = "";
let closed = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

const keyOf = (s: Shared) => `${s.walkId} ${s.done.join()}`;
const pending = () => Boolean(shared && (keyOf(shared) !== sentKey || needsClose(shared)));
const needsClose = (s: Shared) => s.ended && s.starter && !closed.has(s.walkId) && Date.now() < s.endsAt;

function check(): void {
  const walk = getData().activeWalk;
  const group = walk?.group;
  if (walk?.startedAt && group?.walkId) {
    shared = {
      code: group.code,
      walkId: group.walkId,
      starter: group.starter,
      endsAt: walk.startedAt + (walk.durationMin ?? 0) * 60_000,
      done: [...walk.challengesChecked],
      ended: false,
    };
  } else if (shared && !shared.ended && !walk) {
    // The walk just ended on this phone.
    shared = { ...shared, ended: true };
  }
  if (!pending()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void send(), SEND_DELAY);
}

async function send(): Promise<void> {
  timer = null;
  const target = shared;
  if (!target || sending || !roomsEnabled() || !useAccount.getState().user) return;
  if (!navigator.onLine) return; // sent when the connection comes back
  sending = true;
  const key = keyOf(target);
  const onScreen = () => getData().currentRoom === target.code;
  if (key !== sentKey) {
    const res = await roomsApi.tickWalk(target.walkId, target.done);
    if (res.ok) {
      sentKey = key;
      if (onScreen()) applySnapshot(res.data.room);
    } else if (res.error !== "offline") {
      sentKey = key; // nothing a retry would fix
      if (onScreen()) handleRoomFailure(res.error, { quiet: true });
    }
  }
  if (needsClose(target) && sentKey === key) {
    const res = await roomsApi.closeWalk(target.walkId);
    if (res.ok || res.error !== "offline") closed.add(target.walkId);
    if (res.ok && onScreen()) applySnapshot(res.data.room);
  }
  sending = false;
  if (pending()) check();
}

/** Keeps the room up to date with a group walk on this phone. Mounted once, with the walk engine. */
export function startGroupWalkSync(): () => void {
  check();
  const unsubscribe = useAppStore.subscribe((s, prev) => { if (s.activeWalk !== prev.activeWalk) check(); });
  const online = () => { if (pending()) void send(); };
  window.addEventListener("online", online);
  return () => {
    unsubscribe();
    window.removeEventListener("online", online);
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/** For tests: forgets what was sent. */
export function resetGroupWalkSync(): void {
  shared = null;
  sentKey = "";
  closed = new Set();
  sending = false;
  if (timer) clearTimeout(timer);
  timer = null;
}
