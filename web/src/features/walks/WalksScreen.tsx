"use client";

import { ActiveRoomSections } from "@/features/partners/WalkPartnersCard";
import { RewardBar } from "@/features/rewards/RewardBar";
import { useAppStore } from "@/state/appStore";
import { ActivityYear } from "./ActivityYear";
import { SunsetRow } from "./GoldenBadge";
import { QuickStart } from "./QuickStart";

/**
 * Walks & Activity: sunset, shooting activity, reward progress and the rooms
 * you're in, one column split by hairlines. The open walk's dock sits above
 * the tabs (WalkDock); with no walk open, the + starts one.
 */
export function WalksScreen() {
  // Only once Start shooting is tapped; a walk still on its brief isn't under way.
  const walking = useAppStore((s) => Boolean(s.activeWalk?.startedAt));

  return (
    <section className="view ds-main" data-view="walks">
      <SunsetRow />
      <ActivityYear />
      <RewardBar />
      <ActiveRoomSections />
      {!walking && <QuickStart />}
    </section>
  );
}
