import { expect, test, type Page } from "./fixtures";

/** Fails the test on any console error or uncaught exception. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("photoeye:state")!).state);
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text });

async function openBrief(page: Page, mode: "Casual Walk" | "Challenge Walk" = "Casual Walk") {
  await page.goto("/");
  await page.getByRole("button", { name: /Start Photo Walk/ }).click();
  await page.getByRole("button", { name: mode }).click();
  await expect(dialog(page).getByRole("button", { name: "Start shooting" })).toBeVisible();
}

test("a casual walk runs from the brief to the summary", async ({ page }) => {
  const errors = watchErrors(page);
  await openBrief(page);
  const before = await saved(page);

  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(page).toHaveURL(/\/live\/$/);
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator(".nav-live")).toBeVisible();

  await page.getByRole("link", { name: "Walks", exact: true }).click();
  await expect(page.locator(".walk-dock")).toBeVisible();
  await expect(page.getByRole("button", { name: /Start Photo Walk/ })).toHaveCount(0);

  // Backing out of the confirmation keeps the walk going.
  await page.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(toast(page, "Still on your walk.")).toBeVisible();
  await expect(page.locator(".walk-dock")).toBeVisible();

  await page.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(page).getByRole("button", { name: "Finish Walk" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Walk complete!" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Done" }).click();

  await expect(page.getByRole("button", { name: /Start Photo Walk/ })).toBeVisible();
  const after = await saved(page);
  expect(after.activeWalk).toBeNull();
  expect(after.walkHistory.length).toBe(before.walkHistory.length + 1);
  expect(after.profile.walksCompleted).toBe(before.profile.walksCompleted + 1);
  await expect(page.locator(".activity-lifetime")).toContainText(`${after.profile.walksCompleted} walks`);
  expect(errors).toEqual([]);
});

test("a walk started by mistake can be discarded without counting", async ({ page }) => {
  const errors = watchErrors(page);
  await openBrief(page);
  const before = await saved(page);
  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(page).toHaveURL(/\/live\/$/);

  // Cancel keeps the walk going.
  await page.getByRole("button", { name: "Discard Walk" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Discard this walk?" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(toast(page, "Still on your walk.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish Walk" })).toBeVisible();

  await page.getByRole("button", { name: "Discard Walk" }).click();
  await dialog(page).getByRole("button", { name: "Discard Walk" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(toast(page, "Walk discarded.")).toBeVisible();

  await page.getByRole("link", { name: "Walks", exact: true }).click();
  await expect(page.getByRole("button", { name: /Start Photo Walk/ })).toBeVisible();
  const after = await saved(page);
  expect(after.activeWalk).toBeNull();
  expect(after.walkHistory.length).toBe(before.walkHistory.length);
  expect(after.profile.walksCompleted).toBe(before.profile.walksCompleted);
  expect(after.activityLog).toEqual(before.activityLog);
  expect(errors).toEqual([]);
});

test("a guided walk nudges halfway and ends itself when time is up", async ({ page }) => {
  await page.clock.install();
  await openBrief(page, "Challenge Walk");
  await dialog(page).getByLabel("Walk length").selectOption("2");
  await expect(dialog(page).getByLabel("Walk length")).toHaveValue("2");
  await expect(dialog(page).locator(".challenge-check").first()).toBeVisible();
  await dialog(page).locator(".challenge-check").first().check();
  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(page).toHaveURL(/\/live\/$/);

  await page.clock.runFor(61_000);
  await expect(toast(page, "Halfway there! Try:")).toBeVisible();

  await page.clock.runFor(60_000);
  await expect(dialog(page).getByRole("heading", { name: "Time's up, nice work!" })).toBeVisible();
  await expect(dialog(page)).toContainText(/1 of \d+ mini-challenges done/);
  const state = await saved(page);
  expect(state.activeWalk).toBeNull();
  expect(state.walkHistory[0].mode).toBe("guided");
  expect(state.walkHistory[0].hours).toBeCloseTo(2 / 60, 3);
});

test("a long casual walk asks for the hours, which can earn a reward", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");

  await page.locator(".reward-bar").getByRole("button", { name: /Set a reward|Manage rewards/ }).click();
  await expect(dialog(page).getByRole("heading", { name: "Hour rewards" })).toBeVisible();
  await dialog(page).getByLabel("Reward", { exact: true }).fill("New lens");
  // A quick pick fills the hours; typing still overrides it.
  await dialog(page).getByRole("button", { name: "5 hours" }).click();
  await expect(dialog(page).getByLabel("Target hours")).toHaveValue("5");
  await dialog(page).getByLabel("Target hours").fill("1");
  await dialog(page).getByRole("button", { name: "Set Reward" }).click();
  await expect(toast(page, "Reward set!")).toBeVisible();
  await expect(dialog(page)).toContainText("New lens");
  await expect(dialog(page)).toContainText("1 active");
  await page.keyboard.press("Escape");
  await expect(page.locator(".reward-leg")).toHaveText([/New lens\s*1h of shooting to go/]);
  await expect(page.getByRole("progressbar", { name: "New lens" })).toHaveAttribute("aria-valuenow", "0");

  await page.getByRole("button", { name: /Start Photo Walk/ }).click();
  await page.getByRole("button", { name: "Casual Walk" }).click();
  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(page).toHaveURL(/\/live\/$/);
  await page.clock.fastForward("03:00:00");

  await page.getByRole("link", { name: "Walks", exact: true }).click();
  await page.getByRole("button", { name: "Finish Walk" }).click();
  await dialog(page).getByRole("button", { name: "Finish Walk" }).click();
  await expect(dialog(page).getByRole("heading", { name: "How long were you shooting?" })).toBeVisible();
  await expect(dialog(page).getByLabel("Hours to log")).toHaveValue("3.00");
  await dialog(page).getByLabel("Hours to log").fill("1.5");
  await dialog(page).getByRole("button", { name: "Log it & finish" }).click();

  await expect(dialog(page)).toContainText("+1.5h this walk");
  await expect(dialog(page)).toContainText("Reward earned: New lens");
  await dialog(page).getByRole("button", { name: "Done" }).click();

  await page.locator(".reward-bar").getByRole("button", { name: "Claim" }).click();
  await expect(toast(page, 'You earned "New lens"')).toBeVisible();
  await expect(page.locator(".reward-bar")).toContainText("Every reward is claimed.");
});

test("a custom theme built from the brief is used and kept in My Themes", async ({ page }) => {
  await openBrief(page);
  await dialog(page).getByRole("button", { name: "Change Theme" }).click();
  await expect(dialog(page).getByRole("heading", { name: "All Themes" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Build a Custom Theme" }).click();

  // The builder is a page, not a pop-up.
  await expect(page).toHaveURL(/\/themes\/\?edit=new&from=walk$/);
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Save Theme" }).click();
  await expect(toast(page, "Give your theme a title.")).toBeVisible();

  await page.getByPlaceholder("Title (e.g. Rainy Day Reflections)").fill("Rainy Day Reflections");
  await page.getByPlaceholder("Write a mini-challenge").fill("Find a puddle");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Save Theme" }).click();

  // Straight back to the brief, now on the new theme.
  await expect(dialog(page).getByRole("heading", { name: "Rainy Day Reflections" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Start shooting" }).click();
  await expect(page).toHaveURL(/\/live\/$/);

  await page.getByRole("button", { name: "Profile" }).click();
  await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "My Themes" }).click();
  await expect(page.locator(".log-last")).toHaveText("1 saved");
  await expect(page.locator(".rewards-list")).toContainText("Rainy Day Reflections");

  // The open walk is on this theme, so it can't be removed yet.
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(toast(page, "Finish your current walk before removing its theme.")).toBeVisible();
  await expect(page.locator(".rewards-list")).toContainText("Rainy Day Reflections");
  const state = await saved(page);
  expect(state.customThemes[0].challenges).toEqual(["Find a puddle"]);
  expect(state.activeWalk.themeId).toBe(state.customThemes[0].id);

  // Nor edited, but a new theme can still be built while the walk runs.
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(toast(page, "Finish your current walk before editing a theme.")).toBeVisible();
  await expect(page).toHaveURL(/\/themes\/$/);
  await page.getByRole("button", { name: "Add a theme" }).click();
  await page.getByRole("button", { name: "Build your own" }).click();
  await page.getByPlaceholder("Title (e.g. Rainy Day Reflections)").fill("Night Neon");
  await page.getByRole("button", { name: "Save Theme" }).click();
  await expect(page.locator(".log-last")).toHaveText("2 saved");
  expect((await saved(page)).activeWalk.themeId).toBe(state.customThemes[0].id);
});

test("My Themes builds a new theme and stays put to list it", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/themes/");
  await expect(page.locator(".empty-state-sm")).toHaveText("No custom themes yet.");

  await page.getByRole("button", { name: "Add a theme" }).click();
  await page.getByRole("button", { name: "Build your own" }).click();
  await expect(page).toHaveURL(/\/themes\/\?edit=new$/);
  await page.getByPlaceholder("Title (e.g. Rainy Day Reflections)").fill("Night Neon");
  await page.getByRole("button", { name: "Save Theme" }).click();

  await expect(page).toHaveURL(/\/themes\/$/);
  await expect(page.locator(".log-last")).toHaveText("1 saved");
  await expect(page.locator(".rewards-list")).toContainText("Night Neon");
  expect(errors).toEqual([]);
});

test("the theme builder narrows the challenge list by theme, search and picks", async ({ page }) => {
  await page.goto("/themes/?edit=new");
  const items = page.locator(".challenge-item");

  // Opens on the picked ones, which is nothing yet.
  await expect(page.getByRole("button", { name: "Picked", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".empty-state-sm")).toContainText("Nothing picked yet.");
  await expect(items).toHaveCount(0);

  await page.getByRole("button", { name: "Reflections", exact: true }).click();
  await expect(items).toHaveCount(6);
  await items.first().locator("input").check();
  await expect(page.locator(".log-last")).toHaveText("1 picked");

  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(items.first()).toBeVisible();
  const all = await items.count();
  expect(all).toBeGreaterThan(6);
  await page.getByPlaceholder("Search challenges").fill("puddle");
  await expect(items).not.toHaveCount(all);
  await expect(items.first()).toContainText(/puddle/i);

  await page.getByPlaceholder("Search challenges").fill("");
  await page.getByRole("button", { name: "Picked", exact: true }).click();
  await expect(items).toHaveCount(1);
});

test("the Live tab offers both walk modes and opens the brief for the one picked", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Live Walk", exact: true }).click();
  await expect(page).toHaveURL(/\/live\/$/);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Casual Walk" })).toBeVisible();

  await page.getByRole("button", { name: "Challenge Walk" }).click();
  await expect(dialog(page).getByRole("button", { name: "Start shooting" })).toBeVisible();
  await expect.poll(async () => (await saved(page)).activeWalk?.mode).toBe("guided");

  // A walk left on its brief comes back on its brief after a reload.
  await page.reload();
  await expect(dialog(page).getByRole("button", { name: "Start shooting" })).toBeVisible();
});

test("closing the brief without starting leaves no walk behind", async ({ page }) => {
  for (const mode of ["Casual Walk", "Challenge Walk"] as const) {
    await openBrief(page, mode);
    // Through Change Theme and back first: moving between the pop-ups keeps the walk.
    await dialog(page).getByRole("button", { name: "Change Theme" }).click();
    await dialog(page).getByRole("button", { name: "Randomize" }).click();
    await expect(dialog(page).getByRole("button", { name: "Start shooting" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);

    await expect(page.getByRole("button", { name: /Start Photo Walk/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Finish Walk" })).toHaveCount(0);
    await expect.poll(async () => (await saved(page)).activeWalk).toBeNull();
    // Live offers the same two modes; backing out of its brief drops the walk the same way.
    await page.getByRole("link", { name: "Live Walk", exact: true }).click();
    await page.getByRole("button", { name: mode }).click();
    await expect(dialog(page).getByRole("button", { name: "Start shooting" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Finish Walk" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Start Photo Walk" })).toBeVisible();
    await expect(page.locator(".nav-live")).toHaveCount(0);
    await expect.poll(async () => (await saved(page)).activeWalk).toBeNull();
  }
});

test("the sunset row asks for a location, then shows the sunset and the golden hour", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 35.6812, longitude: 139.7671 });
  await page.goto("/");
  const badge = page.locator(".cadence-golden");
  await expect(badge).toHaveText("Add location");
  await expect(badge).toHaveAttribute("data-state", "nofix");

  await expect(page.locator(".golden-sub")).toHaveText("Set location to view sunset time");

  await badge.click();
  await expect(badge).toHaveText(/^(\d\d:\d\d|--:--)$/);
  await expect(badge).not.toHaveAttribute("data-state", "nofix");
  await expect(page.locator(".golden-sub")).toHaveText(/Golden \d\d:\d\d|min of golden hour left/);
});

test("the Walks screen reads in Japanese", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("photoeye-lang", "ja"));
  await page.goto("/");
  await page.getByRole("button", { name: "フォトウォークを開始" }).click();
  await expect(page.locator(".walk-fab-menu")).toContainText("カジュアル");
  await expect(page.locator(".activity-lifetime strong")).toHaveCount(2);
  await expect(page.locator(".ds-heat-cell")).toHaveCount(24 * 7);
});
