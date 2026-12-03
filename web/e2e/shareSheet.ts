// Headless Chromium has no share sheet. stubShareSheet stands one in that
// records what it was handed, and can be told to act as if the person closed it.

import type { Page } from "@playwright/test";

export interface SharedFile { name: string; type: string; size: number }

interface ShareWindow { shared: SharedFile[][]; sharedFiles: File[][]; cancelNext: boolean }

export async function stubShareSheet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as ShareWindow;
    w.shared = [];
    w.sharedFiles = [];
    w.cancelNext = false;
    navigator.canShare = (data?: ShareData) => Boolean(data?.files?.length);
    navigator.share = async (data?: ShareData) => {
      if (w.cancelNext) {
        w.cancelNext = false;
        throw new DOMException("Share canceled", "AbortError");
      }
      const files = data?.files ?? [];
      w.sharedFiles.push(files);
      w.shared.push(files.map((f) => ({ name: f.name, type: f.type, size: f.size })));
    };
  });
}

/** Everything handed to the share sheet so far, one list of files per share. */
export const sharedSoFar = (page: Page) => page.evaluate(() => (window as unknown as ShareWindow).shared);

/** The next share acts as if the person closed the sheet without picking an app. */
export const cancelNextShare = (page: Page) =>
  page.evaluate(() => { (window as unknown as ShareWindow).cancelNext = true; });
