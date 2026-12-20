// Walk Partners rooms: what people do in them. Rooms live on the server
// (src/server/rooms); this device keeps the code of the room it is in and a
// cached copy of it (roomStore). Each action asks the server, takes the
// fresh room it answers with, and says what went wrong when something did.

import { getImage } from "@/lib/db";
import { readExif, type Exif } from "@/lib/exif";
import { t } from "@/lib/i18n/core";
import { canvasToBlob, drawToCanvas, loadImage, readFileAsDataUrl } from "@/lib/image";
import { LIMITS, normalizeRoomCode, ROOM_MAX_DIM, type CritiqueTag, type PhotoMeta } from "@/lib/rooms/protocol";
import { roomsApi } from "@/lib/roomsApi";
import { useAccount } from "@/state/account";
import { getData } from "@/state/appStore";
import type { Frame } from "@/state/types";
import { showToast } from "@/state/ui";
import { useShareInbox } from "./inbox";
import { roomErrorMessage } from "./roomErrors";
import { keepPostedImage, keepPostedMarkup } from "./roomImages";
import { applySnapshot, forgetRoom, handleRoomFailure, nudgeRoomSync, useRoom } from "./roomStore";

/** The link a partner opens to land straight in the room. */
export function inviteUrl(code: string, origin = window.location.origin): string {
  return `${origin}/partners/?room=${encodeURIComponent(code)}`;
}

export async function createRoom(): Promise<string | null> {
  const res = await roomsApi.create("");
  if (!res.ok) return roomErrorMessage(res.error);
  applySnapshot(res.data.room);
  showToast(t("Room {code} created. Share the code or QR code with your walk partners.", { code: res.data.room.code }));
  return null;
}

/** Joins with a code, typed any way, or a pasted invite link. Null on success, else what went wrong. */
export async function joinRoom(raw: string): Promise<string | null> {
  if (!raw.trim()) return t("Enter a room code.");
  const code = normalizeRoomCode(raw);
  if (!code) return roomErrorMessage("invalid_code");
  const res = await roomsApi.join(code);
  if (!res.ok) return roomErrorMessage(res.error);
  applySnapshot(res.data.room);
  return null;
}

/** Leaves the room. */
export async function leaveRoom(): Promise<void> {
  const code = getData().currentRoom;
  const me = useAccount.getState().user?.id;
  if (!code || !me) { forgetRoom(); return; }
  const res = await roomsApi.removeMember(code, me);
  // Gone or never in it: either way, not in it now.
  if (res.ok || res.error === "room_not_found" || res.error === "not_member" || res.error === "removed") {
    forgetRoom();
    return;
  }
  showToast(roomErrorMessage(res.error));
}

/** The host takes someone out of the room. They can't come back. */
export async function removeMember(userId: string): Promise<void> {
  const code = getData().currentRoom;
  if (!code) return;
  const res = await roomsApi.removeMember(code, userId);
  if (!res.ok) { handleRoomFailure(res.error); return; }
  if (res.data) applySnapshot(res.data.room);
  nudgeRoomSync();
}

/**
 * A JPEG of a photo, small enough for the server. A JPEG already within room
 * size (a walk photo, stored that way) goes as it is rather than being
 * compressed twice. Null when it isn't an image.
 */
async function roomJpeg(source: Blob): Promise<{ jpeg: Blob; width: number; height: number } | null> {
  let image: HTMLImageElement;
  try {
    image = await loadImage(await readFileAsDataUrl(source));
  } catch {
    return null;
  }
  const { naturalWidth: w, naturalHeight: h } = image;
  if (source.type === "image/jpeg" && w && h && Math.max(w, h) <= ROOM_MAX_DIM && source.size <= LIMITS.photoBytes) {
    return { jpeg: source, width: w, height: h };
  }
  const canvas = drawToCanvas(image, ROOM_MAX_DIM);
  let jpeg = await canvasToBlob(canvas, "image/jpeg", 0.82);
  if (jpeg.size > LIMITS.photoBytes) jpeg = await canvasToBlob(canvas, "image/jpeg", 0.7);
  return { jpeg, width: canvas.width, height: canvas.height };
}

interface Outgoing {
  source: Blob;
  /** Read from the original: resizing strips it. */
  exif: Exif | null;
}

/**
 * Posts photos to the room one at a time, with their camera details and the
 * walk's theme, stopping at the first failure. Returns which ones went (by
 * position), or null when nothing could be tried (no room, nothing picked,
 * offline: each already said so).
 */
async function postToRoom(
  items: readonly Outgoing[], note: string, onProgress?: (done: number, total: number) => void,
  code = getData().currentRoom,
): Promise<{ posted: Set<number>; unreadable: number } | null> {
  if (!code) { showToast(t("Create or join a room first, then upload.")); return null; }
  if (!items.length) { showToast(t("Choose at least one photo to upload first.")); return null; }
  if (!navigator.onLine) { showToast(roomErrorMessage("offline")); return null; }

  const themeId = getData().activeWalk?.themeId ?? null;
  const posted = new Set<number>();
  let unreadable = 0;
  for (const [i, item] of items.entries()) {
    onProgress?.(i, items.length);
    const shrunk = await roomJpeg(item.source);
    if (!shrunk) { unreadable++; continue; }
    const meta: PhotoMeta = { note: note.trim().slice(0, LIMITS.photoNote), width: shrunk.width, height: shrunk.height, exif: item.exif, themeId };
    const res = await roomsApi.uploadPhoto(code, shrunk.jpeg, meta);
    if (!res.ok) {
      handleRoomFailure(res.error);
      break;
    }
    await keepPostedImage(res.data.photo.id, shrunk.jpeg).catch(() => {});
    applySnapshot(res.data.room);
    posted.add(i);
  }
  onProgress?.(items.length, items.length);

  if (posted.size) {
    nudgeRoomSync();
    showToast(posted.size === 1 ? t("Shared with the room.") : t("Shared {n} shots with the room.", { n: posted.size }));
  } else if (unreadable === items.length) {
    showToast(t("None of those files could be read as images."));
  }
  return { posted, unreadable };
}

/**
 * Posts picked files to the room, shrunk to room size. Photos from the share
 * sheet leave the inbox only once they're posted, so a failure can be
 * retried. Returns true when anything was posted.
 */
export async function uploadToRoom(
  files: readonly File[], note: string, onProgress?: (done: number, total: number) => void,
): Promise<boolean> {
  const items = await Promise.all(files.map(async (file) => ({ source: file, exif: await readExif(file) })));
  const result = await postToRoom(items, note, onProgress);
  if (!result) return false;
  const posted = new Set(files.filter((_, i) => result.posted.has(i)));
  useShareInbox.setState((s) => ({ files: s.files.filter((f) => !posted.has(f)) }));
  return posted.size > 0;
}

/**
 * Posts photos logged on a walk to the room `code`, from where the walk stored
 * them, with the camera details read when they were logged. Returns the ids
 * of the frames that went.
 */
export async function shareFramesToRoom(
  frames: readonly Frame[], code: string, onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const found: { frame: Frame; source: Blob }[] = [];
  for (const frame of frames) {
    const source = await getImage(frame.imageId).catch(() => undefined);
    if (source) found.push({ frame, source });
  }
  if (frames.length && !found.length) {
    showToast(t("None of those files could be read as images."));
    return [];
  }
  const result = await postToRoom(found.map(({ frame, source }) => ({ source, exif: frame.exif })), "", onProgress, code);
  return result ? found.filter((_, i) => result.posted.has(i)).map(({ frame }) => frame.id) : [];
}

export async function addComment(photoId: string, text: string): Promise<boolean> {
  const body = text.trim();
  if (!body) return false;
  const res = await roomsApi.comment(photoId, body.slice(0, LIMITS.commentText));
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

/**
 * Posts a marked-up copy of a photo (a JPEG made in the markup editor) as a
 * comment on it, with optional words. True when it went.
 */
export async function postMarkup(photoId: string, jpeg: Blob, width: number, height: number, note: string): Promise<boolean> {
  if (!navigator.onLine) { showToast(roomErrorMessage("offline")); return false; }
  const before = new Set(currentComments(photoId));
  const res = await roomsApi.markup(photoId, jpeg, { note: note.trim().slice(0, LIMITS.commentText), width, height });
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  // Kept under the comment it became, so this device never downloads it back.
  const posted = res.data.room.photos.find((p) => p.id === photoId)?.comments
    .find((c) => c.image && !before.has(c.id) && c.userId === useAccount.getState().user?.id);
  if (posted) await keepPostedMarkup(posted.id, jpeg).catch(() => {});
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

function currentComments(photoId: string): string[] {
  return useRoom.getState().room?.photos.find((p) => p.id === photoId)?.comments.map((c) => c.id) ?? [];
}

/** Rates a photo 1 to 5 stars, or takes the rating back with null. */
export async function ratePhoto(photoId: string, stars: number | null): Promise<boolean> {
  const res = await roomsApi.rate(photoId, stars);
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

/** Likes or unlikes someone else's photo. */
export async function likePhoto(photoId: string, liked: boolean): Promise<boolean> {
  const res = await roomsApi.like(photoId, liked);
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

/** Hearts a comment, or takes the heart back. */
export async function likeComment(commentId: string, liked: boolean): Promise<boolean> {
  const res = await roomsApi.likeComment(commentId, liked);
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

/** A feedback note on the room, filed under the critique tags picked for it. */
export async function postNote(text: string, tags: readonly CritiqueTag[]): Promise<boolean> {
  const code = getData().currentRoom;
  const body = text.trim();
  if (!code || !body) return false;
  const res = await roomsApi.note(code, body.slice(0, LIMITS.noteText), tags);
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

/** Deletes one of my own comments (and its marked-up copy, if it has one). */
export async function deleteComment(commentId: string): Promise<boolean> {
  const res = await roomsApi.deleteComment(commentId);
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}

/** The poster or the host takes a photo down. */
export async function deletePhoto(photoId: string): Promise<boolean> {
  const res = await roomsApi.deletePhoto(photoId);
  if (!res.ok) { handleRoomFailure(res.error); return false; }
  applySnapshot(res.data.room);
  nudgeRoomSync();
  return true;
}
