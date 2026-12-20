import { expect, test, type Page } from "./fixtures";
import { sharedSoFar, stubShareSheet } from "./shareSheet";

const dialog = (page: Page) => page.getByRole("dialog");
const thumbs = (page: Page) => page.locator(".view .album-grid .album-thumb");
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("photoeye:state")!).state);

/** The Album with the six sample photos in it (?photos=seed, as the Settings button does). */
async function openAlbum(page: Page) {
  await page.goto("/album/?photos=seed");
  await expect(thumbs(page)).toHaveCount(6);
}

test("a new account starts with an empty Album, and Settings adds the sample photos", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/album/");
  await expect(page.getByText("No references yet. Save one from the Analysis tab.")).toBeVisible();
  await expect(thumbs(page)).toHaveCount(0);

  await page.goto("/settings/");
  await page.getByRole("checkbox", { name: "Demo data" }).check({ force: true });
  await page.getByRole("button", { name: "Add sample photos" }).click();
  await expect(page.getByText("6 sample photos in the Album.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add sample photos" })).toBeDisabled();

  await page.getByRole("link", { name: "Album", exact: true }).click();
  await expect(thumbs(page)).toHaveCount(6);
  await expect(thumbs(page).first()).toHaveAttribute("style", /background-image: url\("blob:/);
  await page.reload();
  await expect(thumbs(page)).toHaveCount(6);

  await page.goto("/settings/");
  await page.getByRole("button", { name: "Remove sample photos" }).click();
  await expect(page.getByText("No sample photos in the Album.")).toBeVisible();
  expect((await saved(page)).album).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("album tiles show small thumbnails, and the detail view the full photo", async ({ page }) => {
  await openAlbum(page);
  // Every saved photo gets a thumbnail of at most 400 px, smaller than the photo itself.
  await expect.poll(() => page.evaluate(() => new Promise<number>((resolve) => {
    const req = indexedDB.open("photoeye");
    req.onsuccess = () => {
      const keys = req.result.transaction("thumbs").objectStore("thumbs").getAllKeys();
      keys.onsuccess = () => resolve(keys.result.length);
    };
  }))).toBe(6);
  const sizes = await page.evaluate(async () => {
    const tile = document.querySelector<HTMLElement>(".view .album-grid .album-thumb")!;
    const url = /url\("(.+)"\)/.exec(tile.style.backgroundImage)![1];
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    return { tile: Math.max(bitmap.width, bitmap.height) };
  });
  expect(sizes.tile).toBeLessThanOrEqual(400);

  await thumbs(page).first().click();
  const full = await dialog(page).locator(".detail-image").evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return Math.max(img.naturalWidth, img.naturalHeight);
  });
  expect(full).toBeGreaterThan(sizes.tile);
});

test("filters and search narrow the album", async ({ page }) => {
  await openAlbum(page);
  // Like a Notion database: the filter button lists filters, each one picked
  // becomes its own dropdown under the search box.
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Shape" }).click();
  // A new filter starts on All, so nothing is hidden yet.
  await expect(page.getByRole("menuitemradio", { name: "All" })).toHaveAttribute("aria-checked", "true");
  await expect(thumbs(page)).toHaveCount(6);
  await page.getByRole("menuitemradio", { name: "Portrait" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  const portraits = await thumbs(page).count();
  expect(portraits).toBeGreaterThan(0);
  expect(portraits).toBeLessThan(6);
  await expect(thumbs(page).first()).toHaveAccessibleName("Portrait");

  // Filters survive a trip to another tab.
  await page.getByRole("link", { name: "Walks", exact: true }).click();
  await page.getByRole("link", { name: "Album", exact: true }).click();
  await expect(page.getByRole("button", { name: "Shape: Portrait" })).toBeVisible();
  await expect(thumbs(page)).toHaveCount(portraits);

  // "All" switches the filter off but keeps it in the bar.
  await page.getByRole("button", { name: "Shape: Portrait" }).click();
  await page.getByRole("menuitemradio", { name: "All" }).click();
  await expect(thumbs(page)).toHaveCount(6);
  await page.getByRole("button", { name: "Shape", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "All" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "Portrait" }).click();
  await expect(thumbs(page)).toHaveCount(portraits);

  // Removing the filter shows everything again.
  await page.getByRole("button", { name: "Shape: Portrait" }).click();
  await page.getByRole("menuitem", { name: "Remove filter" }).click();
  await expect(page.getByRole("button", { name: /^Shape/ })).toHaveCount(0);
  await expect(thumbs(page)).toHaveCount(6);

  await page.getByLabel("Search tags, camera, or settings").fill("no such thing");
  await expect(thumbs(page)).toHaveCount(0);
  await expect(page.getByText("No references match these filters.")).toBeVisible();
});

test("a reference opens, goes to Analysis, and can be deleted", async ({ page }) => {
  await openAlbum(page);
  await thumbs(page).first().click();
  await expect(dialog(page).locator(".detail-image")).toHaveAttribute("src", /^blob:/);
  await expect(dialog(page).getByRole("heading", { name: /^Saved / })).toBeVisible();
  await expect(dialog(page).locator(".ref-chip").first()).toBeVisible();
  await expect(dialog(page).getByRole("img", { name: "Color palette" })).toBeVisible();

  await dialog(page).getByRole("button", { name: "Analyze this shot" }).click();
  await expect(page).toHaveURL(/\/analysis\/$/);
  await expect(page.getByRole("button", { name: "Update Reference" })).toBeVisible();
  await page.getByRole("button", { name: "Update Reference" }).click();
  await dialog(page).getByPlaceholder("Tags, comma separated (e.g. bridge, sunset)").fill("harbor");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Reference updated." })).toBeVisible();

  await page.getByRole("link", { name: "Album", exact: true }).click();
  await page.getByLabel("Search tags, camera, or settings").fill("harbor");
  await expect(thumbs(page)).toHaveCount(1);
  await thumbs(page).first().click();
  await expect(dialog(page).locator(".tag")).toHaveText("harbor");
  await dialog(page).getByRole("button", { name: "Delete from Album" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Removed from Reference Album." })).toBeVisible();
  await expect(thumbs(page)).toHaveCount(0);
  expect((await saved(page)).album).toHaveLength(5);
});

test("a reference goes to other apps from its detail view, and Back returns to it", async ({ page }) => {
  await stubShareSheet(page);
  await openAlbum(page);
  await thumbs(page).first().click();
  await dialog(page).getByRole("button", { name: "Share to apps" }).click();
  await expect(dialog(page).getByRole("heading", { name: "Share to apps" })).toBeVisible();
  await expect(dialog(page).getByRole("img", { name: "What will be shared" })).toBeVisible();

  await dialog(page).getByRole("button", { name: "Back" }).click();
  await expect(dialog(page).getByRole("button", { name: "Analyze this shot" })).toBeVisible();

  await dialog(page).getByRole("button", { name: "Share to apps" }).click();
  await expect(dialog(page).getByRole("img", { name: "What will be shared" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog(page).getByRole("button", { name: "Analyze this shot" })).toBeVisible();
  const shared = await sharedSoFar(page);
  expect(shared).toHaveLength(1);
  expect(shared[0][0]).toMatchObject({ type: "image/jpeg", name: expect.stringMatching(/^photoeye_\d{8}_\d{6}\.jpg$/) });
  expect(shared[0][0].size).toBeGreaterThan(10_000);
});

test("a reference's tags and note can be edited from its detail view", async ({ page }) => {
  await openAlbum(page);
  await thumbs(page).first().click();
  await dialog(page).getByRole("button", { name: "Edit tags and note" }).click();
  await dialog(page).getByLabel("Tags").fill("pier, dusk, pier");
  await dialog(page).getByLabel("Note").fill("Come back when the ferry lights are on.");
  await dialog(page).getByRole("button", { name: "Save" }).click();

  // Back on the detail view, which shows what was saved.
  await expect(dialog(page).getByRole("button", { name: "Analyze this shot" })).toBeVisible();
  await expect(dialog(page).locator(".tag-list .tag")).toHaveText(["pier", "dusk"]);
  await expect(dialog(page).locator(".detail-note")).toHaveText("Come back when the ferry lights are on.");
  expect((await saved(page)).album[0]).toMatchObject({ tags: ["pier", "dusk"], note: "Come back when the ferry lights are on." });

  // Back leaves it as it was, and the edit form starts from what's saved.
  await dialog(page).getByRole("button", { name: "Edit tags and note" }).click();
  await expect(dialog(page).getByLabel("Tags")).toHaveValue("pier, dusk");
  await dialog(page).getByLabel("Note").fill("");
  await dialog(page).getByRole("button", { name: "Back" }).click();
  await expect(dialog(page).locator(".detail-note")).toHaveText("Come back when the ferry lights are on.");

  // It lasts, and the note is searchable.
  await page.reload();
  await page.getByPlaceholder("Search tags, camera, or settings").fill("ferry");
  await expect(thumbs(page)).toHaveCount(1);
  await thumbs(page).first().click();
  await expect(dialog(page).locator(".tag-list .tag")).toHaveText(["pier", "dusk"]);
});

test("tags are added and removed right on a reference's detail view", async ({ page }) => {
  await openAlbum(page);
  await thumbs(page).first().click();
  const tags = dialog(page).locator(".tag-list .tag");

  for (const tag of ["harbor", "dusk, harbor"]) {
    await dialog(page).getByRole("button", { name: "Add tag" }).click();
    await dialog(page).getByRole("textbox", { name: "New tag" }).fill(tag);
    await page.keyboard.press("Enter");
  }
  await expect(tags).toHaveText(["harbor", "dusk"]);

  // Escape drops a half-typed tag and leaves the pop-up open.
  await dialog(page).getByRole("button", { name: "Add tag" }).click();
  await dialog(page).getByRole("textbox", { name: "New tag" }).fill("nope");
  await page.keyboard.press("Escape");
  await expect(dialog(page).getByRole("button", { name: "Analyze this shot" })).toBeVisible();
  await expect(tags).toHaveText(["harbor", "dusk"]);

  await dialog(page).getByRole("button", { name: "Remove tag harbor" }).click();
  await expect(tags).toHaveText(["dusk"]);
  expect((await saved(page)).album[0].tags).toEqual(["dusk"]);

  // Escape with nothing being typed closes the pop-up as before.
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});
