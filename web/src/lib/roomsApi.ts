// The app's side of the rooms API (src/server/rooms/handlers.ts lists the
// endpoints). Plain fetches on the app's slashed URLs, through apiCall, so
// every call settles to data or an error code, never a throw.

import { apiCall, postJson } from "./apiCall";
import { accountsEnabled } from "./authApi";
import {
  isRoomError, type CritiqueTag, type MarkupMeta, type PhotoMeta, type PhotoQuota, type RoomError, type RoomPhoto, type RoomSnapshot, type RoomSummary,
  type GroupWalkPlan,
} from "./rooms/protocol";

export type RoomsFailure = RoomError | "offline" | "server";
export type RoomsResult<T> = { ok: true; data: T } | { ok: false; error: RoomsFailure };

/** Rooms live on the server, so they need the same build that has accounts. */
export const roomsEnabled = accountsEnabled;

const call = <T>(path: string, init: RequestInit = {}, timeoutMs = 10_000): Promise<RoomsResult<T>> =>
  apiCall<T, RoomError>(path, isRoomError, init, timeoutMs);
const post = postJson;
const q = encodeURIComponent;

/** A JPEG and its details, as the multipart form the upload routes read. */
function jpegForm(jpeg: Blob, meta: object): RequestInit {
  const form = new FormData();
  form.append("photo", jpeg, "photo.jpg");
  form.append("meta", JSON.stringify(meta));
  return { method: "POST", body: form };
}

/** A stored picture, as a Blob. */
async function picture(path: string): Promise<RoomsResult<Blob>> {
  try {
    const res = await fetch(path, { credentials: "same-origin", signal: AbortSignal.timeout(30_000) });
    if (res.ok) return { ok: true, data: await res.blob() };
    const code = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    return { ok: false, error: isRoomError(code) ? code : "server" };
  } catch {
    return { ok: false, error: "offline" };
  }
}

export const roomsApi = {
  list: () => call<{ rooms: RoomSummary[] }>("/api/rooms/"),
  create: (theme: string) => call<{ room: RoomSnapshot }>("/api/rooms/", post({ theme })),
  join: (code: string) => call<{ room: RoomSnapshot }>("/api/rooms/join/", post({ code })),
  state: (code: string, since: number | null) =>
    call<{ changed: false; version: number } | { changed: true; room: RoomSnapshot }>(
      `/api/rooms/state/?code=${q(code)}${since === null ? "" : `&since=${since}`}`,
    ),
  /** Yourself: leave (204). Someone else, as host: remove them. */
  removeMember: (code: string, userId: string) =>
    call<{ room: RoomSnapshot } | undefined>(`/api/rooms/members/?code=${q(code)}&user=${q(userId)}`, { method: "DELETE" }),
  quota: (code: string) => call<PhotoQuota>(`/api/rooms/quota/?code=${q(code)}`),
  uploadPhoto: (code: string, jpeg: Blob, meta: PhotoMeta) =>
    call<{ photo: RoomPhoto; room: RoomSnapshot }>(`/api/rooms/photos/?code=${q(code)}`, jpegForm(jpeg, meta), 30_000),
  deletePhoto: (photoId: string) => call<{ room: RoomSnapshot }>(`/api/rooms/photos/?id=${q(photoId)}`, { method: "DELETE" }),
  deleteComment: (commentId: string) => call<{ room: RoomSnapshot }>(`/api/rooms/comments/?id=${q(commentId)}`, { method: "DELETE" }),
  comment: (photoId: string, text: string) => call<{ room: RoomSnapshot }>("/api/rooms/comments/", post({ photoId, text })),
  /** A marked-up copy of the photo, posted as a comment on it. */
  markup: (photoId: string, jpeg: Blob, meta: MarkupMeta) =>
    call<{ room: RoomSnapshot }>(`/api/rooms/markups/?photoId=${q(photoId)}`, jpegForm(jpeg, meta), 30_000),
  /** 1 to 5 stars on someone else's photo; null takes your rating back. */
  rate: (photoId: string, stars: number | null) => call<{ room: RoomSnapshot }>("/api/rooms/ratings/", post({ photoId, stars })),
  like: (photoId: string, liked: boolean) => call<{ room: RoomSnapshot }>("/api/rooms/likes/", post({ photoId, liked })),
  likeComment: (commentId: string, liked: boolean) => call<{ room: RoomSnapshot }>("/api/rooms/comments/likes/", post({ commentId, liked })),
  note: (code: string, text: string, tags: readonly CritiqueTag[]) =>
    call<{ room: RoomSnapshot }>("/api/rooms/notes/", post({ code, text, tags })),
  startWalk: (code: string, plan: GroupWalkPlan) => call<{ room: RoomSnapshot }>(`/api/rooms/walks/?code=${q(code)}`, post(plan)),
  joinWalk: (walkId: string) => call<{ room: RoomSnapshot }>("/api/rooms/walks/join/", post({ walkId })),
  tickWalk: (walkId: string, done: readonly boolean[]) => call<{ room: RoomSnapshot }>("/api/rooms/walks/ticks/", post({ walkId, done })),
  closeWalk: (walkId: string) => call<{ room: RoomSnapshot }>("/api/rooms/walks/close/", post({ walkId })),

  /** A room photo's picture. */
  photo: (photoId: string) => picture(`/api/rooms/photos/?id=${q(photoId)}`),
  /** A comment's marked-up picture. */
  markupImage: (commentId: string) => picture(`/api/rooms/markups/?id=${q(commentId)}`),
};
