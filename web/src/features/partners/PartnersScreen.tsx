"use client";

import { useEffect, useState } from "react";
import { create } from "zustand";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/icons/Icon";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { navigate } from "@/lib/nav";
import type { RoomPhoto, RoomSnapshot } from "@/lib/rooms/protocol";
import { formatDate, formatTime } from "@/lib/util";
import { useAccount } from "@/state/account";
import { useAppStore } from "@/state/appStore";
import { closeModal, openModal, showToast } from "@/state/ui";
import { initialsOf, personName, ratingOf, settingsOf, sortPhotos, type PhotoSort } from "./debrief";
import { useShareInbox } from "./inbox";
import { useRoomThumbUrl } from "./roomImages";
import { ratingLabel, RoomPhotoView } from "./RoomPhotoView";
import { GroupWalkButton, RoomChallenges } from "./RoomChallenges";
import { leaveRoom, removeMember } from "./rooms";
import { useRoomUpload } from "./RoomDock";
import { nudgeRoomSync, startRoomSync, useCurrentRoom, useRoom } from "./roomStore";
import { listenForViewerBack, openRoomPhoto, resetRoomViewer, useRoomViewer } from "./viewer";

/**
 * The room you're in, as the design draws it: the summary strip (code,
 * photos, walkers, the group walk), the room's group walk while there is
 * one, then the shared photos in a hairline grid. Invite and Share Photo
 * dock above the tabs (RoomDock).
 */
export function PartnersScreen() {
  const code = useAppStore((s) => s.currentRoom);
  const room = useCurrentRoom();

  const viewing = useRoomViewer((s) => Boolean(s.photoId));

  // Fresh while on screen; nothing is asked while Partners isn't showing.
  useEffect(() => (code ? startRoomSync() : undefined), [code]);
  // A photo open full screen closes on Back, and is forgotten on leaving the room.
  useEffect(() => {
    const stop = listenForViewerBack();
    return () => { stop(); resetRoomViewer(); };
  }, []);

  if (!room) {
    return (
      <section className="view" data-view="share">
        <SharedNotice inRoom={Boolean(code)} />
        {code && <SyncNotice />}
        {code ? (
          <p className="empty-state-sm">{t("Opening room {code}…", { code })}</p>
        ) : (
          <div className="empty-state">
            <p>{t("No active room yet. Create or join one with your walk partners from the Live Walk tab.")}</p>
            <button type="button" className="btn btn-accent" onClick={() => navigate("hud")}>{t("Go to Live Walk")}</button>
          </div>
        )}
      </section>
    );
  }

  if (viewing) {
    return (
      <section className="view ds-main" data-view="share">
        <SyncNotice />
        <RoomPhotoView />
      </section>
    );
  }

  return (
    <section className="view ds-main" data-view="share">
      <SharedNotice inRoom />
      <SyncNotice />
      <RoomSummary room={room} />
      <UploadProgress />
      <RoomChallenges room={room} />
      <PhotoGrid room={room} />
      <RoomFooter room={room} />
    </section>
  );
}

/** Photos from the share sheet, waiting for Share Photo. Shown with or without a room. */
function SharedNotice({ inRoom }: { inRoom: boolean }) {
  const n = useShareInbox((s) => s.files.length);
  if (!n) return null;
  const text = inRoom
    ? (n === 1 ? t("1 photo ready to share. Press Share Photo to post it.") : t("{n} photos ready to share. Press Share Photo to post them.", { n }))
    : (n === 1
      ? t("1 photo ready to share. Create or join a room from the Live Walk tab to post them.")
      : t("{n} photos ready to share. Create or join a room from the Live Walk tab to post them.", { n }));
  return <p className="ds-notice shared-notice t-body-sm">{text}</p>;
}

/** Offline (showing the room as last seen), or updates paused after a quiet spell. */
function SyncNotice() {
  const offline = useRoom((s) => s.offline);
  const paused = useRoom((s) => s.paused);
  const syncedAt = useRoom((s) => s.syncedAt);
  if (offline) {
    return (
      <p className="ds-notice room-sync-notice t-body-sm">
        {syncedAt ? t("Offline. Showing the room as of {time}.", { time: formatTime(syncedAt) }) : t("Offline. Connect to see the room.")}
      </p>
    );
  }
  if (!paused) return null;
  return (
    <p className="ds-notice room-sync-notice t-body-sm">
      {t("Updates paused.")}
      <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={nudgeRoomSync}>{t("Refresh")}</button>
    </p>
  );
}

/** The dock's upload, while it runs. */
function UploadProgress() {
  const progress = useRoomUpload((s) => s.progress);
  if (!progress) return null;
  return (
    <p className="ds-notice room-upload-progress t-body-sm" role="status">
      {progress.total > 1
        ? t("Uploading {done} of {total}…", { done: Math.min(progress.done + 1, progress.total), total: progress.total })
        : t("Uploading…")}
    </p>
  );
}

/**
 * The summary strip: the code with copy; the photo count and the grid
 * toggle; who is in it (tap a face for their name, the host can take them
 * out); and the group walk, to start, join or get back to.
 */
function RoomSummary({ room }: { room: RoomSnapshot }) {
  const me = useAccount((s) => s.user?.id);
  const isHost = room.hostId === me;
  const columns = useRoomGrid((s) => s.columns);
  const [copied, setCopied] = useState(false);
  const walkers = room.members.length;

  const copy = () => {
    const fallback = () => showToast(t("Code: {code}", { code: room.code }));
    if (!navigator.clipboard?.writeText) { fallback(); return; }
    navigator.clipboard.writeText(room.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, fallback);
  };

  return (
    <section className="ds-section ds-section-tight">
      <div className="ds-row ds-row-sm">
        <div className="ds-inline-sm">
          <h2 className="debrief-title ds-heading t-headline-md t-mono c-secondary t-num">{room.code}</h2>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-icon"
            aria-label={t("Copy room code {code}", { code: room.code })}
            title={t("Copy room code {code}", { code: room.code })}
            onClick={copy}
          >
            <MsIcon name={copied ? "check" : "content-copy"} />
          </button>
        </div>
        <div className="ds-inline-sm">
          <span
            className="ds-chip-count room-photo-count t-label-lg t-mono t-num"
            aria-label={room.photos.length === 1 ? t("{n} photo", { n: 1 }) : t("{n} photos", { n: room.photos.length })}
          >
            <span aria-hidden="true">{room.photos.length}</span>
            <MsIcon name="photo-library" className="ds-chip-icon" />
          </span>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-icon"
            aria-label={t("Toggle grid layout")}
            aria-pressed={columns === 1}
            title={t("Toggle grid layout")}
            onClick={() => useRoomGrid.setState({ columns: columns === 2 ? 1 : 2 })}
          >
            <MsIcon name={columns === 2 ? "grid-view" : "view-agenda"} />
          </button>
        </div>
      </div>

      <div className="ds-row ds-row-sm">
        <div className="ds-inline-sm">
          <People room={room} isHost={isHost} />
          <span className="t-body-sm c-variant">
            {walkers === 1 ? t("{n} walker", { n: 1 }) : t("{n} walkers", { n: walkers })}
            {isHost ? ` · ${t("Host")}` : ""}
          </span>
        </div>
        <GroupWalkButton room={room} />
      </div>
    </section>
  );
}

/** One column or two, chosen with the summary strip's toggle. Kept while the app is open. */
const useRoomGrid = create<{ columns: 1 | 2 }>(() => ({ columns: 2 }));

/** Rooms close after 30 quiet days; anyone but the host can leave. */
function RoomFooter({ room }: { room: RoomSnapshot }) {
  const me = useAccount((s) => s.user?.id);
  return (
    <section className="ds-section ds-gap-sm">
      <p className="ds-text room-expiry t-body-sm c-variant">
        {t("Rooms close 30 days after the last activity.")} {t("This one closes on {date} unless someone posts.", { date: formatDate(room.expiresAt) })}
      </p>
      {room.hostId !== me && (
        <div>
          <button type="button" className="ds-btn ds-btn-secondary" onClick={() => void leaveRoom()}>{t("Leave Room")}</button>
        </div>
      )}
    </section>
  );
}

/* ---------- Photos ---------- */

/**
 * Shared Photos: the sort bar (Newest, Top rated), then every shot in a
 * grid split by hairlines, with who took it, its stars and its settings.
 */
function PhotoGrid({ room }: { room: RoomSnapshot }) {
  const [sort, setSort] = useState<PhotoSort>("new");
  const columns = useRoomGrid((s) => s.columns);
  const photos = sortPhotos(room.photos, sort);
  const sortTab = (value: PhotoSort, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={sort === value}
      className={`ds-sort t-label-lg${sort === value ? " active" : ""}`}
      onClick={() => setSort(value)}
    >
      {label}
    </button>
  );
  return (
    <section className="ds-shared">
      <div className="ds-sortbar">
        <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Shared photos")}</h2>
        <div className="ds-sorts" role="tablist" aria-label={t("Sort by")}>
          {sortTab("new", t("Newest"))}
          {sortTab("top", t("Top rated"))}
        </div>
      </div>
      {photos.length ? (
        <div className={`split-grid ds-photo-grid${columns === 1 ? " ds-photo-grid-1" : ""}`}>
          {photos.map((p) => <SplitPane key={p.id} room={room} photo={p} />)}
        </div>
      ) : (
        <p className="ds-text ds-pad t-body-md c-variant">{t("No photos yet. Press Share Photo to post some.")}</p>
      )}
    </section>
  );
}

function SplitPane({ room, photo }: { room: RoomSnapshot; photo: RoomPhoto }) {
  const url = useRoomThumbUrl(photo.id);
  const name = personName(room, photo.userId);
  const settings = settingsOf(photo);
  const rating = ratingOf(photo);
  return (
    <article className="split-pane ds-shot">
      {/* Tap a shot for its likes, stars, comments, Analyze, and taking it down. */}
      <button type="button" className="split-pane-photo ds-shot-photo" onClick={() => openRoomPhoto(photo.id)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing to optimize */}
        <img src={url ?? undefined} alt={t("Shared by {name}", { name })} />
        <span className="split-pane-who ds-shot-who t-label-sm" title={name}>{initialsOf(name)}</span>
      </button>
      <div className="ds-shot-meta">
        <div className="ds-row ds-row-sm">
          <span className="ds-shot-name t-label-sm c-on-surface">{name}</span>
          {rating.count > 0 && (
            <span className="split-pane-rating t-label-sm t-mono c-secondary t-num" role="img" aria-label={ratingLabel(rating)}>
              ★ {rating.average.toFixed(1)} <span className="split-pane-rating-count">({rating.count})</span>
            </span>
          )}
        </div>
        <span className="split-pane-exif t-body-sm t-mono c-variant t-num">{settings || t("no camera data")}</span>
      </div>
    </article>
  );
}

/* ---------- People ---------- */

/** Who is in the room, as small profile bubbles. Tap one for their name; the host can take them out. */
function People({ room, isHost }: { room: RoomSnapshot; isHost: boolean }) {
  const shown = room.members.slice(0, MAX_BUBBLES);
  const more = room.members.length - shown.length;
  return (
    <div className="ds-avatars" role="group" aria-label={t("People")}>
      {shown.map((id, i) => {
        const name = personName(room, id);
        return (
          <button
            key={id}
            type="button"
            className={`room-person ds-avatar ds-avatar-${i}`}
            aria-label={id === room.hostId ? t("{name} (host)", { name }) : name}
            title={name}
            onClick={() => openModal(<PersonModal userId={id} isHost={isHost} />)}
          >
            {initialsOf(name)}
          </button>
        );
      })}
      {more > 0 && <span className="ds-avatar ds-avatar-more" aria-label={t("{n} more", { n: more })}>+{more}</span>}
    </div>
  );
}

// Three faces then "+N", as drawn.
const MAX_BUBBLES = 3;

function PersonModal({ userId, isHost }: { userId: string; isHost: boolean }) {
  const room = useCurrentRoom();
  if (!room || !room.members.includes(userId)) return <p className="muted">{t("They're no longer in this room.")}</p>;
  const name = personName(room, userId);
  return (
    <>
      <div className="room-person-card">
        <Avatar user={room.people[userId]} />
        <h3>{name}</h3>
        {userId === room.hostId && <span className="chip chip-muted">{t("Host")}</span>}
      </div>
      {isHost && userId !== room.hostId && (
        <button
          type="button"
          className="btn btn-danger"
          aria-label={t("Remove from room")}
          title={t("Remove from room")}
          onClick={() => openModal(<RemoveMemberModal name={name} userId={userId} />)}
        >
          <Icon name="close" />
        </button>
      )}
    </>
  );
}

function RemoveMemberModal({ name, userId }: { name: string; userId: string }) {
  return (
    <>
      <h3>{t("Remove {name} from the room?", { name })}</h3>
      <p className="muted">{t("They won't be able to rejoin. Their photos and notes stay.")}</p>
      <div className="theme-actions">
        <button type="button" className="btn btn-danger-solid" onClick={() => { closeModal(); void removeMember(userId); }}>
          {t("Remove from room")}
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={closeModal}>{t("Cancel")}</button>
      </div>
    </>
  );
}
