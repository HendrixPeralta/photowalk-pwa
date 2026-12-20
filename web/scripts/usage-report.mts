// Who uses PhotoEYE and which parts, from the usage events the app sends
// (src/lib/usage.ts). Read-only. Reads DATABASE_URL from .env.local, the same
// way drizzle-kit does.
//
//   npm run usage              the last 30 days
//   npm run usage -- 90        the last 90 days
//   npm run usage -- 30 --me   include your own account (left out by default)

import { loadEnvConfig } from "@next/env";
import pg from "pg";

loadEnvConfig(process.cwd());
const args = process.argv.slice(2);
const days = Number(args.find((a) => /^\d+$/.test(a)) ?? 30);
const withMe = args.includes("--me");
// The developer's own account, so testing doesn't count as use.
const ME = process.env.USAGE_OWNER_EMAIL ?? "";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (run `vercel env pull .env.local`).");
const client = new pg.Client({ connectionString: url });
await client.connect();
await client.query("set default_transaction_read_only = on");

const scope = `
  e.at > now() - make_interval(days => $1)
  and ($2 or u.email <> $3)`;
const params = [days, withMe, ME];
const rows = async (sql: string) => (await client.query(sql, params)).rows;

console.log(`\nPhotoEYE usage, last ${days} days${withMe || !ME ? "" : " (without your own account)"}\n`);

console.log("People");
console.table(await rows(`
  select u.name,
    to_char(min(e.at) at time zone 'Asia/Tokyo', 'YYYY-MM-DD') first_seen,
    to_char(max(e.at) at time zone 'Asia/Tokyo', 'YYYY-MM-DD') last_seen,
    count(distinct (e.at at time zone 'Asia/Tokyo')::date)::int active_days,
    count(*) filter (where e.name = 'app.open')::int opens,
    count(*) filter (where e.name = 'walk.finish')::int walks,
    count(*) filter (where e.name = 'analysis.photo')::int analyzed,
    count(*) filter (where e.name like 'album.%')::int album,
    count(*) filter (where e.name like 'reward.%')::int rewards
  from usage_events e join "user" u on u.id = e.user_id
  where ${scope}
  group by u.id, u.name
  order by active_days desc, last_seen desc`));

console.log("Screens (how many people opened each, and how often)");
console.table(await rows(`
  select e.detail screen, count(distinct e.user_id)::int people, count(*)::int times
  from usage_events e join "user" u on u.id = e.user_id
  where e.name = 'view' and ${scope}
  group by 1 order by people desc, times desc`));

console.log("Features and buttons, most people first");
console.table(await rows(`
  select split_part(e.name, '.', 1) area, e.name, coalesce(e.detail, '') detail,
    count(distinct e.user_id)::int people, count(*)::int times
  from usage_events e join "user" u on u.id = e.user_id
  where e.name not in ('view', 'app.open') and ${scope}
    -- Counts and minutes vary per event, so group those by name only.
    and e.name not in ('walk.photos', 'walk.challenges', 'live.log-photos', 'live.send-photos', 'album.add-photos', 'reward.add', 'reward.unlocked')
  group by 1, 2, 3
  union all
  select split_part(e.name, '.', 1), e.name, '', count(distinct e.user_id)::int, count(*)::int
  from usage_events e join "user" u on u.id = e.user_id
  where e.name in ('walk.photos', 'walk.challenges', 'live.log-photos', 'live.send-photos', 'album.add-photos', 'reward.add', 'reward.unlocked') and ${scope}
  group by 1, 2
  order by area, people desc, times desc`));

console.log("Active people per week");
console.table(await rows(`
  select to_char(date_trunc('week', e.at at time zone 'Asia/Tokyo'), 'YYYY-MM-DD') week,
    count(distinct e.user_id)::int people
  from usage_events e join "user" u on u.id = e.user_id
  where ${scope}
  group by 1 order by 1`));

await client.end();
