// Live Walk: logging photos to the open walk, and labelling or removing them.

import { deleteImage, putImage, revokeImageUrl } from "@/lib/db";
import { exposureLine, readExif } from "@/lib/exif";
import { fixIsFresh } from "@/lib/geo";
import { t } from "@/lib/i18n/core";
import { canvasToBlob, drawToCanvas } from "@/lib/image";
import { ROOM_MAX_DIM } from "@/lib/rooms/protocol";
import { addFrame, removeFrameCount } from "@/lib/stats";
import { track } from "@/lib/usage";
import { localDateKey, uid } from "@/lib/util";
import { getData, update } from "@/state/appStore";
import { locate, useFix } from "@/state/geo";
import type { Fix, Frame } from "@/state/types";
import { showToast } from "@/state/ui";

// Walk photos are stored at room size, so they can be shared to a room as
// they are. Still well short of the original, so a long walk doesn't eat the
// storage quota.
const FRAME_MAX_DIM = ROOM_MAX_DIM;

/** Shrinks a photo and stores it. Returns the stored image's id. */
async function storeFramePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = drawToCanvas(bitmap, FRAME_MAX_DIM);
  bitmap.close();
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.8);
  const imageId = uid();
  await putImage(imageId, blob);
  return imageId;
}

/**
 * Logs photos to the open walk, with whatever EXIF each file carried and the
 * last known position. One at a time: each photo's number depends on how
 * many are already logged, so two decodes racing would hand out duplicates.
 */
export async function logFrames(files: readonly File[]): Promise<void> {
  if (!files.length || !getData().activeWalk) return;
  let logged = 0;
  let last: Frame | null = null;

  for (const file of files) {
    try {
      const exif = await readExif(file);
      const imageId = await storeFramePhoto(file);
      const walk = getData().activeWalk;
      if (!walk) {
        // The walk ended while the photo was being stored.
        await deleteImage(imageId);
        break;
      }
      const at = Date.now();
      const fix = useFix.getState().fix;
      const frame: Frame = {
        id: uid(),
        imageId,
        index: (walk.frames?.length ?? 0) + 1,
        at,
        label: "",
        exposure: exposureLine(exif),
        exif,
        fix: fix && fixIsFresh(fix, at) ? fix : null,
      };
      update((d) => {
        (d.activeWalk!.frames ??= []).push(frame);
        addFrame(d, localDateKey(new Date(at)));
      });
      last = frame;
      logged += 1;
    } catch (err) {
      console.warn("PhotoEYE: could not log that photo.", err);
    }
  }

  if (logged) track("live.log-photos", String(logged));
  if (logged && logged === files.length) {
    if (logged > 1) showToast(t("{n} photos logged.", { n: logged }));
    else if (last!.exposure) showToast(t("Photo #{n} logged · {exposure}.", { n: last!.index, exposure: last!.exposure }));
    else showToast(t("Photo #{n} logged.", { n: last!.index }));
  } else if (logged) {
    showToast(t("{n} of {total} photos logged. The rest couldn't be read.", { n: logged, total: files.length }));
  } else if (getData().activeWalk) {
    showToast(t("Couldn't read those photos. Please try again."));
  }
}

export function setFrameLabel(frameId: string, label: string): void {
  update((d) => {
    const frame = d.activeWalk?.frames?.find((f) => f.id === frameId);
    if (frame) frame.label = label.trim();
  });
  if (label.trim()) track("live.label");
}

/**
 * Takes a photo off the walk (and out of storage), renumbering the rest. It
 * no longer counts toward the day's photos either.
 */
export function removeFrame(frameId: string): void {
  const frame = getData().activeWalk?.frames?.find((f) => f.id === frameId);
  if (!frame) return;
  update((d) => {
    const w = d.activeWalk;
    if (!w?.frames) return;
    w.frames = w.frames.filter((f) => f.id !== frameId);
    w.frames.forEach((f, i) => { f.index = i + 1; });
    removeFrameCount(d, localDateKey(new Date(frame.at)));
  });
  revokeImageUrl(frame.imageId);
  void deleteImage(frame.imageId);
  track("live.remove-photo");
}

/** Notes where these photos were sent (a room code, or "album"), so they aren't sent there twice. */
export function markFramesSent(frameIds: readonly string[], dest: string): void {
  const ids = new Set(frameIds);
  update((d) => {
    for (const f of d.activeWalk?.frames ?? []) {
      if (ids.has(f.id) && !f.sentTo?.includes(dest)) (f.sentTo ??= []).push(dest);
    }
  });
  track("live.send-photos", `${dest === "album" ? "album" : "room"}:${frameIds.length}`);
}
