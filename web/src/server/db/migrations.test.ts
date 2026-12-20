// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createTestDb } from "./testDb";

describe("migrations", () => {
  let client: PGlite;

  beforeAll(async () => {
    ({ client } = await createTestDb());
  });
  afterAll(() => client.close());

  it("create every table the schema declares", async () => {
    const { rows } = await client.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      "account", "blob_trash", "blob_usage", "room_comment_likes", "room_comments", "room_likes", "room_members", "room_notes",
      "room_photos", "room_ratings", "room_walk_ticks", "room_walks", "rooms", "session", "shared_themes", "theme_adds", "theme_reports", "usage_events", "user", "verification",
    ]);
  });

  it("removes a person's sessions and linked accounts with them", async () => {
    await client.exec(`
      insert into "user" (id, name, email) values ('u1', 'Aki', 'aki@example.com');
      insert into session (id, expires_at, token, updated_at, user_id) values ('s1', now(), 't1', now(), 'u1');
      insert into account (id, account_id, provider_id, user_id, updated_at) values ('a1', 'g1', 'google', 'u1', now());
      delete from "user" where id = 'u1';
    `);
    const { rows } = await client.query<{ n: number }>(
      "select (select count(*) from session)::int + (select count(*) from account)::int as n",
    );
    expect(rows[0].n).toBe(0);
  });

  it("removes everything in a room with the room", async () => {
    await client.exec(`
      insert into "user" (id, name, email) values ('host', 'Ana', 'ana@example.com'), ('ken', 'Ken', 'ken@example.com');
      insert into rooms (id, code, host_id) values ('r1', 'ABC234', 'host');
      insert into room_members (room_id, user_id) values ('r1', 'host'), ('r1', 'ken');
      insert into room_photos (id, room_id, user_id, blob_pathname, width, height, bytes) values ('p1', 'r1', 'ken', 'rooms/r1/p1.jpg', 900, 600, 1000);
      insert into room_comments (id, photo_id, user_id, text) values ('c1', 'p1', 'host', 'Nice light');
      insert into room_ratings (photo_id, user_id, stars) values ('p1', 'host', 5);
      insert into room_likes (photo_id, user_id) values ('p1', 'host');
      insert into room_notes (id, room_id, user_id, text, tags) values ('n1', 'r1', 'ken', 'Low angle', '{"#LowAngle"}');
      insert into room_walks (id, room_id, starter_id, theme_id, title, challenges, picks, duration_min, started_at, ends_at) values ('w1', 'r1', 'ken', 'reflections', 'Reflections', '{"Find a puddle"}', '{0}', 30, now(), now());
      insert into room_walk_ticks (walk_id, user_id, done) values ('w1', 'ken', '{true}');
      delete from rooms where id = 'r1';
    `);
    const { rows } = await client.query<{ n: number }>(`
      select (select count(*) from room_members)::int + (select count(*) from room_photos)::int
        + (select count(*) from room_comments)::int + (select count(*) from room_notes)::int
        + (select count(*) from room_ratings)::int + (select count(*) from room_likes)::int
        + (select count(*) from room_walks)::int + (select count(*) from room_walk_ticks)::int as n
    `);
    expect(rows[0].n).toBe(0);
  });

  it("keeps ratings between one and five stars", async () => {
    await client.exec(`
      insert into "user" (id, name, email) values ('rater', 'Rin', 'rin@example.com');
      insert into rooms (id, code, host_id) values ('r2', 'DEF567', 'rater');
      insert into room_photos (id, room_id, user_id, blob_pathname, width, height, bytes) values ('p2', 'r2', 'rater', 'rooms/r2/p2.jpg', 900, 600, 1000);
    `);
    await expect(client.exec(`insert into room_ratings (photo_id, user_id, stars) values ('p2', 'rater', 6)`)).rejects.toThrow();
    await client.exec(`delete from rooms where id = 'r2'`);
  });

  it("removes a theme's adds and reports with it, and a person's themes with them", async () => {
    await client.exec(`
      insert into "user" (id, name, email) values ('author', 'Ana', 'author@example.com'), ('fan', 'Ken', 'fan@example.com');
      insert into shared_themes (id, author_id, source_id, title) values ('t1', 'author', 'local1', 'Puddles'), ('t2', 'author', 'local2', 'Neon');
      insert into theme_adds (theme_id, user_id) values ('t1', 'fan'), ('t2', 'fan');
      insert into theme_reports (theme_id, reporter_id) values ('t1', 'fan');
      delete from shared_themes where id = 't1';
    `);
    const left = await client.query<{ n: number }>(
      "select (select count(*) from theme_adds)::int + (select count(*) from theme_reports)::int as n",
    );
    expect(left.rows[0].n).toBe(1);
    await client.exec(`delete from "user" where id = 'author'`);
    const gone = await client.query<{ n: number }>(
      "select (select count(*) from shared_themes)::int + (select count(*) from theme_adds)::int as n",
    );
    expect(gone.rows[0].n).toBe(0);
  });
});
