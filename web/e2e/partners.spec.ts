import { join } from "node:path";
import { expect, PARTNER, test, TEST_USER, type Page } from "./fixtures";

const PHOTOS = join(process.cwd(), "public/photos");
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text });
// Another person's changes arrive by polling, every 5 s while the room is lively.
const POLL = { timeout: 15_000 };

async function createRoom(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: /Start Photo Walk/ }).click();
  await page.locator(".walk-fab-menu").getByRole("button", { name: /Create Room/ }).click();
  await expect(page).toHaveURL(/\/partners\/$/);
  await expect(page.locator(".debrief-title")).toHaveText(/^[A-Z2-9]{6}$/);
  return (await page.locator(".debrief-title").textContent())!;
}

async function upload(page: Page, files: string[]) {
  await page.getByLabel("Choose photos").setInputFiles(files.map((f) => join(PHOTOS, f)));
  await expect(toast(page, /Shared (with the room|\d+ shots)/)).toBeVisible();
}

test("two people share a room from their own phones: photos with their camera settings", async ({ page: aki, openAs }) => {
  const errors: string[] = [];
  aki.on("pageerror", (err) => errors.push(err.message));
  const code = await createRoom(aki);
  // The QR beside the code opens the invite; tapping the QR copies it as an image.
  await aki.getByRole("button", { name: "Invite your walk partners" }).click();
  await expect(dialog(aki).locator(".room-qr svg")).toBeVisible();
  const link = (await dialog(aki).locator(".invite-link").textContent())!;
  expect(link).toMatch(new RegExp(`/partners/\\?room=${code}$`));
  await aki.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog(aki).getByRole("button", { name: "Copy the QR code" }).click();
  await expect(toast(aki, "QR code copied.")).toBeVisible();
  expect(await aki.evaluate(async () => (await navigator.clipboard.read())[0].types)).toContain("image/png");
  await aki.keyboard.press("Escape");
  await upload(aki, ["a_1.jpg"]);
  await expect(aki.locator(".split-pane")).toHaveCount(1, POLL);

  // Ken, signed in on his own phone, opens the invite link: he joins, and the code leaves the address.
  const ken = await openAs(PARTNER);
  await ken.goto(link);
  await expect(ken.locator(".debrief-title")).toHaveText(code);
  await expect(ken).toHaveURL(/\/partners\/$/);
  await expect(ken.getByRole("button", { name: /, 1 photo$/ })).toBeVisible();
  await expect(ken.locator(".room-person")).toHaveCount(2);
  await expect(ken.getByRole("button", { name: "Aki Tanaka (host)" })).toBeVisible();
  await expect(ken.getByRole("button", { name: "Ken Ito", exact: true })).toBeVisible();
  await upload(ken, ["a_33.jpg"]);

  // Aki's phone follows without a reload.
  await expect(aki.locator(".split-pane")).toHaveCount(2, POLL);
  await expect(aki.locator(".split-pane-photo img").first()).toHaveAttribute("src", /^blob:/);
  // Newest first.
  await expect(aki.locator(".split-pane-who").first()).toHaveAttribute("title", PARTNER.name);
  await expect(aki.locator(".split-pane-who").nth(1)).toHaveAttribute("title", TEST_USER.name);
  await expect(aki.locator(".split-pane").first()).toContainText("1/250s");

  expect(errors).toEqual([]);
});

test("a shared shot takes comments, opens in Analysis, and its poster can take it down", async ({ page }) => {
  await createRoom(page);
  await upload(page, ["a_1.jpg", "a_33.jpg"]);
  await page.locator(".split-pane-photo").first().click();
  await expect(dialog(page).locator(".detail-image")).toHaveAttribute("src", /^blob:/);
  // Opening a photo leaves the keyboard down: the comment box isn't focused.
  await expect(dialog(page).getByLabel("Add a comment")).not.toBeFocused();
  await expect(dialog(page)).toContainText("No comments yet. Be the first!");
  // A quick reaction goes into the box; Post sends it, and the comments slide up.
  await dialog(page).getByLabel("Add a comment").fill("Lovely light ");
  await dialog(page).getByRole("button", { name: "🔥" }).click();
  await dialog(page).getByRole("button", { name: "Post" }).click();
  const sheet = dialog(page).getByRole("region", { name: "Comments" });
  await expect(sheet.locator(".room-comment")).toHaveText(new RegExp(`${TEST_USER.name}.*Lovely light 🔥`));
  await expect(sheet).toHaveClass(/is-half/);
  // The handle takes it over the whole photo, the chevron puts it away.
  await sheet.getByRole("button", { name: "Expand comments" }).click();
  await expect(sheet).toHaveClass(/is-full/);
  await sheet.getByRole("button", { name: "Close comments" }).click();
  // Put away, it's hidden from screen readers too.
  await expect(dialog(page).locator(".room-comment-sheet")).toHaveClass(/is-closed/);
  await expect(sheet).toHaveCount(0);
  await expect(dialog(page).locator(".comment")).toHaveText(`${TEST_USER.name} Lovely light 🔥`);
  // Your own photo: no heart to tap.
  await expect(dialog(page).getByRole("button", { name: "Like this photo" })).toHaveCount(0);

  await dialog(page).getByRole("button", { name: "Analyze this shot" }).click();
  await expect(page).toHaveURL(/\/analysis\/$/);
  await expect(page.locator(".canvas-stack")).toBeVisible();

  await page.goto("/partners/");
  await page.locator(".split-pane-photo").first().click();
  await dialog(page).getByRole("button", { name: "Take down this photo" }).click();
  await dialog(page).getByRole("button", { name: "Delete for everyone" }).click();
  await expect(page.getByRole("button", { name: /, 1 photo$/ })).toBeVisible();
});

test("a member marks up a shared shot, drawn on and cropped, and the copy posts as feedback in its thread", async ({ page: aki, openAs }) => {
  const errors: string[] = [];
  aki.on("pageerror", (err) => errors.push(err.message));
  const code = await createRoom(aki);
  await upload(aki, ["a_1.jpg"]);

  const ken = await openAs(PARTNER);
  ken.on("pageerror", (err) => errors.push(err.message));
  await ken.goto(`/partners/?room=${code}`);
  await expect(ken.locator(".split-pane")).toHaveCount(1, POLL);
  await ken.locator(".split-pane-photo").first().click();
  const original = await dialog(ken).locator(".detail-image").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);

  // Cancel goes back to the photo; nothing to post until something changed.
  await dialog(ken).getByRole("button", { name: "Mark up this shot" }).click();
  const post = dialog(ken).getByRole("button", { name: "Post markup" });
  await expect(dialog(ken).locator(".markup-canvas")).toBeVisible();
  await expect(post).toBeDisabled();
  await dialog(ken).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(ken).getByRole("button", { name: "Mark up this shot" })).toBeVisible();

  // Draw a line, undo it, draw another in yellow.
  await dialog(ken).getByRole("button", { name: "Mark up this shot" }).click();
  const stage = dialog(ken).locator(".markup-stage");
  await expect(stage.locator("canvas")).toBeVisible();
  const box = (await stage.boundingBox())!;
  const line = async () => {
    await ken.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await ken.mouse.down();
    await ken.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 5 });
    await ken.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 5 });
    await ken.mouse.up();
  };
  await line();
  const undo = dialog(ken).getByRole("button", { name: "Undo" });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(post).toBeDisabled();
  await dialog(ken).getByRole("radio", { name: "Yellow" }).click();
  await line();
  await expect(post).toBeEnabled();

  // Crop it square, then drag a corner in: it stays square.
  await dialog(ken).getByRole("button", { name: "Crop", exact: true }).click();
  await dialog(ken).getByRole("button", { name: "1:1" }).click();
  const crop = dialog(ken).locator(".markup-crop");
  const square = (await crop.boundingBox())!;
  expect(Math.abs(square.width - square.height)).toBeLessThan(2);
  const corner = (await crop.locator(".markup-handle.is-se").boundingBox())!;
  await ken.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await ken.mouse.down();
  await ken.mouse.move(corner.x - 40, corner.y - 10, { steps: 5 });
  await ken.mouse.up();
  const smaller = (await crop.boundingBox())!;
  expect(smaller.width).toBeLessThan(square.width - 10);
  expect(Math.abs(smaller.width - smaller.height)).toBeLessThan(2);

  await dialog(ken).getByLabel("Add a note (optional)").fill("Horizon lower, crop tighter");
  await post.click();

  // Back on the photo with the comments open: the copy is in the thread, square, with the note.
  const sheet = dialog(ken).getByRole("region", { name: "Comments" });
  await expect(sheet).toHaveClass(/is-half/);
  await expect(sheet.locator(".room-comment")).toContainText(`${PARTNER.name}`);
  await expect(sheet.locator(".room-comment")).toContainText("Horizon lower, crop tighter");
  const copy = sheet.locator(".room-comment-image img");
  await expect(copy).toHaveAttribute("src", /^blob:/);
  const [w, h] = await copy.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
  expect(Math.abs(w - h)).toBeLessThanOrEqual(1);
  // The photo itself didn't change.
  expect(await dialog(ken).locator(".detail-image").evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual(original);

  // A tap opens it full size; another puts it away.
  await sheet.getByRole("button", { name: `Open ${PARTNER.name}'s marked-up copy` }).click();
  const view = ken.getByRole("dialog", { name: `${PARTNER.name}'s marked-up copy` });
  await expect(view.locator("img")).toHaveAttribute("src", /^blob:/);
  await expect(view).toContainText("Horizon lower, crop tighter");
  await view.getByRole("button", { name: "Close" }).click();
  await expect(view).toHaveCount(0);

  // Aki sees it on her phone, downloaded from the room.
  await expect(aki.locator(".split-pane")).toHaveCount(1);
  await aki.locator(".split-pane-photo").first().click();
  await expect(dialog(aki).locator(".comment")).toContainText("Marked-up copy", POLL);
  await dialog(aki).getByRole("button", { name: "Marked-up copy" }).click();
  await expect(dialog(aki).getByRole("region", { name: "Comments" }).locator(".room-comment-image img")).toHaveAttribute("src", /^blob:/);

  expect(errors).toEqual([]);
});

test("members rate each other's shots, and the room sorts by top rated", async ({ page: aki, openAs }) => {
  const code = await createRoom(aki);
  await upload(aki, ["a_1.jpg", "a_33.jpg"]);
  const ken = await openAs(PARTNER);
  await ken.goto(`/partners/?room=${code}`);
  await expect(ken.locator(".split-pane")).toHaveCount(2);

  // Ken likes the newest shot with a double tap, then the heart takes it back.
  await ken.locator(".split-pane-photo").first().click();
  const heart = dialog(ken).getByRole("button", { name: "Like this photo" });
  await dialog(ken).locator(".room-photo-frame").dblclick();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await expect(dialog(ken)).toContainText("1 like");
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "false");
  await expect(dialog(ken).locator(".room-like-count")).toHaveCount(0);
  await heart.click();
  await expect(dialog(ken)).toContainText("1 like");
  await ken.keyboard.press("Escape");

  // Ken rates the older shot (second, newest first) four stars.
  await ken.locator(".split-pane-photo").nth(1).click();
  const stars = dialog(ken).getByRole("radiogroup", { name: "Rate this photo" });
  await expect(dialog(ken)).toContainText("No ratings yet.");
  await stars.getByRole("radio", { name: "4 stars" }).click();
  await expect(stars.getByRole("radio", { name: "4 stars" })).toHaveAttribute("aria-checked", "true");
  await expect(dialog(ken)).toContainText("Average 4.0 stars from 1 rating");
  await ken.keyboard.press("Escape");
  await expect(ken.getByRole("img", { name: "Average 4.0 stars from 1 rating" })).toBeVisible();

  // Top rated puts it first.
  await ken.getByRole("button", { name: "Top rated" }).click();
  await expect(ken.locator(".split-pane").first().locator(".split-pane-rating")).toHaveText("★ 4.0 (1)");

  // Aki sees the totals on her own shot, but can't rate it.
  await expect(aki.locator(".split-pane-rating")).toHaveText("★ 4.0 (1)", POLL);
  await aki.locator(".split-pane-photo").nth(1).click();
  await expect(dialog(aki)).toContainText("Average 4.0 stars from 1 rating");
  await expect(dialog(aki).getByRole("radiogroup")).toHaveCount(0);
  await aki.keyboard.press("Escape");
  // ...and Ken's like on her newest shot.
  await aki.locator(".split-pane-photo").first().click();
  await expect(dialog(aki)).toContainText("1 like", POLL);
  await aki.keyboard.press("Escape");

  // Tapping the same star again takes the rating back.
  await ken.locator(".split-pane-photo").first().click();
  await stars.getByRole("radio", { name: "4 stars" }).click();
  await expect(dialog(ken)).toContainText("No ratings yet.");
});

test("a member starts a group walk from the room, others join with the same challenges and clock, and the room shows who did what", async ({ page: aki, openAs }) => {
  const errors: string[] = [];
  aki.on("pageerror", (err) => errors.push(err.message));
  const code = await createRoom(aki);
  const ken = await openAs(PARTNER);
  ken.on("pageerror", (err) => errors.push(err.message));
  await ken.goto(`/partners/?room=${code}`);
  await expect(ken.locator(".debrief-title")).toHaveText(code);

  // Aki starts it from the room: a Challenge Walk's brief, then the room has it.
  await aki.getByRole("button", { name: "Start a group walk" }).click();
  await expect(dialog(aki)).toContainText(`Group walk for room ${code}`);
  await dialog(aki).getByRole("button", { name: "Start group walk" }).click();
  await expect(aki).toHaveURL(/\/live\/$/);
  await expect(toast(aki, "Group walk started.")).toBeVisible();
  const akiChallenges = await aki.locator(".mission-card .challenge-item").allTextContents();
  const theme = await aki.locator(".mission-title").textContent();
  // One clock for everyone: no pausing, no swapping the theme.
  await expect(aki.getByRole("button", { name: "Pause Walk" })).toBeDisabled();
  await expect(aki.getByRole("button", { name: "Change Theme" })).toHaveCount(0);

  // Ken sees it in the room and joins: same theme, same challenges, same countdown.
  await expect(ken.getByRole("button", { name: "Join the group walk" })).toBeVisible(POLL);
  await expect(ken.locator(".group-walk")).toContainText(`Started by ${TEST_USER.name}`);
  await ken.getByRole("button", { name: "Join the group walk" }).click();
  await expect(ken).toHaveURL(/\/live\/$/);
  await expect(ken.locator(".mission-title")).toHaveText(theme!);
  expect(await ken.locator(".mission-card .challenge-item").allTextContents()).toEqual(akiChallenges);
  const clock = (page: Page) => page.getByRole("timer").textContent();
  expect(Math.abs(toSeconds(await clock(ken)) - toSeconds(await clock(aki)))).toBeLessThanOrEqual(2);

  // Ken ticks the second challenge; Aki ticks the first. Each shows up in the room against the right one.
  await ken.locator(".mission-card .challenge-check").nth(1).check();
  await aki.locator(".mission-card .challenge-check").first().check();
  await ken.locator(".your-room").getByRole("button", { name: "Enter Room" }).click();
  await expect(ken).toHaveURL(/\/partners\/$/);
  const rows = ken.locator(".group-walk-list li");
  await expect(rows.nth(0).getByRole("img", { name: `Done by ${TEST_USER.name}` })).toBeVisible(POLL);
  await expect(rows.nth(1).getByRole("img", { name: `Done by ${PARTNER.name}` })).toBeVisible();
  await expect(ken.getByRole("button", { name: "Back to the group walk" })).toBeVisible();

  // Aki finishes early: nobody new can join, but Ken's walk carries on.
  await aki.getByRole("link", { name: "Walks", exact: true }).click();
  await aki.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(aki).getByRole("button", { name: "Finish Walk" }).click();
  await expect(dialog(aki).getByRole("heading", { name: "Walk complete!" })).toBeVisible();
  await expect(ken.locator(".group-walk")).toContainText("Others can keep going", POLL);
  await expect(ken.getByRole("button", { name: "Back to the group walk" })).toBeVisible();

  expect(errors).toEqual([]);
});

/** "12:34" or "1:02:03" as seconds. */
function toSeconds(text: string | null): number {
  return (text ?? "").trim().split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

test("the + on Walks starts a group walk after asking which room, or makes one", async ({ page: aki, openAs }) => {
  // No rooms yet: the picker makes one, and the walk is for it.
  await aki.goto("/");
  await aki.getByRole("button", { name: /Start Photo Walk/ }).click();
  await aki.locator(".walk-fab-menu").getByRole("button", { name: "Group Walk" }).click();
  await expect(dialog(aki).getByRole("heading", { name: "Which room?" })).toBeVisible();
  await dialog(aki).getByRole("button", { name: "Create Room" }).click();
  await expect(dialog(aki)).toContainText(/Group walk for room [A-Z2-9]{6}/);
  const code = (await dialog(aki).locator(".walk-brief-group").textContent())!.match(/room ([A-Z2-9]{6})/)![1];
  await dialog(aki).getByRole("button", { name: "Start group walk" }).click();
  await expect(aki).toHaveURL(/\/live\/$/);

  // Ken is in that room; his picker says its walk is on, and takes him in to join.
  const ken = await openAs(PARTNER);
  await ken.goto(`/partners/?room=${code}`);
  await expect(ken.locator(".debrief-title")).toHaveText(code);
  await ken.goto("/");
  await ken.getByRole("button", { name: /Start Photo Walk/ }).click();
  await ken.locator(".walk-fab-menu").getByRole("button", { name: "Group Walk" }).click();
  const row = dialog(ken).locator(".your-room").filter({ hasText: code });
  await row.getByRole("button", { name: "Join its walk" }).click();
  await expect(ken).toHaveURL(/\/partners\/$/);
  await ken.getByRole("button", { name: "Join the group walk" }).click();
  await expect(ken).toHaveURL(/\/live\/$/);

  // With the walk over, the same room is offered for a new one. The room
  // hears the walk closed a moment after it ends, so wait for that.
  await aki.getByRole("link", { name: "Walks", exact: true }).click();
  const closed = aki.waitForResponse((r) => r.url().includes("/api/rooms/walks/close/") && r.ok());
  await aki.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(aki).getByRole("button", { name: "Finish Walk" }).click();
  await dialog(aki).getByRole("button", { name: "Done" }).click();
  await closed;
  await aki.getByRole("button", { name: /Start Photo Walk/ }).click();
  await aki.locator(".walk-fab-menu").getByRole("button", { name: "Group Walk" }).click();
  await dialog(aki).locator(".your-room").filter({ hasText: code }).getByRole("button", { name: "Use this room" }).click();
  await expect(dialog(aki)).toContainText(`Group walk for room ${code}`);
});

test("the host removes someone, who can't come back", async ({ page: aki, openAs }) => {
  const code = await createRoom(aki);
  const ken = await openAs(PARTNER);
  await ken.goto(`/partners/?room=${code}`);
  await expect(ken.locator(".debrief-title")).toHaveText(code);
  // Only the host sees Remove; Ken leaves rather than closes.
  await ken.getByRole("button", { name: "Aki Tanaka (host)" }).click();
  await expect(dialog(ken)).toContainText("Aki Tanaka");
  await expect(dialog(ken).getByRole("button", { name: "Remove from room" })).toHaveCount(0);
  await ken.keyboard.press("Escape");
  await expect(ken.getByRole("button", { name: "Leave Room" })).toBeVisible();

  await expect(aki.locator(".room-person")).toHaveCount(2, POLL);
  await aki.getByRole("button", { name: "Ken Ito", exact: true }).click();
  await dialog(aki).getByRole("button", { name: "Remove from room" }).click();
  await dialog(aki).getByRole("button", { name: "Remove from room" }).click();
  await expect(aki.locator(".room-person")).toHaveCount(1);

  await expect(toast(ken, "You were removed from this room.")).toBeVisible(POLL);
  await expect(ken.getByText("No active room yet.")).toBeVisible();
  await ken.goto(`/partners/?room=${code}`);
  await expect(toast(ken, "You were removed from this room.")).toBeVisible();
});

test("rooms you're in show on the Live Walk card on another device", async ({ page: aki, openAs }) => {
  const code = await createRoom(aki);
  const ken = await openAs(PARTNER);
  await ken.goto(`/partners/?room=${code}`);
  await expect(ken.locator(".debrief-title")).toHaveText(code);
  // Ken's other phone: no room on this device yet, but once he is out on a
  // walk the Live Walk card lists his rooms.
  const kenAgain = await openAs(PARTNER);
  await kenAgain.goto("/");
  await kenAgain.getByRole("button", { name: /Start Photo Walk/ }).click();
  await kenAgain.locator(".walk-fab-menu").getByRole("button", { name: /Casual Walk/ }).click();
  await dialog(kenAgain).getByRole("button", { name: "Start shooting" }).click();
  await expect(kenAgain).toHaveURL(/\/live\/$/);
  await kenAgain.locator(".your-room", { hasText: code }).getByRole("button", { name: "Enter room" }).click();
  await expect(kenAgain).toHaveURL(/\/partners\/$/);
  await expect(kenAgain.locator(".debrief-title")).toHaveText(code);
});

test("the + button makes a room, and offers the same choices once you're in one", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Start Photo Walk/ }).click();
  await page.locator(".walk-fab-menu").getByRole("button", { name: /Create Room/ }).click();
  await expect(page).toHaveURL(/\/partners\/$/);
  const code = (await page.locator(".debrief-title").textContent())!;
  expect(code).toMatch(/^[A-Z2-9]{6}$/);

  await page.goto("/");
  await page.getByRole("button", { name: /Start Photo Walk/ }).click();
  const menu = page.locator(".walk-fab-menu");
  await expect(menu.locator(".walk-fab-option strong")).toHaveText(["Challenge Walk", "Casual Walk", "Group Walk", "Create Room", "Join Room"]);
});

test("the + button joins someone else's room by its code", async ({ page: aki, openAs }) => {
  const code = await createRoom(aki);
  const ken = await openAs(PARTNER);
  await ken.goto("/");
  await ken.getByRole("button", { name: /Start Photo Walk/ }).click();
  await ken.locator(".walk-fab-menu").getByRole("button", { name: /Join Room/ }).click();
  await dialog(ken).getByPlaceholder("Room code").fill(code);
  await dialog(ken).getByRole("button", { name: "Join" }).click();
  await expect(ken).toHaveURL(/\/partners\/$/);
  await expect(ken.locator(".debrief-title")).toHaveText(code);
});
