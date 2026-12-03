import { afterEach, describe, expect, it, vi } from "vitest";
import { canShareFiles, shareOrDownload } from "./share";

const file = () => new File(["x"], "photoeye_20261203_101500.jpg", { type: "image/jpeg" });

function withShareSheet(share: (data: ShareData) => Promise<void>) {
  vi.stubGlobal("navigator", { ...navigator, canShare: () => true, share });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shareOrDownload", () => {
  it("hands the file to the share sheet when the browser has one", async () => {
    const share = vi.fn(async () => {});
    withShareSheet(share);
    const f = file();
    expect(canShareFiles()).toBe(true);
    await expect(shareOrDownload(f)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [f] });
  });

  it("treats closing the sheet without picking an app as cancelled, anything else as failed", async () => {
    withShareSheet(async () => { throw new DOMException("closed", "AbortError"); });
    await expect(shareOrDownload(file())).resolves.toBe("cancelled");
    withShareSheet(async () => { throw new DOMException("denied", "NotAllowedError"); });
    await expect(shareOrDownload(file())).resolves.toBe("failed");
  });

  it("downloads the file under its own name where there's no share sheet", async () => {
    vi.stubGlobal("navigator", { ...navigator, canShare: undefined, share: undefined });
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("photoeye_20261203_101500.jpg");
      expect(this.href).toBe("blob:test");
    });
    expect(canShareFiles()).toBe(false);
    await expect(shareOrDownload(file())).resolves.toBe("downloaded");
    expect(click).toHaveBeenCalledOnce();
  });
});
