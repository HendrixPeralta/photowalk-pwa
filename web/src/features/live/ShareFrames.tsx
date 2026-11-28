"use client";

import { useEffect, useState } from "react";
import { create } from "zustand";
import { Icon } from "@/components/icons/Icon";
import { useImageUrl } from "@/components/useImageUrl";
import { addFramesToAlbum } from "@/features/album/addPhotos";
import { joinRoom, shareFramesToRoom } from "@/features/partners/rooms";
import { handleRoomFailure } from "@/features/partners/roomStore";
import { t } from "@/lib/i18n/core";
import { LIMITS, normalizeRoomCode, type PhotoQuota, type RoomSummary } from "@/lib/rooms/protocol";
import { roomsApi, roomsEnabled } from "@/lib/roomsApi";
import { useAppStore } from "@/state/appStore";
import type { Frame } from "@/state/types";
import { closeModal } from "@/state/ui";
import { markFramesSent } from "./actions";

/** The Reference Album as a destination. Room codes are six capitals, so they never collide with it. */
export const ALBUM = "album";

// Once a walk ends its photos live only in the summary, so what was sent from
// there is remembered here for the rest of the session. During a walk it is
// also written onto the walk's frames (markFramesSent), which survives a reload.
const useSentAfterWalk = create<Record<string, string[]>>(() => ({}));

function recordSent(frameIds: readonly string[], dest: string): void {
  markFramesSent(frameIds, dest);
  useSentAfterWalk.setState((s) => {
    const next = { ...s };
    for (const id of frameIds) next[id] = [...(next[id] ?? []), dest];
    return next;
  });
}

/** Why no more photos can be picked: whichever room limit is the tighter one. */
function limitLine(quota: PhotoQuota): string {
  const daily = quota.todayLeft <= quota.roomLeft;
  if (daily) {
    return quota.todayLeft === 0
      ? t("You've posted {max} photos today, the daily limit. Try again tomorrow.", { max: LIMITS.photosPerUserPerDay })
      : t("You can post {n} more today ({max} a day).", { n: quota.todayLeft, max: LIMITS.photosPerUserPerDay });
  }
  return quota.roomLeft === 0
    ? t("The room is full ({max} photos).", { max: LIMITS.photosPerRoom })
    : t("The room has space for {n} more photos ({max} max).", { n: quota.roomLeft, max: LIMITS.photosPerRoom });
}

type Mode = "album" | "room";
type RoomChoice = Pick<RoomSummary, "code"> & Partial<RoomSummary>;

/**
 * Sends a walk's photos, all of them or the ones you pick, to your Reference
 * Album or one of your rooms. For a room it shows how much space is left and
 * how many posts you have today, and won't let you pick more than fits.
 * `back` reopens whatever sheet this was opened from.
 */
export function ShareFramesModal({ frames, back }: { frames: readonly Frame[]; back?: () => void }) {
  const current = useAppStore((s) => s.currentRoom);
  const roomsOn = roomsEnabled();
  const afterWalk = useSentAfterWalk();
  const [mode, setMode] = useState<Mode>(roomsOn && current ? "room" : "album");
  const [room, setRoom] = useState<string | null>(roomsOn ? current : null);
  const [quota, setQuota] = useState<PhotoQuota | null>(null);
  const [failed, setFailed] = useState(false);
  const dest = mode === "album" ? ALBUM : room;
  const wasSent = (f: Frame, to: string | null = dest) => Boolean(to && (f.sentTo?.includes(to) || afterWalk[f.id]?.includes(to)));
  /** Every photo not sent to `to` yet, as many as fit. */
  const unsent = (to: string, fits: number) => new Set(frames.filter((f) => !wasSent(f, to)).slice(0, fits).map((f) => f.id));
  // For the album that's known straight away; for a room once its quota is in.
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => (dest === ALBUM ? unsent(ALBUM, frames.length) : new Set()));
  const [atLimit, setAtLimit] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const isAlbum = dest === ALBUM;
  const ready = isAlbum || quota !== null;
  const cap = isAlbum ? frames.length : quota ? Math.min(quota.roomLeft, quota.todayLeft) : 0;

  // A room's limits are asked for each time it becomes the destination.
  useEffect(() => {
    if (!dest || dest === ALBUM) return;
    let live = true;
    void roomsApi.quota(dest).then((res) => {
      if (!live) return;
      if (!res.ok) {
        handleRoomFailure(res.error);
        setFailed(true);
        return;
      }
      setQuota(res.data);
      setSelected(unsent(dest, Math.min(res.data.roomLeft, res.data.todayLeft)));
    });
    return () => { live = false; };
    // Once per destination: the selection shouldn't reset under the person's thumb.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dest]);

  const done = () => (back ? back() : closeModal());

  /** A new destination starts over. */
  const goTo = (nextMode: Mode, nextRoom: string | null) => {
    const next = nextMode === "album" ? ALBUM : nextRoom;
    if (next === dest) return;
    setMode(nextMode);
    setRoom(nextRoom);
    setQuota(null);
    setFailed(false);
    setAtLimit(false);
    setSelected(next === ALBUM ? unsent(ALBUM, frames.length) : new Set());
  };

  /** Entering a room, like Enter room does, makes it this device's room. Null on success. */
  const chooseRoom = async (code: string): Promise<string | null> => {
    if (code !== current) {
      const problem = await joinRoom(code);
      if (problem) return problem;
    }
    goTo("room", code);
    return null;
  };

  const toggle = (id: string) => {
    if (progress) return;
    const next = new Set(selected);
    if (next.has(id)) {
      next.delete(id);
      setAtLimit(false);
    } else if (next.size >= cap) {
      setAtLimit(true);
      return;
    } else {
      next.add(id);
    }
    setSelected(next);
  };

  const allPicked = selected.size > 0 && selected.size >= Math.min(frames.length, cap);
  const toggleAll = () => {
    setAtLimit(false);
    setSelected(allPicked ? new Set() : new Set(frames.slice(0, cap).map((f) => f.id)));
  };

  const send = async () => {
    const picked = frames.filter((f) => selected.has(f.id));
    if (!picked.length || !dest) return;
    const onProgress = (d: number, n: number) => setProgress({ done: d, total: n });
    setProgress({ done: 0, total: picked.length });
    const sent = isAlbum ? await addFramesToAlbum(picked, onProgress) : await shareFramesToRoom(picked, dest, onProgress);
    setProgress(null);
    if (sent.length) recordSent(sent, dest);
    if (sent.length === picked.length) {
      done();
      return;
    }
    // Something didn't go (the reason was already shown): keep what's left picked and recount.
    setSelected(new Set(picked.filter((f) => !sent.includes(f.id)).map((f) => f.id)));
    if (!isAlbum) {
      const res = await roomsApi.quota(dest);
      if (res.ok) setQuota(res.data);
    }
  };

  const n = selected.size;
  const step = progress ? { done: Math.min(progress.done + 1, progress.total), total: progress.total } : null;
  const label = step
    ? (isAlbum ? t("Saving {done} of {total}…", step) : t("Sharing {done} of {total}…", step))
    : isAlbum
      ? (n === 1 ? t("Save 1 photo") : t("Save {n} photos", { n }))
      : (n === 1 ? t("Share 1 photo") : t("Share {n} photos", { n }));
  const busy = Boolean(progress);

  return (
    <>
      <h3>{t("Share or save photos")}</h3>
      {roomsOn && (
        <div className="segmented share-mode" role="group" aria-label={t("Send to")}>
          <button
            type="button"
            className={`segment${mode === "album" ? " active" : ""}`}
            aria-pressed={mode === "album"}
            disabled={busy}
            onClick={() => goTo("album", room)}
          >
            <Icon name="library" />
            {t("Album")}
          </button>
          <button
            type="button"
            className={`segment${mode === "room" ? " active" : ""}`}
            aria-pressed={mode === "room"}
            disabled={busy}
            onClick={() => goTo("room", room)}
          >
            <Icon name="share" />
            {t("Room")}
          </button>
        </div>
      )}

      {mode === "room" ? (
        <RoomPicker room={room} current={current} disabled={busy} onChoose={chooseRoom} />
      ) : (
        <p className="hint share-hint">{t("Saved to your Reference Album on this phone, where you can analyze and tag them.")}</p>
      )}

      {mode === "room" && room && (
        quota ? (
          <div className="share-stats">
            <div className="share-stat">
              <span className="share-stat-value">{LIMITS.photosPerRoom - quota.roomLeft}<small>/{LIMITS.photosPerRoom}</small></span>
              <span className="label-caps">{t("In the room")}</span>
            </div>
            <div className="share-stat">
              <span className="share-stat-value">{quota.todayLeft}<small>/{LIMITS.photosPerUserPerDay}</small></span>
              <span className="label-caps">{t("Posts left today")}</span>
            </div>
          </div>
        ) : (
          <p className="hint">{failed ? t("Couldn't check the room. Try again in a moment.") : t("Checking the room…")}</p>
        )
      )}
      {!isAlbum && quota && (atLimit || cap === 0) && <p className="error-text share-limit" role="status">{limitLine(quota)}</p>}

      <div className="share-section-head">
        <span className="label-caps share-label">{t("Photos")}</span>
        {ready && cap > 0 && (
          <button type="button" className="share-link" onClick={toggleAll} disabled={busy}>
            {allPicked ? t("Select none") : t("Select all")}
          </button>
        )}
      </div>
      <div className="album-grid share-grid">
        {frames.map((frame) => (
          <ShareThumb
            key={frame.id}
            frame={frame}
            picked={selected.has(frame.id)}
            sentNote={wasSent(frame) ? (isAlbum ? t("In album") : t("Posted")) : ""}
            disabled={!ready || busy}
            onToggle={() => toggle(frame.id)}
          />
        ))}
      </div>

      <div className="theme-btn-row share-actions">
        <button type="button" className="btn btn-accent share-send" disabled={!ready || n === 0 || busy} onClick={send}>
          {label}
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={done}>
          {back ? t("Back") : t("Cancel")}
        </button>
      </div>
    </>
  );
}

/**
 * Your rooms as code chips, the one photos go to lit up. The search narrows
 * them by code or theme; a full code for a room you're not in offers to join it.
 */
function RoomPicker({ room, current, disabled, onChoose }: {
  room: string | null; current: string | null; disabled: boolean; onChoose: (code: string) => Promise<string | null>;
}) {
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void roomsApi.list().then((res) => {
      if (!live) return;
      if (res.ok) setRooms(res.data.rooms);
      else {
        handleRoomFailure(res.error, { quiet: true });
        setRooms([]);
      }
    });
    return () => { live = false; };
  }, []);

  // The room on this device is listed even before (or without) the server's list.
  const all: RoomChoice[] = current && !rooms?.some((r) => r.code === current) ? [{ code: current }, ...(rooms ?? [])] : (rooms ?? []);
  const q = query.trim().toLowerCase();
  const shown = q ? all.filter((r) => r.code.toLowerCase().includes(q.replace(/[\s-]/g, "")) || r.theme?.toLowerCase().includes(q)) : all;
  const typedCode = normalizeRoomCode(query);
  const canJoin = typedCode && !all.some((r) => r.code === typedCode);

  const pick = async (code: string) => {
    setBusy(true);
    setProblem(null);
    const why = await onChoose(code);
    setBusy(false);
    if (why) setProblem(why);
    else setQuery("");
  };

  return (
    <div className="share-rooms">
      <input
        type="search"
        className="text-input share-search"
        placeholder={t("Search your rooms or enter a code")}
        aria-label={t("Search your rooms or enter a code")}
        maxLength={60}
        value={query}
        disabled={disabled}
        onChange={(e) => { setQuery(e.target.value); setProblem(null); }}
      />
      {problem && <p className="error-text" role="alert">{problem}</p>}

      {rooms === null && !all.length ? (
        <p className="hint">{t("Loading your rooms…")}</p>
      ) : shown.length || canJoin ? (
        <div className="room-chips">
          {canJoin && (
            <button type="button" className="room-chip room-chip-join" disabled={busy || disabled} onClick={() => void pick(typedCode)}>
              <span className="room-chip-code"><Icon name="plus" />{typedCode}</span>
              <span className="room-chip-meta">{t("Join and share")}</span>
            </button>
          )}
          {shown.map((r) => (
            <button
              key={r.code}
              type="button"
              className="room-chip"
              aria-pressed={room === r.code}
              aria-label={t("Room {code}", { code: r.code }) + (r.theme ? `, ${r.theme}` : "")}
              disabled={busy || disabled}
              onClick={() => void pick(r.code)}
            >
              <span className="room-chip-code">{r.code}</span>
              <span className="room-chip-meta">
                {r.theme || (r.photoCount !== undefined ? (r.photoCount === 1 ? t("{n} photo", { n: 1 }) : t("{n} photos", { n: r.photoCount })) : "")}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="hint">
          {q ? t("No room matches. Enter a full room code to join one.") : t("No rooms yet. Create one in the Walk Partners card, or enter a code to join.")}
        </p>
      )}
    </div>
  );
}

function ShareThumb({ frame, picked, sentNote, disabled, onToggle }: {
  frame: Frame; picked: boolean; sentNote: string; disabled: boolean; onToggle: () => void;
}) {
  const url = useImageUrl(frame.imageId);
  return (
    <button
      type="button"
      className={`album-thumb share-thumb${picked ? " share-thumb-picked" : ""}`}
      aria-label={t("Frame #{n}", { n: frame.index })}
      aria-pressed={picked}
      disabled={disabled}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={onToggle}
    >
      <span className="share-thumb-check" aria-hidden="true">{picked ? "✓" : ""}</span>
      <span className="album-thumb-tag">#{frame.index}{sentNote ? ` · ${sentNote}` : ""}</span>
    </button>
  );
}
