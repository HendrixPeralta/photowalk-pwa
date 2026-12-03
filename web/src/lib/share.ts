// Handing an image to other apps (Instagram, LINE, Messages…) through the
// phone's share sheet, or downloading it where the browser can't share files.
// Browser-only.

/** Whether this browser can hand photos to other apps through its share sheet. */
export function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [new File([""], "photo.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

/** Saves a file through the browser's download, for desktops with no share sheet. */
export function downloadFile(file: Blob, filename: string): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser a moment to start the download before dropping the blob.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export type ShareOutcome = "shared" | "downloaded" | "cancelled" | "failed";

/**
 * Opens the share sheet with `file`, or downloads it where sharing files isn't
 * supported. Call it straight from a tap with the file already built: the
 * share sheet only opens while the tap still counts, so nothing may be awaited first.
 */
export function shareOrDownload(file: File): Promise<ShareOutcome> {
  if (!canShareFiles() || !navigator.canShare({ files: [file] })) {
    downloadFile(file, file.name);
    return Promise.resolve("downloaded");
  }
  return navigator.share({ files: [file] }).then(
    () => "shared" as const,
    // Closing the share sheet without picking an app isn't a problem.
    (err: unknown) => (err instanceof DOMException && err.name === "AbortError" ? "cancelled" : "failed"),
  );
}
