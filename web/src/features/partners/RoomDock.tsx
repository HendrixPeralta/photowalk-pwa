"use client";

import { usePathname } from "next/navigation";
import { useRef } from "react";
import { create } from "zustand";
import { MsIcon } from "@/components/icons/MsIcon";
import { t } from "@/lib/i18n/core";
import { viewForPath } from "@/routes";
import { openModal } from "@/state/ui";
import { useShareInbox } from "./inbox";
import { InviteModal } from "./InviteModal";
import { RoomComposer } from "./RoomPhotoView";
import { uploadToRoom } from "./rooms";
import { useCurrentRoom } from "./roomStore";
import { useRoomViewer } from "./viewer";

/** An upload under way from the dock, for the room screen's progress line. */
export const useRoomUpload = create<{ progress: { done: number; total: number } | null }>(() => ({ progress: null }));

/**
 * The room's dock above the tabs: Invite (the QR code and link), and Share
 * Photo, which posts what the share sheet sent, or opens the photo picker
 * and posts what's picked.
 */
export function RoomDock() {
  const view = viewForPath(usePathname());
  const room = useCurrentRoom();
  const inbox = useShareInbox((s) => s.files);
  const busy = useRoomUpload((s) => Boolean(s.progress));
  const fileRef = useRef<HTMLInputElement>(null);
  const viewing = useRoomViewer((s) => Boolean(s.photoId));
  if (view !== "share" || !room) return null;
  // A photo open full screen: the dock is its feedback box.
  if (viewing) return <RoomComposer />;

  const upload = async (files: readonly File[]) => {
    useRoomUpload.setState({ progress: { done: 0, total: files.length } });
    try {
      await uploadToRoom(files, "", (done, total) => useRoomUpload.setState({ progress: { done, total } }));
    } finally {
      useRoomUpload.setState({ progress: null });
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="room-dock">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={t("Choose photos")}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (!files.length) return;
          // Picking files replaces whatever the share sheet sent.
          useShareInbox.setState({ files: [] });
          void upload(files);
        }}
      />
      <button type="button" className="ds-btn ds-btn-secondary" onClick={() => openModal(<InviteModal code={room.code} />)}>
        <MsIcon name="share" />
        <span>{t("Invite")}</span>
      </button>
      <button
        type="button"
        className="ds-btn ds-btn-primary"
        aria-label={inbox.length ? t("Post the shared photos") : undefined}
        disabled={busy}
        onClick={() => (inbox.length ? void upload(inbox) : fileRef.current?.click())}
      >
        <MsIcon name="add-a-photo" />
        <span>{t("Share Photo")}</span>
        {inbox.length > 0 && <span className="room-add-count">{inbox.length}</span>}
      </button>
    </div>
  );
}
