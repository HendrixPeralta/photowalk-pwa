// @vitest-environment node

import type { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db";
import { user } from "../db/auth-schema";
import { usageEvents } from "../db/usage-schema";
import { createTestDb } from "../db/testDb";
import { withServer } from "../http";
import { handleUsageRequest } from "./handlers";

const BASE = "http://localhost:3000";
const NOW = new Date("2026-12-17T03:00:00Z");
let db: Db;
let client: PGlite;

function post(body: unknown, headers: Record<string, string> = {}) {
  const init = { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) };
  return withServer(() => handleUsageRequest(new Request(BASE + "/api/usage/", init), async () => ({
    db, user: { id: "ana", name: "Ana", image: null }, now: NOW,
  })));
}
const rows = () => db.select().from(usageEvents).where(eq(usageEvents.userId, "ana")).orderBy(asc(usageEvents.id));

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  await db.insert(user).values({ id: "ana", name: "Ana", email: "ana@example.com" });
});
afterAll(() => client.close());

describe("usage API", () => {
  it("keeps good events and drops bad ones without failing the batch", async () => {
    const hourAgo = NOW.getTime() - 3_600_000;
    const res = await post({ events: [
      { name: "view", detail: "analyze", at: hourAgo },
      { name: "walk.start", at: hourAgo + 1000 },
      { name: "Bad Name", at: hourAgo },
      { name: "view", at: "yesterday" },
      { name: "view", at: NOW.getTime() - 40 * 86_400_000 },
      { name: "clock.ahead", at: NOW.getTime() + 86_400_000 },
      null,
    ] });
    expect(res.status).toBe(204);
    const saved = await rows();
    expect(saved.map((r) => [r.name, r.detail, r.at.getTime()])).toEqual([
      ["view", "analyze", hourAgo],
      ["walk.start", null, hourAgo + 1000],
      ["clock.ahead", null, NOW.getTime()],
    ]);
  });

  it("refuses a body that isn't a list of events, a batch that's too big, and other sites", async () => {
    expect((await post({ events: "view" })).status).toBe(400);
    expect((await post({ events: Array.from({ length: 101 }, () => ({ name: "view", at: NOW.getTime() })) })).status).toBe(400);
    expect((await post({ events: [] }, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("goes with the person's account", async () => {
    await db.delete(user).where(eq(user.id, "ana"));
    expect(await rows()).toEqual([]);
  });
});
