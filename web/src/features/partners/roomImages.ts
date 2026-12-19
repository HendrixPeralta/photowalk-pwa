// Room photos on this device. Pictures come from the server once and are kept
// in IndexedDB under "room:{photoId}", next to the album's, so a room opens
// offline and Analysis and the study sheet read them like any other photo.
// Marked-up copies posted as comments are kept the same way, under
// "room:markup:{commentId}".

import { useEffect, useState } from "react";
import { allImageIds, deleteImage, getImage, imageUrl, putImage, thumbUrl } from "@/lib/db";
import { roomsApi } from "@/lib/roomsApi";

const PREFIX = "room:";
const MARKUP = "markup:";
export const roomImageId = (photoId: string) => PREFIX + photoId;
const markupImageId = (commentId: string) => PREFIX + MARKUP + commentId;

const pending = new Map<string, Promise<string | null>>();
const queue: (() => void)[] = [];
let running = 0;
const MAX_DOWNLOADS = 4;

/** At most four downloads at a time, so a full room doesn't flood the connection. */
function limited<T>(work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      running++;
      work().then(resolve, reject).finally(() => {
        running--;
        queue.shift()?.();
      });
    };
    if (running < MAX_DOWNLOADS) start();
    else queue.push(start);
  });
}

/** The photo's picture as an object URL, downloading it first if needed. Null when it can't be had. */
export function ensureRoomImage(photoId: string): Promise<string | null> {
  return ensure(roomImageId(photoId), () => roomsApi.photo(photoId));
}

/** A comment's marked-up picture as an object URL, like ensureRoomImage. */
export function ensureMarkupImage(commentId: string): Promise<string | null> {
  return ensure(markupImageId(commentId), () => roomsApi.markupImage(commentId));
}

function ensure(id: string, download: () => ReturnType<typeof roomsApi.photo>): Promise<string | null> {
  let found = pending.get(id);
  if (!found) {
    found = (async () => {
      if (await getImage(id).catch(() => undefined)) return imageUrl(id);
      const res = await limited(download);
      if (!res.ok) return null;
      await putImage(id, res.data);
      return imageUrl(id);
    })().finally(() => pending.delete(id));
    pending.set(id, found);
  }
  return found;
}

/** Keeps the picture this device just posted, so it never downloads its own photo. */
export function keepPostedImage(photoId: string, jpeg: Blob): Promise<unknown> {
  return putImage(roomImageId(photoId), jpeg);
}

/** Keeps the marked-up copy this device just posted, under the comment it became. */
export function keepPostedMarkup(commentId: string, jpeg: Blob): Promise<unknown> {
  return putImage(markupImageId(commentId), jpeg);
}

type Kind = "photo" | "thumb" | "markup";

function useRoomUrl(id: string | undefined, kind: Kind): string | null | undefined {
  const [url, setUrl] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    const found = kind === "markup" ? ensureMarkupImage(id) : ensureRoomImage(id);
    void found
      .then((u) => (u && kind === "thumb" ? thumbUrl(roomImageId(id)) : u))
      .then((u) => { if (live) setUrl({ id, url: u }); });
    return () => { live = false; };
  }, [id, kind]);
  if (!id) return null;
  return url?.id === id ? url.url : undefined;
}

/** Undefined while loading, null when the picture isn't available (e.g. offline and never seen). */
export function useRoomPhotoUrl(photoId: string | undefined): string | null | undefined {
  return useRoomUrl(photoId, "photo");
}

/** Like useRoomPhotoUrl, but a small thumbnail for the room grid. */
export function useRoomThumbUrl(photoId: string | undefined): string | null | undefined {
  return useRoomUrl(photoId, "thumb");
}

/** A comment's marked-up picture, like useRoomPhotoUrl. */
export function useMarkupUrl(commentId: string | undefined): string | null | undefined {
  return useRoomUrl(commentId, "markup");
}

/**
 * Deletes room pictures that aren't in `keep` (photos taken down, rooms left
 * or closed), along with the marked-up copies posted on them.
 */
export async function pruneRoomImages(keep: ReadonlySet<string> = new Set(), keepMarkups: ReadonlySet<string> = new Set()): Promise<void> {
  const ids = await allImageIds().catch(() => [] as string[]);
  const kept = (id: string) => {
    const rest = id.slice(PREFIX.length);
    return rest.startsWith(MARKUP) ? keepMarkups.has(rest.slice(MARKUP.length)) : keep.has(rest);
  };
  await Promise.all(ids.filter((id) => id.startsWith(PREFIX) && !kept(id)).map((id) => deleteImage(id)));
}
