"use client";

import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/icons/Icon";
import { t } from "@/lib/i18n/core";
import type { RoomProgress, RoomSnapshot } from "@/lib/rooms/protocol";
import { groupChallenges, personName } from "./debrief";

/**
 * Everyone's Challenge Walk: one card per member who shared one, with what
 * they've ticked, and with two or more of them the whole room's tally.
 * Built-in challenges arrive in English, so each is shown translated.
 */
export function RoomChallenges({ room }: { room: RoomSnapshot }) {
  const progress = room.progress ?? [];
  if (!progress.length) return null;
  const group = progress.length > 1 ? groupChallenges(progress) : [];

  return (
    <>
      <h2 className="section-title">{t("Mini-challenges")}</h2>
      <div className="room-challenges">
        {progress.map((p) => <MemberProgress key={p.userId} room={room} progress={p} />)}
        {group.length > 0 && (
          <details className="mission-card room-progress">
            <summary className="mission-summary">
              <span className="room-progress-who">
                <span className="room-progress-name">{t("Whole room")}</span>
                <span className="room-progress-theme muted">
                  {t("{n} people walking", { n: progress.length })}
                </span>
              </span>
              <Chevron />
            </summary>
            <ul className="room-progress-list">
              {group.map((c) => (
                <li key={c.text} className={c.done === c.of ? "done" : undefined}>
                  <span className="room-progress-tally">{c.done}/{c.of}</span>
                  <span>{t(c.text)}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  );
}

function MemberProgress({ room, progress: p }: { room: RoomSnapshot; progress: RoomProgress }) {
  const name = personName(room, p.userId);
  const done = p.done.filter(Boolean).length;
  const total = p.challenges.length;
  const finished = p.finishedAt !== null;
  return (
    <details className="mission-card room-progress">
      <summary className="mission-summary">
        <Avatar user={room.people[p.userId]} />
        <span className="room-progress-who">
          <span className="room-progress-name">{name}</span>
          <span className="room-progress-theme muted">{t(p.title)}</span>
        </span>
        <span
          className="room-progress-count"
          role="img"
          aria-label={t("{name} finished {done} of {total} challenges", { name, done, total })}
        >
          {done}/{total}
        </span>
        <span className={`chip${finished ? " chip-muted" : " room-progress-live"}`}>
          {finished ? t("Finished") : t("Walking")}
        </span>
        <Chevron />
      </summary>
      <ul className="room-progress-list">
        {p.challenges.map((text, i) => (
          <li key={i} className={p.done[i] ? "done" : undefined}>
            <span className="room-progress-mark">{p.done[i] && <Icon name="check" />}</span>
            <span>{t(text)}</span>
            <span className="sr-only">{p.done[i] ? t("Done") : t("Not done yet")}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Chevron() {
  return (
    <svg className="collapse-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
