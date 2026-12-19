"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MsIcon } from "@/components/icons/MsIcon";
import type { SymbolName } from "@/components/icons/symbols";
import { goLive } from "@/features/walks/actions";
import { t } from "@/lib/i18n/core";
import { ROUTES, viewForPath, type View } from "@/routes";
import { useAppStore } from "@/state/appStore";

const TABS: { view: View; icon: SymbolName; filled: SymbolName; label: () => string }[] = [
  { view: "walks", icon: "explore", filled: "explore-fill", label: () => t("Walks") },
  { view: "hud", icon: "photo-camera", filled: "photo-camera-fill", label: () => t("Live Walk") },
  { view: "analyze", icon: "grid-view", filled: "grid-view-fill", label: () => t("Analysis") },
  { view: "album", icon: "photo-library", filled: "photo-library-fill", label: () => t("Album") },
];

/** The four tabs; the one showing is filled in on a raised tile. */
export function BottomNav() {
  // A room belongs to Live Walk, so its tab stays lit there.
  const screen = viewForPath(usePathname());
  const current = screen === "share" ? "hud" : screen;
  const walking = useAppStore((s) => Boolean(s.activeWalk?.startedAt));

  return (
    <nav className="bottom-nav" aria-label={t("Main navigation")} data-app-chrome>
      {TABS.map(({ view, icon, filled, label }) => (
        <Link
          key={view}
          href={ROUTES[view]}
          className={`nav-btn${current === view ? " active" : ""}`}
          aria-current={current === view ? "page" : undefined}
          onClick={view === "hud" ? () => goLive(screen === "hud") : undefined}
        >
          <MsIcon name={current === view ? filled : icon} />
          {view === "hud" && walking && <span className="nav-live" aria-hidden="true" />}
          <span>{label()}</span>
        </Link>
      ))}
    </nav>
  );
}
