// The usage API: the app posts what people did, in batches.
//
//   POST /api/usage/ { events: [{ name, detail?, at }] }  204
//
// A bad event is dropped rather than failing the batch: the app sends what it
// queued and forgets it, so one odd entry must not keep the rest from landing.

import { USAGE_LIMITS, USAGE_NAME } from "@/lib/usageProtocol";
import type { Db } from "../db";
import { usageEvents } from "../db/usage-schema";
import { HttpError, jsonBody } from "../http";
import type { SessionUser } from "../session";

export interface UsageDeps {
  db: Db;
  user: SessionUser;
  now: Date;
}

type Row = typeof usageEvents.$inferInsert;

/** The events worth keeping from a request body, dated by the phone unless its clock is off. */
export function readEvents(body: Record<string, unknown>, userId: string, now: Date): Row[] {
  const list = body.events;
  if (!Array.isArray(list) || list.length > USAGE_LIMITS.batch) throw new HttpError(400, "invalid");
  const rows: Row[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { name, detail, at } = item as Record<string, unknown>;
    if (typeof name !== "string" || !USAGE_NAME.test(name)) continue;
    if (typeof at !== "number" || !Number.isFinite(at)) continue;
    if (at < now.getTime() - USAGE_LIMITS.maxAgeMs) continue;
    const when = at > now.getTime() + USAGE_LIMITS.maxSkewMs ? now : new Date(at);
    const text = typeof detail === "string" && detail.trim() ? detail.trim().slice(0, USAGE_LIMITS.detail) : null;
    rows.push({ userId, name, detail: text, at: when });
  }
  return rows;
}

export async function handleUsageRequest(req: Request, deps: () => Promise<UsageDeps>): Promise<Response> {
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  if (req.method !== "POST" || path !== "/api/usage") throw new HttpError(404, "not_found");
  if (req.headers.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "forbidden");
  const body = await jsonBody(req);
  const { db, user, now } = await deps();
  const rows = readEvents(body, user.id, now);
  if (rows.length) await db.insert(usageEvents).values(rows);
  return new Response(null, { status: 204 });
}
