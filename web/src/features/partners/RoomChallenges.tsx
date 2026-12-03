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
 * The room's group walk: start one, join the one going, and see who has done
 * which mini-challenge. Built-in challenges arrive in English, so each is
 * shown translated.
 */
export function RoomChallenges({ room }: { room: RoomSnapshot }) {
  const gw = room.groupWalk ?? null;
  const now = useNow(15_000);
  const open = gw ? groupWalkOpen(gw, now) : false;

  // A card like the ones on the Walks screen: a caps label, then what's in it.
  return (
    <div className="theme-card group-walk">
      <div className="your-rooms-head">
        <span className="label-caps">{t("Group walk")}</span>
      </div>
      {gw ? <GroupWalk room={room} gw={gw} now={now} /> : (
        <p className="muted card-text group-walk-intro">
          {t("Walk together: everyone who joins gets the same theme, mini-challenges and clock.")}
        </p>
      )}
      {/* Shown during a walk too: tapping it then says to finish that walk first. */}
      {!open && (
        <button type="button" className="btn btn-ghost btn-sm group-walk-start" onClick={() => startGroupWalk(room.code)}>
          {t("Start a group walk")}
        </button>
      )}
    </div>
  );
}

function GroupWalk({ room, gw, now }: { room: RoomSnapshot; gw: RoomGroupWalk; now: number }) {
  const me = useAccount((s) => s.user?.id);
  const myWalkId = useAppStore((s) => s.activeWalk?.group?.walkId ?? null);
  const open = groupWalkOpen(gw, now);
  const timeLeft = gw.endsAt > now;
  const inIt = myWalkId === gw.id;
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
        {inIt && timeLeft ? (
          <button type="button" className="room-enter" onClick={() => void joinGroupWalk(gw, room.code)}>
            {t("Go to Live Walk")}
          </button>
        ) : open ? (
          <button type="button" className="room-enter" onClick={() => void joinGroupWalk(gw, room.code)}>
            {t("Join")}
          </button>
        ) : null}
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
