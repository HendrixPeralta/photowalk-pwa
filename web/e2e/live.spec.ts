import { join } from "node:path";
import { expect, PARTNER, test, type Page } from "./fixtures";

const PHOTOS = join(process.cwd(), "public/photos");
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text });
const photosCell = (page: Page) => page.locator(".walk-clock-count");

/** Starts a walk from the Live tab and begins shooting. */
async function startWalk(page: Page) {
  await page.goto("/");
  await page.getByRole("link", { name: "Live Walk", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator(".mission-card")).toBeVisible();
}

test("photos logged on a walk show up with their camera data", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await startWalk(page);
  await expect(photosCell(page)).toHaveText("0");

  await page.getByRole("main").locator("input[type=file]").setInputFiles([join(PHOTOS, "a_33.jpg"), join(PHOTOS, "a_1.jpg")]);
  await expect(toast(page, "2 photos logged.")).toBeVisible();
  await expect(photosCell(page)).toHaveText("2");
  await expect(page.locator(".capture-chip")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Log Photo #3" })).toBeVisible();

  // Label the first photo, then remove it: the other becomes #1.
  await page.locator(".capture-chip").first().click();
  await expect(dialog(page).getByRole("heading", { name: "Frame #1" })).toBeVisible();
  await expect(dialog(page).locator(".detail-image")).toHaveAttribute("src", /^blob:/);
  await dialog(page).getByLabel("Label").fill("Portal");
  await dialog(page).getByRole("button", { name: "Save label" }).click();
  await expect(page.locator(".capture-chip").first()).toContainText("#1 Portal");

  await page.locator(".capture-chip").first().click();
  await dialog(page).getByRole("button", { name: "Delete photo" }).click();
  await expect(photosCell(page)).toHaveText("1");
  await expect(page.locator(".capture-chip")).toHaveText(/^#1/);

  // Finishing counts the walk's photos in the summary.
  await page.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(page).getByRole("button", { name: "Complete Walk" }).click();
  await expect(dialog(page).locator(".summary-stat-value").nth(1)).toHaveText(/^\d+ photos?$/);
  await expect(dialog(page).locator(".summary-stat-delta").nth(1)).toHaveText("+1 this walk");
  expect(errors).toEqual([]);
});

test("photos older than the newest three can still be deleted", async ({ page }) => {
  await startWalk(page);
  const files = ["a_33.jpg", "a_1.jpg", "a_49.jpg", "a_31.jpg"].map((f) => join(PHOTOS, f));
  await page.getByRole("main").locator("input[type=file]").setInputFiles(files);
  await expect(toast(page, "4 photos logged.")).toBeVisible();
  await expect(page.locator(".capture-chip")).toHaveCount(3);

  // #1 is off the strip: reach it through See all, delete it, land back on the grid.
  await page.getByRole("button", { name: "See all 4 photos" }).click();
  await expect(dialog(page).locator(".album-thumb")).toHaveCount(4);
  await dialog(page).getByRole("button", { name: "Frame #1" }).click();
  await dialog(page).getByRole("button", { name: "Delete photo" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Photos on this walk" })).toBeVisible();
  await expect(dialog(page).locator(".album-thumb")).toHaveCount(3);
  await expect(photosCell(page)).toHaveText("3");
  await expect(page.getByRole("button", { name: /^See all/ })).toBeHidden();
});

test("a walk's photos go to the room, all or some, within the limits shown", async ({ page }) => {
  await startWalk(page);
  await page.getByRole("button", { name: "Create Room" }).click();
  await expect(toast(page, /Room [A-Z2-9]{6} created/)).toBeVisible();
  const files = ["a_33.jpg", "a_1.jpg", "a_49.jpg"].map((f) => join(PHOTOS, f));
  await page.getByRole("main").locator("input[type=file]").setInputFiles(files);
  await expect(toast(page, "3 photos logged.")).toBeVisible();

  // Every photo starts picked; leave #2 out.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await expect(dialog(page).getByRole("button", { name: "Room", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog(page).locator(".room-chip[aria-pressed=true]")).toHaveText(/^[A-Z2-9]{6}/);
  await expect(dialog(page).locator(".share-stat").first()).toContainText("0/200");
  await expect(dialog(page).locator(".share-stat").last()).toContainText("60/60");
  await expect(dialog(page).locator(".share-thumb[aria-pressed=true]")).toHaveCount(3);
  await dialog(page).getByRole("button", { name: "Frame #2" }).click();
  await dialog(page).getByRole("button", { name: "Share 2 photos" }).click();
  await expect(toast(page, "Shared 2 shots with the room.")).toBeVisible();
  await expect(dialog(page)).toBeHidden();

  // Opened again, the counter has moved and only the photo left out is picked.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await expect(dialog(page).locator(".share-stat").first()).toContainText("2/200");
  await expect(dialog(page).locator(".share-stat").last()).toContainText("58/60");
  await expect(dialog(page).getByRole("button", { name: "Frame #1" })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog(page).getByRole("button", { name: "Frame #1" })).toContainText("Posted");
  await expect(dialog(page).getByRole("button", { name: "Frame #2" })).toHaveAttribute("aria-pressed", "true");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  // The walk summary's share button posts the rest, then goes back to the summary.
  await page.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(page).getByRole("button", { name: "Complete Walk" }).click();
  await dialog(page).getByRole("button", { name: "Share your shots" }).click();
  await dialog(page).getByRole("button", { name: "Share 1 photo" }).click();
  await expect(toast(page, "Shared with the room.")).toBeVisible();
  await expect(dialog(page).getByRole("heading", { name: "Walk complete!" })).toBeVisible();
});

test("walk photos can go to the album instead, or to another room found by search or code", async ({ page, openAs }) => {
  // Ken has a room of his own and tells Aki its code.
  const ken = await openAs(PARTNER);
  await ken.goto("/");
  const kenCode = await ken.evaluate(async () => {
    const res = await fetch("/api/rooms/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme: "Harbor" }) });
    return (await res.json()).room.code as string;
  });

  await startWalk(page);
  await page.getByRole("button", { name: "Create Room" }).click();
  await expect(toast(page, /Room [A-Z2-9]{6} created/)).toBeVisible();
  const myCode = (await page.locator(".room-code-card").textContent())!;
  await page.getByRole("main").locator("input[type=file]").setInputFiles(["a_33.jpg", "a_1.jpg"].map((f) => join(PHOTOS, f)));
  await expect(toast(page, "2 photos logged.")).toBeVisible();

  // To the album: no room limits, and the photos are marked once saved.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await dialog(page).getByRole("button", { name: "Album", exact: true }).click();
  await expect(dialog(page).locator(".share-stats")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Save 2 photos" }).click();
  await expect(toast(page, "Added 2 photos to your Reference Album.")).toBeVisible();
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await dialog(page).getByRole("button", { name: "Album", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Frame #1" })).toContainText("In album");
  await expect(dialog(page).locator(".share-thumb[aria-pressed=true]")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  // Search finds my room by part of its code; Ken's full code offers to join it.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  const search = dialog(page).getByRole("searchbox", { name: "Search your rooms or enter a code" });
  await search.fill(myCode.slice(0, 3));
  await expect(dialog(page).locator(".room-chip")).toHaveText([new RegExp(`^${myCode}`)]);
  await search.fill(kenCode.toLowerCase());
  await dialog(page).locator(".room-chip-join", { hasText: kenCode }).click();
  await expect(dialog(page).locator(".room-chip[aria-pressed=true]")).toContainText(kenCode);
  await expect(dialog(page).locator(".share-stat").first()).toContainText("0/200");
  await dialog(page).getByRole("button", { name: "Share 2 photos" }).click();
  await expect(toast(page, "Shared 2 shots with the room.")).toBeVisible();

  // Reopened, both rooms are chips, Ken's with its theme.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await expect(dialog(page).getByRole("button", { name: `Room ${kenCode}, Harbor` })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: `Room ${myCode}`, exact: true })).toBeVisible();
});

test("walk photos go to other apps through the phone's share sheet", async ({ page }) => {
  // Headless Chromium has no share sheet: stand one in that records what it was handed.
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { names: string[]; types: string[] }[]; cancelNext: boolean };
    w.shared = [];
    w.cancelNext = false;
    navigator.canShare = (data?: ShareData) => Boolean(data?.files?.length);
    navigator.share = async (data?: ShareData) => {
      if (w.cancelNext) {
        w.cancelNext = false;
        throw new DOMException("Share canceled", "AbortError");
      }
      const files = data?.files ?? [];
      w.shared.push({ names: files.map((f) => f.name), types: files.map((f) => f.type) });
    };
  });
  const shared = () => page.evaluate(() => (window as unknown as { shared: unknown[] }).shared);

  await startWalk(page);
  await page.getByRole("main").locator("input[type=file]").setInputFiles(["a_33.jpg", "a_1.jpg", "a_49.jpg"].map((f) => join(PHOTOS, f)));
  await expect(toast(page, "3 photos logged.")).toBeVisible();

  // Closing the share sheet without picking an app keeps the sheet open, with no error.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await dialog(page).getByRole("button", { name: "Apps", exact: true }).click();
  await expect(dialog(page).locator(".share-thumb[aria-pressed=true]")).toHaveCount(3);
  await page.evaluate(() => { (window as unknown as { cancelNext: boolean }).cancelNext = true; });
  await dialog(page).getByRole("button", { name: "Share 3 photos" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Share or save photos" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Couldn't" })).toHaveCount(0);

  // Leave #2 out: the other two go to the share sheet as JPEG files, and the sheet closes.
  await dialog(page).getByRole("button", { name: "Frame #2" }).click();
  await dialog(page).getByRole("button", { name: "Share 2 photos" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(await shared()).toEqual([{ names: ["photoeye-1.jpg", "photoeye-3.jpg"], types: ["image/jpeg", "image/jpeg"] }]);

  // Nothing is marked as posted: the share sheet can't say whether it was.
  await page.locator(".capture-actions-row").getByRole("button", { name: "Share or save" }).click();
  await dialog(page).getByRole("button", { name: "Apps", exact: true }).click();
  await expect(dialog(page).locator(".share-thumb[aria-pressed=true]")).toHaveCount(3);
  await expect(dialog(page).getByRole("button", { name: "Frame #1" })).not.toContainText("Posted");
});

test("pausing freezes the walk clock until it is resumed", async ({ page }) => {
  await page.clock.install();
  await startWalk(page);
  const clock = page.locator(".walk-clock-time");

  await page.clock.runFor(5_000);
  await expect(clock).toHaveText("00:05");
  await page.getByRole("button", { name: "Pause Walk" }).click();
  await expect(toast(page, "Walk paused.")).toBeVisible();

  await page.clock.runFor(60_000);
  await expect(clock).toHaveText("00:05");

  await page.getByRole("button", { name: "Resume Walk" }).click();
  await page.clock.runFor(3_000);
  await expect(clock).toHaveText("00:08");
});

test("a guided walk shows its countdown and checklist progress", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Start Photo Walk/ }).click();
  await page.getByRole("button", { name: "Challenge Walk" }).click();
  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(page).toHaveURL(/\/live\/$/);

  await expect(page.locator(".walk-clock-mode")).toHaveText(/30 min/);
  await expect(page.locator(".walk-clock-left")).toHaveText(/^(30:00|29:5\d) left$/);
  await expect(page.locator(".mission-progress-text")).toHaveText("Progress: 0%");
  const pips = page.locator(".mission-pip");
  const total = await pips.count();
  expect(total).toBeGreaterThan(0);

  await page.locator(".mission-card .challenge-check").first().check();
  await expect(page.locator(".mission-pip.done")).toHaveCount(1);
  await expect(page.locator(".mission-progress-text")).toHaveText(`Progress: ${Math.round(100 / total)}%`);
});

test("the theme card folds away and its theme can be changed mid-walk", async ({ page }) => {
  await startWalk(page);
  const title = page.locator(".mission-title");
  const hint = page.locator(".mission-hint");

  await title.click();
  await expect(hint).toBeHidden();
  await title.click();
  await expect(hint).toBeVisible();

  const before = await title.textContent();
  await page.getByRole("button", { name: "Change Theme" }).click();
  await expect(hint).toBeVisible();
  const other = dialog(page).locator(".theme-pick-item").filter({ hasNotText: before ?? "" }).first();
  const next = await other.locator("strong").textContent();
  await other.click();
  await expect(dialog(page)).toBeHidden();
  await expect(title).toHaveText(next ?? "");
  await expect(page.locator(".walk-clock-time")).not.toHaveText("--:--");
});

test("with no walk under way, Live offers only to start one", async ({ page }) => {
  await page.goto("/live/");
  await expect(page.getByRole("button", { name: "Create Room" })).toHaveCount(0);
  await page.locator(".live-start").click();
  await expect(dialog(page).getByRole("button", { name: "Start shooting" })).toBeVisible();
});

test("walk partners can create a room or are told when a code doesn't work", async ({ page }) => {
  await startWalk(page);
  await page.getByRole("button", { name: "Join Room" }).click();
  await dialog(page).getByPlaceholder("Room code").fill("nope");
  await dialog(page).getByRole("button", { name: "Join" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("That doesn't look like a room code.");
  await dialog(page).getByPlaceholder("Room code").fill("ZZZ999");
  await dialog(page).getByRole("button", { name: "Join" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Room not found");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Create Room" }).click();
  await expect(toast(page, /Room [A-Z2-9]{6} created/)).toBeVisible();
  await expect(page.locator(".your-room")).toHaveCount(1);
  await expect(page.locator(".room-code-card")).toHaveText(/^[A-Z2-9]{6}$/);
  await page.getByRole("button", { name: "Enter room" }).click();
  await expect(page).toHaveURL(/\/partners\/$/);
  await page.getByRole("link", { name: "Live Walk" }).click();
  await expect(page).toHaveURL(/\/live\/$/);
});
