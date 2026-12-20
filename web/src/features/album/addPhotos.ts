import { albumRecord, measureForAlbum } from "@/lib/analysis/album";
import { ALBUM_MAX_DIM } from "@/lib/analysis/constants";
import { getImage, putImage } from "@/lib/db";
import { isHeif, readExif, type Exif } from "@/lib/exif";
import { t } from "@/lib/i18n/core";
import { canvasToBlob, drawToCanvas, loadImage, readFileAsDataUrl } from "@/lib/image";
import { track } from "@/lib/usage";
import { uid } from "@/lib/util";
import { update, warnIfStorageTight } from "@/state/appStore";
import type { AlbumItem, Frame, PhotoAuthor } from "@/state/types";
import { showToast } from "@/state/ui";

/**
 * Measures one photo and stores it at album size. Null if it can't be opened.
 * `exif` is for a photo whose camera details were read earlier (a walk photo,
 * stored without them); otherwise they're read from the file.
 */
async function photoRecord(file: Blob, exif?: Exif | null): Promise<AlbumItem | null> {
  const exifPromise = exif !== undefined ? Promise.resolve(exif) : readExif(file);
  let image: HTMLImageElement;
  try {
    image = await loadImage(await readFileAsDataUrl(file));
  } catch {
    return null;
  }
  const full = drawToCanvas(image, ALBUM_MAX_DIM);
  const imageId = uid();
  await putImage(imageId, await canvasToBlob(full, "image/jpeg", 0.85));
  const { avgLum, palette } = measureForAlbum(image);
  return albumRecord({ imageId, width: full.width, height: full.height, avgLum, palette, exif: await exifPromise });
}

/**
 * Saves the picked photos straight into the Reference Album, newest pick
 * first, with no stop in Analysis. One at a time, so a big pick doesn't hold
 * many full-size decodes in memory on a phone. A photo that can't be opened
 * is skipped and the rest still go in.
 */
export async function addPhotosToAlbum(files: File[]): Promise<void> {
  const records: AlbumItem[] = [];
  let heif = false;
  let failed = 0;
  try {
    for (const file of files) {
      const record = await photoRecord(file);
      if (record) records.push(record);
      else {
        failed += 1;
        heif ||= await isHeif(file);
      }
    }
  } catch (err) {
    console.warn("PhotoEYE: could not add photos to the album.", err);
    if (!records.length) {
      showToast(t("Couldn't save this reference. Your device may be out of storage."));
      return;
    }
  }

  if (records.length) {
    update((d) => { d.album.unshift(...records.reverse()); });
    track("album.add-photos", String(records.length));
    showToast(failed
      ? t("Added {n} photos to your Reference Album. {skipped} couldn't be opened.", { n: records.length, skipped: failed })
      : records.length === 1
        ? t("Saved to your Reference Album.")
        : t("Added {n} photos to your Reference Album.", { n: records.length }));
    void warnIfStorageTight();
  } else if (failed) {
    showToast(heif
      ? t("This browser can't open HEIC photos. Save the photo as a JPEG and try again.")
      : t("That file could not be opened as an image."));
  }
}

/**
 * Saves photos logged on a walk into the Reference Album, with the camera
 * details read when they were logged. Returns the ids of the frames saved.
 * They were already counted as photos when logged, so they aren't again.
 */
export async function addFramesToAlbum(frames: readonly Frame[], onProgress?: (done: number, total: number) => void): Promise<string[]> {
  const saved: { id: string; record: AlbumItem }[] = [];
  try {
    for (const [i, frame] of frames.entries()) {
      onProgress?.(i, frames.length);
      const source = await getImage(frame.imageId);
      const record = source ? await photoRecord(source, frame.exif) : null;
      if (record) saved.push({ id: frame.id, record });
    }
  } catch (err) {
    console.warn("PhotoEYE: could not add walk photos to the album.", err);
  }
  onProgress?.(frames.length, frames.length);

  if (!saved.length) {
    showToast(t("Couldn't save this reference. Your device may be out of storage."));
    return [];
  }
  // Newest first, like everything else in the album.
  update((d) => { d.album.unshift(...saved.map((s) => s.record).reverse()); });
  const skipped = frames.length - saved.length;
  showToast(skipped
    ? t("Added {n} photos to your Reference Album. {skipped} couldn't be opened.", { n: saved.length, skipped })
    : saved.length === 1
      ? t("Saved to your Reference Album.")
      : t("Added {n} photos to your Reference Album.", { n: saved.length }));
  void warnIfStorageTight();
  return saved.map((s) => s.id);
}

/**
 * Saves a room photo, already on this device, straight into the Reference
 * Album. Someone else's shot keeps who took it, for the badge on its tile.
 */
export async function addRoomPhotoToAlbum(imageId: string, extra: { exif: Exif | null; themeId: string | null; author: PhotoAuthor | null }): Promise<void> {
  let record: AlbumItem | null = null;
  try {
    const source = await getImage(imageId);
    record = source ? await photoRecord(source, extra.exif) : null;
  } catch (err) {
    console.warn("PhotoEYE: could not save the room photo.", err);
  }
  if (!record) {
    showToast(t("Couldn't save this reference. Your device may be out of storage."));
    return;
  }
  record.themeId = extra.themeId;
  if (extra.author) record.author = { ...extra.author };
  update((d) => { d.album.unshift(record); });
  track("album.add-room-photo", extra.author ? "theirs" : "mine");
  showToast(t("Saved to your Reference Album."));
  void warnIfStorageTight();
}
