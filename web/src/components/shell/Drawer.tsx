"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { addPhotosToAlbum } from "@/features/album/addPhotos";
import { initialsOf } from "@/features/partners/debrief";
import { openReview } from "@/features/review/ReviewModal";
import { accountsEnabled } from "@/lib/authApi";
import { t } from "@/lib/i18n/core";
import { ROUTES, viewForPath, type View } from "@/routes";
import { useAccount } from "@/state/account";
import { closeDrawer, useDrawer } from "@/state/ui";
import { focusFirst, inertAppChrome } from "./focus";

// Workspace: the screens that have no tab of their own.
const ITEMS: { view: View; icon: SymbolName; label: () => string }[] = [
  { view: "themes", icon: "bookmark", label: () => t("My Themes") },
  { view: "learn", icon: "lightbulb", label: () => t("Tutorials") },
  { view: "settings", icon: "settings", label: () => t("Settings") },
];

/**
 * The side menu, as the design draws it: the PhotoEYE header with Close,
 * Actions (add a photo to the Reference Album, leave feedback), Workspace
 * (My Themes, Tutorials, Settings), and the signed-in person at the foot,
 * leading to their account.
 */
export function Drawer() {
  const open = useDrawer((s) => s.open);
  const current = viewForPath(usePathname());
  const asideRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const restoreChrome = inertAppChrome();
    focusFirst(asideRef.current, { skip: ".drawer-close" });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeDrawer(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      restoreChrome();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <div className={`drawer-root${open ? "" : " hidden"}`}>
      <div className="drawer-backdrop" onClick={closeDrawer} />
      <div className="drawer-frame">
        <aside ref={asideRef} className="drawer" role="dialog" aria-modal="true" aria-label={t("Menu")}>
          <div className="drawer-top">
            <header className="drawer-head">
              <span className="ds-inline-sm">
                <span className="drawer-mark"><MsIcon name="camera" /></span>
                <span className="t-title-md c-on-surface">PhotoEYE</span>
              </span>
              <button type="button" className="ds-btn ds-btn-secondary ds-btn-icon drawer-close" aria-label={t("Close")} onClick={closeDrawer}>
                <MsIcon name="close" />
              </button>
            </header>

            {/* Moved here from the top bar, which carries only what each screen needs. */}
            <nav className="drawer-section" aria-label={t("Actions")}>
              <span className="drawer-section-label t-label-sm t-caps c-variant">{t("Actions")}</span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                className="visually-hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (files.length) void addPhotosToAlbum(files);
                }}
              />
              <DrawerRow
                icon="add-photo-alternate"
                accent
                label={t("Add to Reference Album")}
                onClick={() => {
                  fileRef.current?.click();
                  closeDrawer();
                }}
              />
              <DrawerRow
                icon="star"
                accent
                label={t("Leave Feedback")}
                track="feedback.open:menu"
                onClick={() => {
                  closeDrawer();
                  openReview();
                }}
              />
            </nav>

            <nav className="drawer-section" aria-label={t("Workspace")}>
              <span className="drawer-section-label t-label-sm t-caps c-variant">{t("Workspace")}</span>
              {ITEMS.map(({ view, icon, label }) => (
                <Link
                  key={view}
                  href={ROUTES[view]}
                  className={`drawer-row${current === view ? " active" : ""}`}
                  aria-current={current === view ? "page" : undefined}
                  onClick={closeDrawer}
                >
                  <RowBody icon={icon} label={label()} />
                </Link>
              ))}
            </nav>
          </div>

          {accountsEnabled() && <AccountRow />}
        </aside>
      </div>
    </div>
  );
}

/** An icon (amber for actions), the label, and a chevron. */
function RowBody({ icon, label, accent = false }: { icon: SymbolName; label: string; accent?: boolean }) {
  return (
    <>
      <span className="drawer-row-lead">
        <MsIcon name={icon} className={accent ? "c-secondary" : "c-variant"} />
        <span className="t-label-lg c-on-surface">{label}</span>
      </span>
      <MsIcon name="chevron-right" className="drawer-row-chevron c-variant" />
    </>
  );
}

function DrawerRow({ icon, label, accent, track, onClick }: { icon: SymbolName; label: string; accent?: boolean; track?: string; onClick: () => void }) {
  return (
    <button type="button" className="drawer-row" data-track={track} onClick={onClick}>
      <RowBody icon={icon} label={label} accent={accent} />
    </button>
  );
}

/** The signed-in person, leading to Settings, where the account card is. */
function AccountRow() {
  const user = useAccount((s) => s.user);
  const name = user?.name || t("Account");
  return (
    <Link href={ROUTES.settings} className="drawer-account" onClick={closeDrawer}>
      <span className="ds-inline-sm drawer-account-who">
        <span className="drawer-account-initials t-label-lg" aria-hidden="true">{initialsOf(name)}</span>
        <span className="ds-col ds-gap-0 drawer-account-names">
          <span className="t-label-lg c-on-surface">{name}</span>
          {user?.email && <span className="t-body-sm c-variant">{user.email}</span>}
        </span>
      </span>
      <span className="drawer-account-more" aria-hidden="true"><MsIcon name="more-vert" /></span>
    </Link>
  );
}
