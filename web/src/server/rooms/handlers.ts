// The rooms API over HTTP: reads a request, checks its shape, hands it to the
// service, and writes the answer. Nothing here touches the real database,
// Blob or session directly (live.ts supplies those), so the e2e tests can
// answer the app's /api/rooms requests with these same handlers.
//
//   GET    /api/rooms/                     my rooms            { rooms }
//   POST   /api/rooms/        { theme }    create              201 { room }
//   DELETE /api/rooms/?code=               close (host)        204
//   POST   /api/rooms/join/   { code }     join                { room }
//   GET    /api/rooms/state/?code=&since=  poll                { changed, version } | { changed, room }
//   DELETE /api/rooms/members/?code=&user= leave, or remove     { room } | 204
//   GET    /api/rooms/quota/?code=         photos that fit     { roomLeft, todayLeft }
//   POST   /api/rooms/photos/?code=        post (multipart)    201 { photo, room }
//   GET    /api/rooms/photos/?id=          the picture         image/jpeg
//   DELETE /api/rooms/photos/?id=          take down           { room }
//   POST   /api/rooms/comments/ { photoId, text }              { room }
//   POST   /api/rooms/markups/?photoId=   marked-up copy (multipart)  201 { room }
//   GET    /api/rooms/markups/?id=        its picture (by comment id) image/jpeg
//   POST   /api/rooms/ratings/  { photoId, stars }   rate (null: unrate)  { room }
//   POST   /api/rooms/likes/    { photoId, liked }   like or unlike       { room }
//   DELETE /api/rooms/comments/?id=  delete my own comment         { room }
//   POST   /api/rooms/comments/likes/ { commentId, liked } heart a comment { room }
//   POST   /api/rooms/notes/  { code, text, tags }             { room }
//   POST   /api/rooms/walks/?code= GroupWalkPlan  start a group walk  201 { room }
//   POST   /api/rooms/walks/join/  { walkId }       join it              { room }
//   POST   /api/rooms/walks/ticks/ { walkId, done } my ticks            { room }
//   POST   /api/rooms/walks/close/ { walkId }       the starter finished { room }

import type { Exif } from "@/lib/exif";
import { isStars, LIMITS, type MarkupMeta, type PhotoMeta } from "@/lib/rooms/protocol";
import type { StoredBlob } from "../blob";
import { HttpError, jsonBody, stringField } from "../http";
import * as service from "./service";
import type { RoomDeps } from "./service";

/** Room requests by path. Deps are built only once the request is known to be one. */
export async function handleRoomsRequest(req: Request, deps: () => Promise<RoomDeps>): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = req.method;
  // A cookie-carrying request from another site is never the app.
  if (method !== "GET" && req.headers.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "forbidden");
  const q = (name: string) => url.searchParams.get(name) ?? "";

  switch (`${method} ${path}`) {
    case "GET /api/rooms":
      return Response.json({ rooms: await service.listMyRooms(await deps()) });
    case "POST /api/rooms": {
      const body = await jsonBody(req);
      return Response.json({ room: await service.createRoom(await deps(), stringField(body, "theme", "")) }, { status: 201 });
    }
    case "DELETE /api/rooms":
      await service.closeRoom(await deps(), q("code"));
      return new Response(null, { status: 204 });
    case "POST /api/rooms/join": {
      const body = await jsonBody(req);
      return Response.json({ room: await service.joinRoom(await deps(), stringField(body, "code")) });
    }
    case "GET /api/rooms/state": {
      const since = q("since") ? Number(q("since")) : null;
      if (since !== null && !Number.isInteger(since)) throw new HttpError(400, "invalid");
      return Response.json(await service.roomState(await deps(), q("code"), since));
    }
    case "DELETE /api/rooms/members": {
      const room = await service.removeMember(await deps(), q("code"), q("user"));
      return room ? Response.json({ room }) : new Response(null, { status: 204 });
    }
    case "GET /api/rooms/quota":
      return Response.json(await service.photoQuota(await deps(), q("code")));
    case "POST /api/rooms/photos": {
      const { picture, meta } = await photoUpload(req);
      return Response.json(await service.addPhoto(await deps(), q("code"), picture, meta), { status: 201 });
    }
    case "GET /api/rooms/photos":
      return pictureResponse(await service.readPhoto(await deps(), q("id")));
    case "DELETE /api/rooms/photos":
      return Response.json({ room: await service.deletePhoto(await deps(), q("id")) });
    case "POST /api/rooms/comments": {
      const body = await jsonBody(req);
      return Response.json({ room: await service.addComment(await deps(), stringField(body, "photoId"), stringField(body, "text")) });
    }
    case "DELETE /api/rooms/comments":
      return Response.json({ room: await service.deleteComment(await deps(), q("id")) });
    case "POST /api/rooms/markups": {
      const { picture, meta } = await jpegUpload(req);
      return Response.json({ room: await service.addMarkup(await deps(), q("photoId"), picture, markupMeta(meta)) }, { status: 201 });
    }
    case "GET /api/rooms/markups":
      return pictureResponse(await service.readMarkup(await deps(), q("id")));
    case "POST /api/rooms/ratings": {
      const body = await jsonBody(req);
      const stars = body.stars ?? null;
      if (stars !== null && !isStars(stars)) throw new HttpError(400, "invalid");
      return Response.json({ room: await service.ratePhoto(await deps(), stringField(body, "photoId"), stars) });
    }
    case "POST /api/rooms/likes": {
      const body = await jsonBody(req);
      if (typeof body.liked !== "boolean") throw new HttpError(400, "invalid");
      return Response.json({ room: await service.likePhoto(await deps(), stringField(body, "photoId"), body.liked) });
    }
    case "POST /api/rooms/comments/likes": {
      const body = await jsonBody(req);
      if (typeof body.liked !== "boolean") throw new HttpError(400, "invalid");
      return Response.json({ room: await service.likeComment(await deps(), stringField(body, "commentId"), body.liked) });
    }
    case "POST /api/rooms/notes": {
      const body = await jsonBody(req);
      const tags = body.tags ?? [];
      if (!Array.isArray(tags)) throw new HttpError(400, "invalid");
      return Response.json({ room: await service.addNote(await deps(), stringField(body, "code"), stringField(body, "text"), tags) });
    }
    case "POST /api/rooms/walks":
      return Response.json({ room: await service.startGroupWalk(await deps(), q("code"), await jsonBody(req)) }, { status: 201 });
    case "POST /api/rooms/walks/join": {
      const body = await jsonBody(req);
      return Response.json({ room: await service.joinGroupWalk(await deps(), stringField(body, "walkId")) });
    }
    case "POST /api/rooms/walks/ticks": {
      const body = await jsonBody(req);
      return Response.json({ room: await service.tickGroupWalk(await deps(), stringField(body, "walkId"), body.done) });
    }
    case "POST /api/rooms/walks/close": {
      const body = await jsonBody(req);
      return Response.json({ room: await service.closeGroupWalk(await deps(), stringField(body, "walkId")) });
    }
    default:
      throw new HttpError(404, "not_found");
  }
}

/* ---------- Reading requests ---------- */

/** Some headroom over the photo itself for the form's other parts. */
const MAX_UPLOAD_REQUEST = 2_000_000;

/** A stored picture. It never changes under its id; only this person may keep it. */
function pictureResponse(stored: StoredBlob): Response {
  return new Response(stored.stream, {
    headers: {
      "content-type": stored.contentType,
      "content-length": String(stored.size),
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=31536000, immutable",
    },
  });
}

/** A posted photo: a JPEG small enough, and its details. */
export async function photoUpload(req: Request): Promise<{ picture: Blob; meta: PhotoMeta }> {
  const { picture, meta } = await jpegUpload(req);
  return { picture, meta: photoMeta(meta) };
}

/** A multipart upload: a JPEG under the size limit in "photo", and its details as JSON in "meta". */
async function jpegUpload(req: Request): Promise<{ picture: Blob; meta: unknown }> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_REQUEST) throw new HttpError(413, "photo_too_large");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "invalid");
  }
  const picture = form.get("photo");
  const rawMeta = form.get("meta");
  if (!(picture instanceof Blob) || typeof rawMeta !== "string") throw new HttpError(400, "invalid");
  if (picture.size > LIMITS.photoBytes) throw new HttpError(413, "photo_too_large");
  const head = new Uint8Array(await picture.slice(0, 3).arrayBuffer());
  if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) throw new HttpError(400, "invalid");
  let meta: unknown;
  try {
    meta = JSON.parse(rawMeta);
  } catch {
    throw new HttpError(400, "invalid");
  }
  return { picture: new Blob([picture], { type: "image/jpeg" }), meta };
}

const side = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= LIMITS.photoSide;

function photoMeta(raw: unknown): PhotoMeta {
  if (!raw || typeof raw !== "object") throw new HttpError(400, "invalid");
  const m = raw as Record<string, unknown>;
  if (!side(m.width) || !side(m.height)) throw new HttpError(400, "invalid");
  const note = typeof m.note === "string" ? m.note : "";
  const themeId = typeof m.themeId === "string" && m.themeId.length <= LIMITS.themeId ? m.themeId : null;
  return { note, width: m.width as number, height: m.height as number, exif: sanitizeExif(m.exif), themeId };
}

function markupMeta(raw: unknown): MarkupMeta {
  if (!raw || typeof raw !== "object") throw new HttpError(400, "invalid");
  const m = raw as Record<string, unknown>;
  if (!side(m.width) || !side(m.height)) throw new HttpError(400, "invalid");
  return { note: typeof m.note === "string" ? m.note : "", width: m.width as number, height: m.height as number };
}

const EXIF_TEXT = ["make", "model", "aperture", "shutter", "iso", "focalLength", "dateTaken"] as const;
const EXIF_NUMBERS = ["fNumber", "focalMm"] as const;

/**
 * Only the camera details a room shows. Where the photo was taken (lat/lon)
 * is left out: a room is for comparing shots, not for publishing locations.
 */
export function sanitizeExif(raw: unknown): Exif | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const exif: Record<string, string | number> = {};
  for (const key of EXIF_TEXT) {
    const value = source[key];
    if (typeof value === "string" && value.length <= 40) exif[key] = value;
  }
  for (const key of EXIF_NUMBERS) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) exif[key] = value;
  }
  return Object.keys(exif).length ? (exif as Exif) : null;
}
