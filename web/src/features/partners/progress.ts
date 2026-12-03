// Shares a running Challenge Walk with the room this device is in: its
// mini-challenges and which are ticked, sent whole each time something
// changes (the walk starts, a box is ticked, the theme is swapped, the walk
// ends), so a send that missed is made good by the next one. Casual walks
// have no challenges and share nothing.
//
// Built-in themes go as their English text, which every member reads in
// their own language; custom themes go in the owner's own words.

import { RAW_THEMES } from "@/lib/content/catalog";
import type { WalkProgress } from "@/lib/rooms/protocol";
import { roomsApi, roomsEnabled } from "@/lib/roomsApi";
import { useAccount } from "@/state/account";
import { getData, useAppStore } from "@/state/appStore";
import type { AppData } from "@/state/types";
import { applySnapshot, handleRoomFailure } from "./roomStore";

/** The open walk as the room sees it, or null when there's nothing to share. */
export function walkProgressOf(data: Pick<AppData, "activeWalk" | "customThemes">): WalkProgress | null {
  const walk = data.activeWalk;
  if (!walk?.startedAt || walk.mode !== "guided") return null;
  const theme = RAW_THEMES.find((th) => th.id === walk.themeId) ?? data.customThemes.find((th) => th.id === walk.themeId);
  if (!theme) return null;
  const picks = walk.challengePicks ?? walk.challengesChecked.map((_, i) => i);
  const challenges: string[] = [];
  const done: boolean[] = [];
  picks.forEach((pick, i) => {
    const text = theme.challenges[pick];
    if (text === undefined) return;
    challenges.push(text);
    done.push(Boolean(walk.challengesChecked[i]));
  });
  if (!challenges.length) return null;
  return { themeId: theme.id, title: theme.title, challenges, done, startedAt: walk.startedAt, finishedAt: null };
}

/** Waits this long after a tick, so a few quick taps go as one request. */
const SEND_DELAY = 600;

/** The walk being shared and the room it goes to. Kept after the walk ends, to send it as finished. */
let shared: { code: string; progress: WalkProgress } | null = null;
/** What the server last accepted, so the same state isn't sent twice. */
let sentKey = "";
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

const keyOf = (s: { code: string; progress: WalkProgress }) => `${s.code} ${JSON.stringify(s.progress)}`;

/** Works out what the room should see now, and sends it shortly if it changed. */
function check(): void {
  const data = getData();
  const progress = walkProgressOf(data);
  if (progress) {
    // A walk is running: it goes to whichever room this device is in.
    shared = data.currentRoom ? { code: data.currentRoom, progress } : null;
  } else if (shared && shared.progress.finishedAt === null && !data.activeWalk) {
    // The walk just ended: the room it went to sees it as finished.
    shared = { code: shared.code, progress: { ...shared.progress, finishedAt: Date.now() } };
  }
  if (!shared || keyOf(shared) === sentKey) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void send(), SEND_DELAY);
}

async function send(): Promise<void> {
  timer = null;
  const target = shared;
  if (!target || sending || !roomsEnabled() || !useAccount.getState().user) return;
  if (!navigator.onLine) return; // sent when the connection comes back
  const key = keyOf(target);
  if (key === sentKey) return;
  sending = true;
  const res = await roomsApi.progress(target.code, target.progress);
  sending = false;
  if (res.ok) {
    sentKey = key;
    // Only the room on screen is refreshed: a finished walk may go to a room this device has since left.
    if (getData().currentRoom === target.code) applySnapshot(res.data.room);
  } else if (res.error !== "offline") {
    // Nothing a retry would fix. Don't try this state again.
    sentKey = key;
    if (getData().currentRoom === target.code) handleRoomFailure(res.error, { quiet: true });
  }
  // Something changed while that was on its way.
  if (shared && keyOf(shared) !== sentKey) check();
}

/** Starts sharing walk progress. Mounted once, with the walk engine. Returns a function that stops it. */
export function startProgressSharing(): () => void {
  check();
  const unsubscribe = useAppStore.subscribe((s, prev) => {
    if (s.activeWalk !== prev.activeWalk || s.currentRoom !== prev.currentRoom) check();
  });
  const online = () => { if (shared && keyOf(shared) !== sentKey) void send(); };
  window.addEventListener("online", online);
  return () => {
    unsubscribe();
    window.removeEventListener("online", online);
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/** For tests: forgets what was shared. */
export function resetProgressSharing(): void {
  shared = null;
  sentKey = "";
  sending = false;
  if (timer) clearTimeout(timer);
  timer = null;
}
