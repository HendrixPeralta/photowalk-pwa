import { join } from "node:path";
import { expect, test, type Locator, type Page } from "./fixtures";
import { cancelNextShare, sharedSoFar, stubShareSheet } from "./shareSheet";

const PHOTOS = join(process.cwd(), "public/photos");
const dialog = (page: Page) => page.getByRole("dialog");
const toast = (page: Page, text: string | RegExp) => page.getByRole("status").filter({ hasText: text });
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("photoeye:state")!).state);

/** How many pixels of a canvas are drawn on (not transparent). */
const paintedPixels = (canvas: Locator) =>
  canvas.evaluate((el: HTMLCanvasElement) => {
    const data = el.getContext("2d")!.getImageData(0, 0, el.width, el.height).data;
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
    return n;
  });

/** A cheap fingerprint of a canvas's pixels. */
const canvasHash = (canvas: Locator) =>
  canvas.evaluate((el: HTMLCanvasElement) => {
    const data = el.getContext("2d")!.getImageData(0, 0, el.width, el.height).data;
    let h = 0;
    for (let i = 0; i < data.length; i += 97) h = (h * 31 + data[i]) | 0;
    return h;
  });

/** The guide picker: its button opens a menu of every guide. */
async function pickGuide(page: Page, name: string) {
  await page.getByRole("button", { name: /^Composition guide:/ }).click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function openSample(page: Page) {
  await page.goto("/analysis/");
  await expect(page.locator(".canvas-stack")).toBeVisible();
  await expect(page.locator(".shot-exposure")).toContainText("1/250s");
}

test("the sample photo opens with every readout filled in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/");
  // Saved data is written once the app has started.
  await expect(page.locator(".ds-heat-grid")).toBeVisible();
  const before = (await saved(page)).profile.photosAnalyzed;
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  await expect(page.locator(".shot-exposure")).toContainText("1/250s");

  expect(await paintedPixels(page.locator(".canvas-inner canvas").first())).toBeGreaterThan(1000);
  expect(await paintedPixels(page.locator(".histogram-canvas").first())).toBeGreaterThan(1000);
  await expect(page.locator(".gamut-bar-swatch")).toHaveCount(6);
  await expect(page.locator(".ds-harmony")).toContainText("Color Harmony");
  await page.getByRole("tab", { name: "Light" }).click();
  await expect(page.locator(".ds-tonal strong")).toHaveText(/^Tonal key: /);
  // The sample isn't counted as a photo the user analyzed.
  expect((await saved(page)).profile.photosAnalyzed).toBe(before);
  expect(errors).toEqual([]);
});

test("guides change, flip and rotate, and stay put across screens", async ({ page }) => {
  await openSample(page);
  const guides = page.locator(".canvas-inner canvas").nth(1);
  const thirds = await canvasHash(guides);

  await pickGuide(page, "Golden Spiral");
  await expect(page.getByRole("button", { name: "Rotate" })).toBeVisible();
  const spiral = await canvasHash(guides);
  expect(spiral).not.toBe(thirds);
  await page.getByRole("button", { name: "Rotate" }).click();
  expect(await canvasHash(guides)).not.toBe(spiral);

  await pickGuide(page, "Golden Triangles");
  await expect(page.getByRole("button", { name: "Flip" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rotate" })).toHaveCount(0);

  // Leaving the tab and coming back keeps the photo and the guide.
  await page.getByRole("link", { name: "Album", exact: true }).click();
  await page.getByRole("link", { name: "Analysis", exact: true }).click();
  await expect(page.getByRole("button", { name: "Composition guide: Golden Triangles" })).toBeVisible();
  expect(await paintedPixels(guides)).toBeGreaterThan(0);
});

test("Upload Photo opens the picker and analyzes the new photo", async ({ page }) => {
  await openSample(page);
  const before = (await saved(page)).profile.photosAnalyzed;
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload Photo" }).click();
  await (await chooser).setFiles(join(PHOTOS, "a_1.jpg"));
  await expect.poll(async () => (await saved(page)).profile.photosAnalyzed).toBe(before + 1);
  await expect(page.getByRole("button", { name: /Compare/ })).toHaveCount(0);
});

test("a tool's help links to its tutorial by title", async ({ page }) => {
  await openSample(page);
  await page.getByRole("tab", { name: "Light" }).click();
  await page.getByRole("button", { name: "About Brightness Chart" }).click();
  await dialog(page).getByRole("link", { name: "Brightness Chart: Spot Shadows and Highlights That Lost Detail" }).click();
  await expect(page).toHaveURL(/\/learn\/?#histogram$/);
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Brightness Chart: Spot Shadows and Highlights That Lost Detail", level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.locator(".tutorial-card")).toHaveCount(9);
});

test("bending the tone curve previews it on the photo", async ({ page }) => {
  await openSample(page);
  await page.getByRole("tab", { name: "Advanced" }).click();
  await page.getByRole("tab", { name: "Tone", exact: true }).click();
  const curve = page.locator(".curve-canvas");
  const photo = page.locator(".canvas-inner canvas").first();
  await expect(photo).not.toHaveAttribute("style", /filter/);

  await page.getByRole("button", { name: "Adjust", exact: true }).click();
  // page.mouse works in viewport coordinates, so bring the curve on screen.
  await curve.scrollIntoViewIfNeeded();
  const box = (await curve.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.25, { steps: 5 });
  await page.mouse.up();

  await expect(photo).toHaveAttribute("style", /filter: url\("?#toneCurveFilter"?\)/);
  const table = await page.locator("#toneCurveFilter feFuncR").getAttribute("tableValues");
  expect(table!.split(" ")).toHaveLength(33);
  expect(table).not.toBe(Array.from({ length: 33 }, (_, i) => (i / 32).toFixed(4)).join(" "));

  await page.getByRole("button", { name: "Reset curve" }).click();
  await expect(photo).not.toHaveAttribute("style", /filter/);
});

test("a picked photo is analyzed and saved to the album", async ({ page }) => {
  // Six sample photos already in the album.
  await page.goto("/album/?photos=seed");
  await expect(page.locator(".view .album-thumb")).toHaveCount(6);
  await openSample(page);

  const before = (await saved(page)).profile.photosAnalyzed;
  await page.getByRole("main").locator("input[type=file]").setInputFiles(join(PHOTOS, "a_1.jpg"));
  await expect(page.locator(".canvas-stack")).toBeVisible();
  await expect.poll(async () => (await saved(page)).profile.photosAnalyzed).toBe(before + 1);

  await page.getByRole("button", { name: "Save to Reference Album" }).click();
  await dialog(page).getByPlaceholder("Tags, comma separated (e.g. bridge, sunset)").fill("sea, people");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(toast(page, "Saved to your Reference Album.")).toBeVisible();
  const state = await saved(page);
  const item = state.album[0];
  expect(item.tags).toEqual(["sea", "people"]);
  expect(item.overlay).toEqual({ type: "thirds", flip: false, rotation: 0 });

  // The tags stay after saving (#70), and saving again updates this reference.
  await page.getByRole("button", { name: "Update Reference" }).click();
  await expect(dialog(page).getByPlaceholder("Tags, comma separated (e.g. bridge, sunset)")).toHaveValue("sea, people");
});

test("Share to apps can also save the photo, and Share to Room goes to Partners", async ({ page }) => {
  await stubShareSheet(page);
  await openSample(page);
  await page.getByRole("button", { name: "Share to apps" }).click();
  await dialog(page).getByRole("button", { name: "Breakdown", exact: true }).click();
  await expect(dialog(page).getByRole("img", { name: "What will be shared" })).toBeVisible();
  const download = page.waitForEvent("download");
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/^photoeye_breakdown_\d{8}_\d{6}\.jpg$/);
  await expect(dialog(page)).toBeHidden();
  expect(await sharedSoFar(page)).toEqual([]);

  await page.getByRole("button", { name: "Share to Room" }).click();
  await expect(page).toHaveURL(/\/partners\/$/);
  await expect(toast(page, "Upload this photo to share it with your room.")).toBeVisible();
});

test("the photo goes to other apps as it is, with its guide drawn on, or as the breakdown", async ({ page }) => {
  await stubShareSheet(page);
  await openSample(page);
  const share = dialog(page).getByRole("button", { name: "Share", exact: true });
  const openShare = async (as: string) => {
    await page.getByRole("button", { name: "Share to apps" }).click();
    await dialog(page).getByRole("button", { name: as, exact: true }).click();
    await expect(dialog(page).getByRole("img", { name: "What will be shared" })).toBeVisible();
  };

  // Closing the share sheet without picking an app keeps this open, with no error.
  await openShare("Photo");
  await cancelNextShare(page);
  await share.click();
  await expect(dialog(page).getByRole("heading", { name: "Share to apps" })).toBeVisible();
  await expect(toast(page, "Couldn't")).toHaveCount(0);
  await share.click();
  await expect(dialog(page)).toBeHidden();

  await openShare("With guide");
  await share.click();
  await expect(dialog(page)).toBeHidden();
  await openShare("Breakdown");
  await share.click();
  await expect(dialog(page)).toBeHidden();

  const shared = await sharedSoFar(page);
  expect(shared.map((files) => files.map((f) => f.type))).toEqual([["image/jpeg"], ["image/jpeg"], ["image/jpeg"]]);
  expect(shared[0][0].name).toMatch(/^photoeye_\d{8}_\d{6}\.jpg$/);
  expect(shared[1][0].name).toMatch(/^photoeye_guide_\d{8}_\d{6}\.jpg$/);
  expect(shared[2][0].name).toMatch(/^photoeye_breakdown_\d{8}_\d{6}\.jpg$/);

  // The guide version is the same photo, with the rule-of-thirds line drawn down its first third.
  const compared = await page.evaluate(async () => {
    const [[photo], [guide]] = (window as unknown as { sharedFiles: File[][] }).sharedFiles;
    const pixels = async (file: File) => {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      return { w: bitmap.width, h: bitmap.height, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
    };
    const a = await pixels(photo), b = await pixels(guide);
    const changedDown = (x: number) => {
      let n = 0;
      for (let y = 0; y < a.h; y++) {
        const i = (y * a.w + x) * 4;
        if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 60) n++;
      }
      return n / a.h;
    };
    return { same: a.w === b.w && a.h === b.h, onLine: changedDown(Math.round(a.w / 3)), offLine: changedDown(Math.round(a.w / 6)) };
  });
  expect(compared.same).toBe(true);
  // Most of the column, not all: where the photo is already near white, a white line barely changes it.
  expect(compared.onLine).toBeGreaterThan(0.5);
  expect(compared.offLine).toBeLessThan(0.1);
});

test("with no guide picked there is no guide version, and without a share sheet the photo downloads", async ({ page }) => {
  await openSample(page);
  await pickGuide(page, "No Guide");
  await page.getByRole("button", { name: "Share to apps" }).click();
  await expect(dialog(page).getByRole("button", { name: "Photo", exact: true })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "With guide", exact: true })).toHaveCount(0);
  await expect(dialog(page).getByText("This browser can't share to apps, so the photo is downloaded instead.")).toBeVisible();

  await expect(dialog(page).getByRole("img", { name: "What will be shared" })).toBeVisible();
  const download = page.waitForEvent("download");
  await dialog(page).getByRole("button", { name: "Download", exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/^photoeye_\d{8}_\d{6}\.jpg$/);
  await expect(toast(page, "Saved to your downloads.")).toBeVisible();
  await expect(dialog(page)).toBeHidden();
});

test("the screens and tools used are noted for the usage counts, by name only", async ({ page }) => {
  // What already went out (the open goes at launch) plus what is still queued.
  const sent: { name: string; detail?: string }[] = [];
  await page.route(/\/api\/usage\/?$/, (route) => {
    sent.push(...route.request().postDataJSON().events);
    return route.fulfill({ status: 204 });
  });
  await openSample(page);
  await pickGuide(page, "Golden Spiral");
  await page.getByRole("tab", { name: "Advanced" }).click();
  await page.getByRole("tab", { name: "Tone", exact: true }).click();
  const queued = await page.evaluate(() => JSON.parse(localStorage.getItem("photoeye:usage-queue") || "[]"));
  const names = [...sent, ...queued].map((e: { name: string; detail?: string }) => [e.name, e.detail]);
  expect(names).toContainEqual(["app.open", "browser"]);
  expect(names).toContainEqual(["view", "analyze"]);
  expect(names).toContainEqual(["analysis.guide", "golden-spiral"]);
  expect(names).toContainEqual(["analysis.readout", "advanced"]);
  expect(names).toContainEqual(["analysis.scope", "tonecurve"]);
});
