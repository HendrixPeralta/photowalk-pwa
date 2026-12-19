"use client";

import { t } from "@/lib/i18n/core";
import { groupWalkOpen, type RoomGroupWalk, type RoomSnapshot } from "@/lib/rooms/protocol";
import { useNow } from "@/lib/useNow";
import { useAccount } from "@/state/account";
import { useAppStore } from "@/state/appStore";
import { initialsOf, personName } from "./debrief";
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
  // A section like the others on the redesigned screens: a caps label, then what's in it.
  return (
    <section className="ds-section group-walk">
      <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Group walk")}</h2>
      <GroupWalk room={room} gw={gw} now={now} />
    </section>
  );
}

/**
 * "Group walk" at the end of the summary strip, as the design's small label:
 * starts one, joins the one going (in amber), or goes back to Live Walk
 * when I'm on it.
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
      className={`ds-walk-link t-label-sm${open || inIt ? " live" : ""}`}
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
      <div className="ds-col">
        <span className="group-walk-title t-title-md c-on-surface">{t(gw.title)}</span>
        <span className="group-walk-meta t-body-sm c-variant">
          {gw.starterId === me ? t("Started by you") : t("Started by {name}", { name: starter })} · {status}
        </span>
      </div>
      <ul className="ds-rows ds-list-flat group-walk-list">
        {gw.challenges.map((text, i) => {
          const doneBy = gw.ticks.filter((tk) => tk.done[i]).map((tk) => tk.userId);
          const names = doneBy.map((id) => personName(room, id)).join(", ");
          return (
            <li key={i} className={`ds-row ds-row-sm ds-walk-row${doneBy.length ? " done" : ""}`}>
              <span className="group-walk-challenge t-body-md c-on-surface">{t(text)}</span>
              <span
                className="ds-avatars group-walk-done"
                role="img"
                aria-label={doneBy.length ? t("Done by {names}", { names }) : t("Nobody yet")}
              >
                {doneBy.map((id, n) => (
                  <span key={id} className={`ds-avatar ds-avatar-${Math.min(n, 2)}`}>{initialsOf(personName(room, id))}</span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
