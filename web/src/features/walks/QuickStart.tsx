"use client";

import { useState } from "react";
import { FabMenu, type FabOption } from "@/components/FabMenu";
import type { SymbolName } from "@/components/icons/symbols";
import { createRoom } from "@/features/partners/rooms";
import { GroupWalkRoomModal, JoinRoomModal } from "@/features/partners/WalkPartnersCard";
import { t } from "@/lib/i18n/core";
import { navigate } from "@/lib/nav";
import { roomsEnabled } from "@/lib/roomsApi";
import { modeTitle } from "@/lib/walk";
import type { WalkMode } from "@/state/types";
import { openModal, showToast } from "@/state/ui";
import { launchWalk, setMode } from "./actions";

/** The two walk modes, as the + menu and the Live screen offer them. Challenge first: it's the one with the most to it. */
export const WALK_MODES: { mode: WalkMode; icon: SymbolName; hint: string }[] = [
  { mode: "guided", icon: "timer", hint: "Timed prompt walk" },
  { mode: "casual", icon: "directions-walk", hint: "Open-ended solo walk" },
];

/**
 * The floating + button, shown while no walk is open. Tapping it offers the
 * two walk modes and a group walk, then (in a darker band) a room for your
 * walk partners, made or joined; picking a mode opens that walk's brief, and
 * Group Walk asks which room first.
 */
export function QuickStart() {
  const [busy, setBusy] = useState(false);

  function start(mode: WalkMode, close: () => void) {
    close();
    setMode(mode);
    launchWalk();
  }

  async function room(close: () => void) {
    if (busy) return;
    setBusy(true);
    const problem = await createRoom();
    setBusy(false);
    if (problem) { showToast(problem); return; }
    close();
    navigate("share");
  }

  const options: FabOption[] = [
    ...WALK_MODES.map(({ mode, icon, hint }) => ({ key: mode, icon, label: modeTitle(mode), hint: t(hint), onSelect: (close: () => void) => start(mode, close) })),
    ...(roomsEnabled()
      ? [
          // A Challenge Walk for a room: asks which one first.
          { key: "group", icon: "groups" as const, label: t("Group Walk"), hint: t("Walk together in a room"), onSelect: (close: () => void) => { close(); openModal(<GroupWalkRoomModal />, { bare: true }); } },
          { key: "create-room", icon: "share" as const, label: t("Create Room"), hint: t("Host a new room code"), group: "aside" as const, disabled: busy, onSelect: (close: () => void) => void room(close) },
          { key: "join-room", icon: "person-add" as const, label: t("Join Room"), hint: t("Enter an existing code"), group: "aside" as const, onSelect: (close: () => void) => { close(); openModal(<JoinRoomModal />, { bare: true }); } },
        ]
      : []),
  ];

  return <FabMenu label={t("Start Photo Walk")} title={t("Quick Start")} track="walks.start-menu" options={options} />;
}
