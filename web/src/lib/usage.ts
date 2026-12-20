// Which screens and tools people use. Walks, the album and analysis all keep
// their data on the phone, so the app notes small named events instead
// ("analysis.overlay" with "thirds") and sends them to /api/usage/ in batches,
// signed in as the person. Never a photo, a note, a tag or a place.
//
// Events wait in their own localStorage key, so a walk with no signal loses
// nothing: they go out a little after they happen, when the app is put away,
// and when the connection comes back. The static build has no server, so
// there it notes nothing.

import { USAGE_LIMITS, USAGE_NAME, type UsageEvent } from "./usageProtocol";
import { accountsEnabled } from "./authApi";

export const USAGE_QUEUE_KEY = "photoeye:usage-queue";
const MAX_QUEUED = 1000; // a month offline, give or take
const SEND_AFTER_MS = 30_000;
const ENDPOINT = "/api/usage/";

// Unit tests turn it on themselves, so other tests never queue anything.
let testOverride: boolean | null = null;

function enabled(): boolean {
  if (testOverride !== null) return testOverride;
  return typeof window !== "undefined" && accountsEnabled() && process.env.NODE_ENV !== "test";
}

export function enableUsageForTests(on: boolean | null): void {
  testOverride = on;
}

export function readUsageQueue(): UsageEvent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(USAGE_QUEUE_KEY) || "[]");
    return Array.isArray(list) ? (list as UsageEvent[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(list: UsageEvent[]): void {
  try {
    if (list.length) localStorage.setItem(USAGE_QUEUE_KEY, JSON.stringify(list));
    else localStorage.removeItem(USAGE_QUEUE_KEY);
  } catch {
    // A full storage loses a few counts, nothing the person would miss.
  }
}

/** Adds an event to the queue. Exported for tests; the app calls track(). */
export function enqueueUsage(name: string, detail?: string, at = Date.now()): void {
  if (!USAGE_NAME.test(name)) {
    console.warn(`PhotoEYE: "${name}" is not a usage event name.`);
    return;
  }
  const event: UsageEvent = detail ? { name, detail: detail.slice(0, USAGE_LIMITS.detail), at } : { name, at };
  writeQueue([...readUsageQueue(), event].slice(-MAX_QUEUED));
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** Notes that something was used: `track("analysis.overlay", "thirds")`. */
export function track(name: string, detail?: string): void {
  if (!enabled()) return;
  enqueueUsage(name, detail);
  timer ??= setTimeout(() => { timer = null; void flushUsage(); }, SEND_AFTER_MS);
}

let sending = false;

/**
 * Sends the queue in batches, oldest first. A batch the server turned away
 * (signed out, say) is dropped, not retried: it would only be refused again,
 * and when someone else signs in they mustn't inherit it. Only a request that
 * never arrived keeps the queue for later.
 */
export async function flushUsage(): Promise<number> {
  if (sending || !navigator.onLine) return 0;
  sending = true;
  let sent = 0;
  try {
    for (;;) {
      const batch = readUsageQueue().slice(0, USAGE_LIMITS.batch);
      if (!batch.length) break;
      let res: Response;
      try {
        res = await fetch(ENDPOINT, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ events: batch }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch {
        break;
      }
      if (res.status >= 500) break;
      // Re-read: more may have been noted while this one was out.
      writeQueue(readUsageQueue().slice(batch.length));
      sent += res.ok ? batch.length : 0;
    }
  } finally {
    sending = false;
  }
  return sent;
}

/**
 * The app is going to the background, and may never come back: hand what's
 * queued to the browser, which sends it even after the page is gone.
 */
function sendOnLeave(): void {
  if (sending || !navigator.onLine) return;
  const batch = readUsageQueue().slice(0, USAGE_LIMITS.batch);
  if (!batch.length) return;
  const blob = new Blob([JSON.stringify({ events: batch })], { type: "application/json" });
  if (navigator.sendBeacon?.(ENDPOINT, blob)) writeQueue(readUsageQueue().slice(batch.length));
}

/** The name and detail in a data-track="screen.thing" or "screen.thing:detail" mark. */
function readMark(el: Element | null | undefined): [string, string | undefined] | null {
  const mark = el?.getAttribute("data-track");
  if (!mark) return null;
  const cut = mark.indexOf(":");
  return cut < 0 ? [mark, undefined] : [mark.slice(0, cut), mark.slice(cut + 1)];
}

/** Picks and switches report what was chosen, on change, so a tap that only opens a list isn't counted. */
const isChoice = (el: Element): el is HTMLSelectElement | HTMLInputElement =>
  el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio"));

function onTap(event: MouseEvent): void {
  const el = (event.target as Element | null)?.closest?.("[data-track]");
  const mark = readMark(el);
  if (!el || !mark || isChoice(el) || (el as HTMLButtonElement).disabled) return;
  track(...mark);
}

function onChoice(event: Event): void {
  const el = event.target as Element | null;
  if (!el || !isChoice(el) || !el.hasAttribute("data-track")) return;
  const [name, detail] = readMark(el)!;
  const value = el instanceof HTMLSelectElement ? el.value : el.type === "checkbox" ? (el.checked ? "on" : "off") : el.value;
  track(name, detail ?? value);
}

/** Starts noting: the open itself, marked taps, and sending. Returns a stop. */
export function startUsage(): () => void {
  if (!enabled()) return () => {};
  track("app.open", window.matchMedia?.("(display-mode: standalone)").matches ? "installed" : "browser");
  const onHidden = () => { if (document.visibilityState === "hidden") sendOnLeave(); };
  const onOnline = () => void flushUsage();
  document.addEventListener("click", onTap, { capture: true });
  document.addEventListener("change", onChoice, { capture: true });
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("online", onOnline);
  void flushUsage();
  return () => {
    document.removeEventListener("click", onTap, { capture: true });
    document.removeEventListener("change", onChoice, { capture: true });
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("online", onOnline);
  };
}
