"use client";

import { useEffect, useState } from "react";
import { DialogHead } from "@/components/DialogHead";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { navigate } from "@/lib/nav";
import type { RoomSnapshot, RoomSummary } from "@/lib/rooms/protocol";
import { roomsApi, roomsEnabled } from "@/lib/roomsApi";
import { getData, useAppStore } from "@/state/appStore";
import { useAccount } from "@/state/account";
import { useCurrentRoom } from "./roomStore";
import { closeModal, openModal, showToast } from "@/state/ui";
import { startGroupWalk } from "./groupWalk";
import { roomErrorMessage } from "./roomErrors";
import { createRoom, joinRoom } from "./rooms";

export function JoinRoomModal() {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const attempt = async () => {
    if (busy) return;
    setBusy(true);
    const problem = await joinRoom(code);
    setBusy(false);
    if (problem) setError(problem);
    else {
      closeModal();
      navigate("share");
    }
  };

  return (
    <div className="ds-dialog-body">
      <DialogHead icon="person-add" title={t("Join a Room")} />
      <div className="ds-dialog-pad">
        <p className="ds-text t-body-md c-variant">{t("Enter the code your walk partner shared.")}</p>
        <input
          type="text"
          className="ds-input t-mono-md room-code-input"
          placeholder={t("Room code")}
          aria-label={t("Room code")}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void attempt(); }}
        />
        <p className="error-text ds-text" role="alert">{error}</p>
      </div>
      <footer className="ds-dialog-foot">
        <div className="ds-dialog-foot-2">
          <button type="button" className="ds-btn ds-btn-secondary" onClick={closeModal}>{t("Cancel")}</button>
          <button type="button" className="ds-btn ds-btn-primary" disabled={busy || !code.trim()} onClick={() => void attempt()}>{t("Join")}</button>
        </div>
      </footer>
    </div>
  );
}

/**
 * Group Walk from the + on Walks: which room it's for. Picking one opens the
 * walk's brief for that room; a room with a group walk already going opens
 * the room instead, to join it. With no rooms, one can be made here.
 */
export function GroupWalkRoomModal() {
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void roomsApi.list().then((res) => {
      if (!live) return;
      if (res.ok) setRooms(res.data.rooms);
      else setError(roomErrorMessage(res.error));
    });
    return () => { live = false; };
  }, []);

  const pick = async (room: RoomSummary) => {
    if (!room.walkOpen) { startGroupWalk(room.code); return; }
    setBusy(true);
    const problem = room.code === getData().currentRoom ? null : await joinRoom(room.code);
    setBusy(false);
    if (problem) { setError(problem); return; }
    closeModal();
    navigate("share");
  };

  const create = async () => {
    setBusy(true);
    const problem = await createRoom();
    setBusy(false);
    const code = getData().currentRoom;
    if (problem || !code) { setError(problem ?? ""); return; }
    startGroupWalk(code);
  };

  return (
    <div className="ds-dialog-body">
      <DialogHead icon="groups" title={t("Which room?")} />
      <div className="ds-dialog-pad">
        <p className="ds-text t-body-md c-variant">{t("Everyone in the room can join, with the same theme, mini-challenges and clock.")}</p>
        {rooms === null && !error && <p className="ds-text t-body-md c-variant">{t("Loading your rooms…")}</p>}
        {rooms && rooms.length === 0 && (
          <p className="ds-text t-body-md c-on-surface">{t("You're not in a room yet. Make one, then share its code with your walk partners.")}</p>
        )}
        <p className="error-text ds-text" role="alert">{error}</p>
      </div>
      {rooms && rooms.length > 0 && (
        <ul className="ds-rows ds-list-flat group-walk-rooms">
          {rooms.map((r) => (
            <li key={r.code} className="your-room ds-room-pick">
              <span className="ds-col ds-grow">
                <span className="t-mono-md c-secondary">{r.code}</span>
                <span className="t-body-sm c-variant">
                  {r.memberCount === 1 ? t("{n} person", { n: 1 }) : t("{n} people", { n: r.memberCount })}
                </span>
              </span>
              <button type="button" className={`ds-btn ${r.walkOpen ? "ds-btn-primary" : "ds-btn-secondary"}`} disabled={busy} onClick={() => void pick(r)}>
                {r.walkOpen ? t("Join its walk") : t("Use this room")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {rooms && rooms.length === 0 && (
        <footer className="ds-dialog-foot">
          <button type="button" className="ds-btn ds-btn-primary" disabled={busy} onClick={() => void create()}>{t("Create Room")}</button>
        </footer>
      )}
    </div>
  );
}

/**
 * The last list the server sent, so coming back to a screen shows it at once
 * while a fresh one is asked for. Sign-out reloads the page, which clears it.
 */
let lastRooms: RoomSummary[] = [];

/** Every room you're in, from any device. Asked for when online, again when this device's room changes. */
export function useRoomList(): RoomSummary[] {
  const current = useAppStore((s) => s.currentRoom);
  const [rooms, setRooms] = useState<RoomSummary[]>(lastRooms);
  const enabled = roomsEnabled();
  useEffect(() => {
    if (!enabled || !navigator.onLine) return;
    let live = true;
    void roomsApi.list().then((res) => {
      if (!res.ok) return;
      lastRooms = res.data.rooms;
      if (live) setRooms(lastRooms);
    });
    return () => { live = false; };
  }, [enabled, current]);
  return rooms;
}

/** Rooms other than this device's, fetched once each for their members. */
const snapshots = new Map<string, RoomSnapshot>();

/** A room's latest snapshot: the cached one for this device's room, else fetched once. */
function useRoomSnapshot(code: string): RoomSnapshot | null {
  const current = useCurrentRoom();
  const mine = current?.code === code ? current : null;
  const [fetched, setFetched] = useState<RoomSnapshot | null>(() => snapshots.get(code) ?? null);
  useEffect(() => {
    if (mine || snapshots.has(code) || !roomsEnabled() || !navigator.onLine) return;
    let live = true;
    void roomsApi.state(code, null).then((res) => {
      if (!res.ok || !res.data.changed) return;
      snapshots.set(code, res.data.room);
      if (live) setFetched(res.data.room);
    });
    return () => { live = false; };
  }, [code, mine]);
  return mine ?? fetched;
}

/** Two letters for an avatar: first and last name's initials, or a one-word name's first two. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}

/** Joins this device to the room if need be, then opens it. */
async function enterRoom(code: string) {
  if (code !== getData().currentRoom) {
    const problem = await joinRoom(code);
    if (problem) { showToast(problem); return; }
  }
  navigate("share");
}

/**
 * One room as the design draws it: "Active Room" (and "Host" if it's yours)
 * over the code with a copy button, Enter Room on the right; under them the
 * first three walkers' initials, how many walkers, and the shared photos.
 * `track` names its Enter Room for usage counts.
 */
export function RoomBlock({ code, summary, onEnter, track }: { code: string; summary?: RoomSummary; onEnter?: () => void; track?: string }) {
  const room = useRoomSnapshot(code);
  const me = useAccount((s) => s.user?.id);
  const [copied, setCopied] = useState(false);

  const isHost = summary ? summary.isHost : Boolean(room && me && room.hostId === me);
  const walkers = summary?.memberCount ?? room?.members.length ?? null;
  const photos = summary?.photoCount ?? room?.photos.length ?? null;
  const members = room?.members ?? [];
  const shown = members.slice(0, 3);
  const more = (walkers ?? members.length) - shown.length;

  const copy = () => {
    const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1200); };
    if (!navigator.clipboard?.writeText) { showToast(t("Code: {code}", { code })); return; }
    navigator.clipboard.writeText(code).then(done, () => showToast(t("Code: {code}", { code })));
  };

  return (
    <section className="ds-section your-room">
      <header className="ds-row ds-row-sm">
        <div className="ds-col">
          <span className="t-label-sm t-caps c-variant">
            {isHost ? `${t("Active Room")} · ${t("Host")}` : t("Active Room")}
          </span>
          <div className="ds-inline-sm">
            <span className="room-code-card t-headline-md t-mono c-secondary t-num">{code}</span>
            <button
              type="button"
              className="ds-btn ds-btn-secondary ds-btn-icon"
              aria-label={t("Copy room code {code}", { code })}
              title={t("Copy room code {code}", { code })}
              onClick={copy}
            >
              <MsIcon name={copied ? "check" : "content-copy"} />
            </button>
          </div>
        </div>
        <button type="button" className="ds-btn ds-btn-primary" data-track={track} onClick={onEnter ?? (() => void enterRoom(code))}>
          <span>{t("Enter Room")}</span>
          <MsIcon name="arrow-forward" />
        </button>
      </header>

      <div className="ds-row ds-row-sm">
        <div className="ds-inline-sm">
          {shown.length > 0 && (
            <span className="ds-avatars" aria-hidden="true">
              {shown.map((id, i) => (
                <span key={id} className={`ds-avatar ds-avatar-${i}`}>{initials(room?.people[id]?.name ?? "")}</span>
              ))}
              {more > 0 && <span className="ds-avatar ds-avatar-more">+{more}</span>}
            </span>
          )}
          {walkers !== null && (
            <span className="t-body-sm c-variant">
              {walkers === 1 ? t("{n} walker", { n: 1 }) : t("{n} walkers", { n: walkers })}
            </span>
          )}
        </div>
        {photos !== null && (
          <span className="t-label-sm t-mono c-on-surface t-num">
            {photos === 1 ? t("{n} shared photo", { n: 1 }) : t("{n} shared photos", { n: photos })}
          </span>
        )}
      </div>
    </section>
  );
}

/** No room yet: what rooms are for, and the two ways into one. */
export function NoRoomSection() {
  const [busy, setBusy] = useState(false);
  if (!roomsEnabled()) {
    return (
      <section className="ds-section">
        <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Active Room")}</h2>
        <p className="ds-text t-body-md c-variant">{t("Walk Partners needs a connection to the PhotoEYE server.")}</p>
      </section>
    );
  }
  const create = async () => {
    setBusy(true);
    const problem = await createRoom();
    setBusy(false);
    if (problem) showToast(problem);
  };
  return (
    <section className="ds-section">
      <h2 className="ds-heading t-label-sm t-caps c-variant">{t("Active Room")}</h2>
      <p className="ds-text t-body-md c-variant">
        {t("Share photos and notes with the friends you walked with. Anyone signed in can join with the room code.")}
      </p>
      <div className="ds-inline-sm">
        <button type="button" className="ds-btn ds-btn-primary" disabled={busy} onClick={() => void create()}>{t("Create Room")}</button>
        <button type="button" className="ds-btn ds-btn-secondary" onClick={() => openModal(<JoinRoomModal />, { bare: true })}>{t("Join Room")}</button>
      </div>
    </section>
  );
}

/** Walks: a section per room you're in (this device's first, even before the list arrives), or how to get one. */
export function ActiveRoomSections() {
  const current = useAppStore((s) => s.currentRoom);
  const rooms = useRoomList();
  if (!roomsEnabled()) return <NoRoomSection />;
  const codes = current && !rooms.some((r) => r.code === current) ? [current, ...rooms.map((r) => r.code)] : rooms.map((r) => r.code);
  if (!codes.length) return <NoRoomSection />;
  return (
    <>
      {codes.map((code) => <RoomBlock key={code} code={code} summary={rooms.find((r) => r.code === code)} />)}
    </>
  );
}
