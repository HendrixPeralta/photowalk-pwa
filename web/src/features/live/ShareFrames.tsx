"use client";

import { useEffect, useState } from "react";
import { create } from "zustand";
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

const destName = (dest: string) => (dest === ALBUM ? t("Reference Album") : t("Room {code}", { code: dest }));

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
  const [dest, setDest] = useState<string>(roomsOn && current ? current : ALBUM);
  const [picking, setPicking] = useState(false);
  const [quota, setQuota] = useState<PhotoQuota | null>(null);
  const [failed, setFailed] = useState(false);
  const wasSent = (f: Frame, to = dest) => Boolean(f.sentTo?.includes(to) || afterWalk[f.id]?.includes(to));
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
    if (dest === ALBUM) return;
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

  /** Entering a room, like Enter room does, makes it this device's room. Null on success. */
  const choose = async (next: string): Promise<string | null> => {
    if (next === dest) { setPicking(false); return null; }
    if (next !== ALBUM && next !== current) {
      const problem = await joinRoom(next);
      if (problem) return problem;
    }
    // A new destination starts over.
    setDest(next);
    setPicking(false);
    setQuota(null);
    setFailed(false);
    setAtLimit(false);
    setSelected(next === ALBUM ? unsent(ALBUM, frames.length) : new Set());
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
    if (!picked.length) return;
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
  const label = progress
    ? (isAlbum ? t("Saving {done} of {total}…", { done: Math.min(progress.done + 1, progress.total), total: progress.total })
      : t("Sharing {done} of {total}…", { done: Math.min(progress.done + 1, progress.total), total: progress.total }))
    : isAlbum
      ? (n === 1 ? t("Save 1 photo") : t("Save {n} photos", { n }))
      : (n === 1 ? t("Share 1 photo") : t("Share {n} photos", { n }));

  return (
    <>
      <h3>{t("Share or save photos")}</h3>
      <button
        type="button"
        className="share-dest"
        aria-expanded={picking}
        disabled={!roomsOn || Boolean(progress)}
        onClick={() => setPicking(!picking)}
      >
        <span className="share-dest-to">{t("To")}</span>
        <strong className="share-dest-name">{destName(dest)}</strong>
        {roomsOn && <span className="share-dest-change">{picking ? t("Close") : t("Change")}</span>}
      </button>

      {picking ? (
        <DestinationPicker dest={dest} current={current} onChoose={choose} />
      ) : (
        <>
          {isAlbum ? (
            <p className="share-quota">{t("Saved on this phone, where you can analyze and tag them.")}</p>
          ) : quota ? (
            <div className="share-quota">
              <span>{t("{used} of {max} photos in the room", { used: LIMITS.photosPerRoom - quota.roomLeft, max: LIMITS.photosPerRoom })}</span>
              <span>{t("{n} of {max} posts left today", { n: quota.todayLeft, max: LIMITS.photosPerUserPerDay })}</span>
            </div>
          ) : (
            <p className="muted">{failed ? t("Couldn't check the room. Try again in a moment.") : t("Checking the room…")}</p>
          )}
          {!isAlbum && quota && (atLimit || cap === 0) && <p className="error-text share-limit" role="status">{limitLine(quota)}</p>}

          {ready && cap > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll} disabled={Boolean(progress)}>
              {allPicked ? t("Select none") : t("Select all")}
            </button>
          )}
          <div className="album-grid">
            {frames.map((frame) => (
              <ShareThumb
                key={frame.id}
                frame={frame}
                picked={selected.has(frame.id)}
                sentNote={wasSent(frame) ? (isAlbum ? t("In album") : t("Posted")) : ""}
                disabled={!ready || Boolean(progress)}
                onToggle={() => toggle(frame.id)}
              />
            ))}
          </div>

          <div className="theme-actions">
            <button type="button" className="btn btn-accent btn-block" disabled={!ready || n === 0 || Boolean(progress)} onClick={send}>
              {label}
            </button>
            <button type="button" className="btn btn-ghost btn-block" disabled={Boolean(progress)} onClick={done}>
              {back ? t("Back") : t("Cancel")}
            </button>
          </div>
        </>
      )}
    </>
  );
}

/**
 * Where to send the photos: the Reference Album or one of your rooms. Search
 * by code or theme; a full code for a room you're not in offers to join it.
 */
function DestinationPicker({ dest, current, onChoose }: {
  dest: string; current: string | null; onChoose: (dest: string) => Promise<string | null>;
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
  const all: Array<Pick<RoomSummary, "code"> & Partial<RoomSummary>> =
    current && !rooms?.some((r) => r.code === current) ? [{ code: current }, ...(rooms ?? [])] : (rooms ?? []);
  const q = query.trim().toLowerCase();
  const shown = q ? all.filter((r) => r.code.toLowerCase().includes(q.replace(/[\s-]/g, "")) || r.theme?.toLowerCase().includes(q)) : all;
  const typedCode = normalizeRoomCode(query);
  const canJoin = typedCode && !all.some((r) => r.code === typedCode);

  const pick = async (next: string) => {
    setBusy(true);
    setProblem(null);
    const why = await onChoose(next);
    setBusy(false);
    if (why) setProblem(why);
  };

  return (
    <div className="share-picker">
      <button type="button" className="share-pick" aria-pressed={dest === ALBUM} disabled={busy} onClick={() => void pick(ALBUM)}>
        <strong>{t("Reference Album")}</strong>
        <span className="muted">{t("On this phone")}</span>
      </button>

      <input
        type="search"
        className="text-input"
        placeholder={t("Search your rooms or enter a code")}
        aria-label={t("Search your rooms or enter a code")}
        maxLength={60}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setProblem(null); }}
      />
      {problem && <p className="error-text" role="alert">{problem}</p>}

      {canJoin && (
        <button type="button" className="share-pick" disabled={busy} onClick={() => void pick(typedCode)}>
          <strong>{t("Join room {code}", { code: typedCode })}</strong>
          <span className="muted">{t("Then share to it")}</span>
        </button>
      )}
      {rooms === null ? (
        <p className="muted">{t("Loading your rooms…")}</p>
      ) : shown.length ? (
        shown.map((r) => (
          <button key={r.code} type="button" className="share-pick" aria-pressed={dest === r.code} disabled={busy} onClick={() => void pick(r.code)}>
            <strong>{t("Room {code}", { code: r.code })}{r.theme ? ` · ${r.theme}` : ""}</strong>
            {r.photoCount !== undefined && (
              <span className="muted">
                {r.photoCount === 1 ? t("{n} photo", { n: 1 }) : t("{n} photos", { n: r.photoCount })}
                {r.isHost ? ` · ${t("Host")}` : ""}
              </span>
            )}
          </button>
        ))
      ) : !canJoin && (
        <p className="muted">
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
