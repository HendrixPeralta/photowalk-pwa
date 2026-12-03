"use client";

import { Avatar } from "@/components/Avatar";
import { t } from "@/lib/i18n/core";
import { groupWalkOpen, type RoomGroupWalk, type RoomSnapshot } from "@/lib/rooms/protocol";
import { useNow } from "@/lib/useNow";
import { useAccount } from "@/state/account";
import { useAppStore } from "@/state/appStore";
import { personName } from "./debrief";
import { joinGroupWalk, startGroupWalk } from "./groupWalk";

/**
 * The room's group walk, while there is one to show: who started it, the
 * time left, and each mini-challenge with the faces of who has done it.
 * Built-in challenges arrive in English, so each is shown translated.
 * Starting and joining are on the room's title row (GroupWalkButton).
 */
export function RoomChallenges({ room }: { room: RoomSnapshot }) {
  const gw = room.groupWalk ?? null;
  const now = useNow(15_000);
  if (!gw) return null;
  // A card like the ones on the Walks screen: a caps label, then what's in it.
  return (
    <div className="theme-card group-walk">
      <div className="your-rooms-head">
        <span className="label-caps">{t("Group walk")}</span>
      </div>
      <GroupWalk room={room} gw={gw} now={now} />
    </div>
  );
}

/**
 * The group walk button on the room's title row: starts one, joins the one
 * going (marked with a dot), or goes back to Live Walk when I'm on it.
 */
export function GroupWalkButton({ room }: { room: RoomSnapshot }) {
  const gw = room.groupWalk ?? null;
  const now = useNow(15_000);
  const myWalkId = useAppStore((s) => s.activeWalk?.group?.walkId ?? null);
  const open = gw ? groupWalkOpen(gw, now) : false;
  const inIt = Boolean(gw && myWalkId === gw.id && gw.endsAt > now);
  // Each label says "group walk", the words on the button.
  const label = inIt ? t("Back to the group walk") : open ? t("Join the group walk") : t("Start a group walk");
  return (
    <button
      type="button"
      className={`room-walk-btn${open && !inIt ? " live" : ""}`}
      aria-label={label}
      title={label}
      onClick={() => (gw && (inIt || open) ? void joinGroupWalk(gw, room.code) : startGroupWalk(room.code))}
    >
      {t("Group walk")}
    </button>
  );
}

function GroupWalk({ room, gw, now }: { room: RoomSnapshot; gw: RoomGroupWalk; now: number }) {
  const me = useAccount((s) => s.user?.id);
  const open = groupWalkOpen(gw, now);
  const timeLeft = gw.endsAt > now;
  const starter = personName(room, gw.starterId);
  const minutes = Math.max(1, Math.ceil((gw.endsAt - now) / 60_000));

  const status = !timeLeft
    ? t("Ended")
    : open
      ? (minutes === 1 ? t("1 min left") : t("{n} min left", { n: minutes }))
      : t("{name} finished. Others can keep going until time is up.", { name: starter });

  return (
    <>
      <div className="group-walk-head">
        <div className="group-walk-who">
          <h3 className="group-walk-title">{t(gw.title)}</h3>
          <span className="muted group-walk-meta">
            {gw.starterId === me ? t("Started by you") : t("Started by {name}", { name: starter })} · {status}
          </span>
        </div>
      </div>
      <ul className="group-walk-list">
        {gw.challenges.map((text, i) => {
          const doneBy = gw.ticks.filter((tk) => tk.done[i]).map((tk) => tk.userId);
          const names = doneBy.map((id) => personName(room, id)).join(", ");
          return (
            <li key={i} className={doneBy.length ? "done" : undefined}>
              <span className="group-walk-challenge">{t(text)}</span>
              <span
                className="group-walk-done"
                role="img"
                aria-label={doneBy.length ? t("Done by {names}", { names }) : t("Nobody yet")}
              >
                {doneBy.map((id) => <Avatar key={id} user={room.people[id]} />)}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
