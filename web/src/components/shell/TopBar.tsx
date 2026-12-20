"use client";

import { usePathname } from "next/navigation";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { InviteModal } from "@/features/partners/InviteModal";
import { createRoom } from "@/features/partners/rooms";
import { RoomPhotoHeader } from "@/features/partners/RoomPhotoView";
import { useRoomViewer } from "@/features/partners/viewer";
import { install, useInstallPrompt } from "@/features/pwa/install";
import { t } from "@/lib/i18n/core";
import { navigate } from "@/lib/nav";
import { currentStreak } from "@/lib/walk";
import { screenTitle, viewForPath, type View } from "@/routes";
import { getData, useAppStore } from "@/state/appStore";
import { openDrawer, openModal, showToast } from "@/state/ui";

/** The icon each tab wears, repeated beside the screen's name up here. */
const VIEW_ICONS: Partial<Record<View, SymbolName>> = {
  walks: "explore",
  hud: "photo-camera",
  analyze: "image-search",
  album: "photo-library",
};

/** Back to where the room was opened from; straight in from a link, back to Live Walk. */
function goBack() {
  if (window.history.length > 1) window.history.back();
  else navigate("hud");
}

/** Invite: the room on screen (the group walk's, else this device's), made first if there is none. */
async function invite() {
  const d = getData();
  let code = d.activeWalk?.group?.code ?? d.currentRoom;
  if (!code) {
    const problem = await createRoom();
    if (problem) { showToast(problem); return; }
    code = getData().currentRoom;
  }
  if (code) openModal(<InviteModal code={code} />);
}

/**
 * The screen's name with its amber icon, and on the right what that screen
 * needs: on a walk, Invite; elsewhere, the streak. Profile is always last
 * (the menu behind it has the album upload and feedback).
 */
export function TopBar() {
  const view = viewForPath(usePathname());
  const streak = useAppStore((s) => currentStreak(s.profile));
  const walking = useAppStore((s) => Boolean(s.activeWalk?.startedAt));
  const group = useAppStore((s) => Boolean(s.activeWalk?.group?.walkId));
  const installable = useInstallPrompt((s) => Boolean(s.event));
  const onWalk = view === "hud" && walking;
  const viewingPhoto = useRoomViewer((s) => Boolean(s.photoId));

  let icon = view ? VIEW_ICONS[view] : undefined;
  let title = screenTitle(view);
  if (view === "walks") title = t("Walks & Activity");
  if (view === "share") { icon = "group"; title = t("Group Room"); }
  if (onWalk && group) { icon = "group"; title = t("Group Walk"); }

  // A room photo open full screen: back, who posted it, and take it down.
  if (view === "share" && viewingPhoto) {
    return (
      <header className="topbar" data-app-chrome>
        <RoomPhotoHeader />
      </header>
    );
  }

  return (
    <header className="topbar" data-app-chrome>
      <div className="ds-inline-sm topbar-lead">
        {/* The room opens from Live Walk or a room block, so it gets a way back. */}
        {view === "share" && (
          <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon" aria-label={t("Back")} onClick={goBack}>
            <MsIcon name="arrow-back" />
          </button>
        )}
        <h1 id="screenTitle" className="topbar-title">
          {icon && <MsIcon name={icon} className="c-secondary" />}
          <span className="t-label-lg">{title}</span>
        </h1>
      </div>

      <div className="topbar-actions">
        {installable && (
          <button type="button" className="ds-btn ds-btn-secondary" data-track="app.install" onClick={() => void install()}>{t("Install")}</button>
        )}
        {onWalk ? (
          <button type="button" className="ds-btn ds-btn-secondary" onClick={() => void invite()}>
            <MsIcon name="share" />
            <span>{t("Invite")}</span>
          </button>
        ) : (
          <span className="ds-chip-streak t-label-lg" title={t("{n}-day streak", { n: streak })} aria-label={t("{n}-day streak", { n: streak })}>
            <MsIcon name="local-fire-department" />
            <span className="t-num" aria-hidden="true">{streak}</span>
          </span>
        )}
        <button type="button" id="profileBtn" className="ds-btn ds-btn-secondary ds-btn-icon" aria-label={t("Profile")} onClick={openDrawer}>
          <MsIcon name="person" />
        </button>
      </div>
    </header>
  );
}
