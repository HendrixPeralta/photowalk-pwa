// The shape of everything PhotoEYE saves. It mirrors the old app's `state`
// object field for field, so the logic ports 1:1.

import type { ColorName } from "@/lib/color";
import type { Exif } from "@/lib/exif";
import type { ApertureBucket, FocalBucket } from "@/lib/util";

export type GoalPeriod = "week" | "month" | "year";
export type WalkMode = "casual" | "guided";

export type OverlayType = "none" | "thirds" | "golden" | "golden-triangles" | "spiral-section" | "golden-spiral";

export interface Overlay {
  type: OverlayType;
  /** Mirrors the triangle guide (Golden into Harmonious Triangles). */
  flip: boolean;
  /** Quarter-turns applied to the spiral guides, 0 to 3. */
  rotation: number;
}

/** An hour target for one specific theme. */
export interface ThemeGoal {
  id: string;
  themeId: string;
  hours: number;
  period: GoalPeriod;
}

export interface Profile {
  streak: number;
  longestStreak: number;
  /** Date.toDateString() of the last finished walk. */
  lastWalkDate: string | null;
  walksCompleted: number;
  photosAnalyzed: number;
  /** Hour target per period, all shown at once. */
  goals: Record<GoalPeriod, number>;
  /** Which goal the editable Home goal bar is currently showing. */
  goalPeriod: GoalPeriod;
  themeGoals: ThemeGoal[];
  guidedDurationMin: number;
  milestonesSeen: string[];
}

export type AspectLabel = "Landscape" | "Portrait" | "Square";
export type BrightnessLabel = "Bright" | "Dark" | "Balanced";

/** A saved reference photo. Labels are stored in English (filters match on them). */
export interface AlbumItem {
  id: string;
  imageId: string;
  width: number;
  height: number;
  aspectLabel: AspectLabel;
  brightnessLabel: BrightnessLabel;
  colorName: ColorName;
  /** Up to five hex colors, dominant first. */
  colors: string[];
  tags: string[];
  overlay: Overlay | null;
  themeId: string | null;
  exif: Exif | null;
  focalLabel: FocalBucket | null;
  apertureLabel: ApertureBucket | null;
  hasLocation: boolean;
  savedAt: number;
  /** Set on the bundled starter photos, so they can be removed as a set. */
  seeded?: boolean;
  seedName?: string;
  /** Study-checklist answers. */
  notes?: { q: string; a: string }[] | null;
  /** The person's own note on the photo, edited from the Album. */
  note?: string | null;
  /** Who took the photo, when it was saved from someone else's shot in a room. */
  author?: PhotoAuthor | null;
}

/** A room member whose photo was saved to the Album: their name and Google photo. */
export interface PhotoAuthor {
  name: string;
  image: string | null;
}

/** A GPS reading. */
export interface Fix {
  lat: number;
  lon: number;
  accuracy: number;
  at: number;
}

export type NudgeId = "half" | "wrap" | "end";

export interface Nudge {
  id: NudgeId;
  /** Epoch ms when it is due. */
  at: number;
  fired: boolean;
}

/** One photo logged during a walk from the Live Walk screen. */
export interface Frame {
  id: string;
  imageId: string;
  index: number;
  at: number;
  label: string;
  /** Display line such as "f/2.8 · 1/250s · ISO 400". */
  exposure: string;
  exif: Exif | null;
  fix: Fix | null;
  /** Where this photo was sent: room codes, or "album" for the Reference Album. */
  sentTo?: string[];
}

export interface ActiveWalk {
  mode: WalkMode;
  themeId: string;
  /** Null while the walk is still on its brief, before shooting starts. */
  startedAt: number | null;
  /** Guided walks only. */
  durationMin: number | null;
  challengesChecked: boolean[];
  /**
   * Which of the theme's mini-challenges this walk got, as indexes into its
   * list, in step with challengesChecked. Missing on walks saved before
   * themes had more than three: those use the first ones.
   */
  challengePicks?: number[];
  nudges: Nudge[];
  pausedAt: number | null;
  frames?: Frame[];
  /** Set when the walk is a room's group walk. */
  group?: WalkGroup;
}

/**
 * A walk that is a room's group walk: everyone in it has the same theme,
 * mini-challenges and clock, and their ticks show in the room.
 */
export interface WalkGroup {
  /** The room's code. */
  code: string;
  /** The server's id for it. Null on the starter's brief, before shooting starts. */
  walkId: string | null;
  /** Whether I started it (finishing early then closes it to newcomers). */
  starter: boolean;
  /**
   * When I joined. The clock runs from the group's start, so someone joining
   * late banks hours from here instead.
   */
  joinedAt: number | null;
  /** The starter's custom theme, carried with the walk when it isn't one of mine. */
  theme?: CustomTheme;
}

export interface WalkRecord {
  id: string;
  themeId: string;
  mode: WalkMode;
  durationMin: number | null;
  hours: number;
  challengesDone: number;
  challengeCount: number;
  endedAt: number;
  tipDismissed?: boolean;
}

/** A treat priced in shooting hours, counted from when it was created. */
export interface Reward {
  id: string;
  title: string;
  targetHours: number;
  /** Lifetime hours when the reward was set; only hours after this count. */
  baselineHours: number;
  createdAt: number;
  claimedAt: number | null;
  notified: boolean;
}

export interface CustomTheme {
  id: string;
  title: string;
  brief: string;
  concepts: string[];
  challenges: string[];
  /** Set on a copy added from the Theme Market: which entry, and who made it. */
  market?: { id: string; author: string };
}

export interface Reminder {
  enabled: boolean;
  /** "HH:MM", local time. */
  time: string;
  /** 0 = Sunday. */
  days: number[];
}

export interface AppData {
  profile: Profile;
  album: AlbumItem[];
  /** The Walk Partners room this device is in. The room itself lives on the server. */
  currentRoom: string | null;
  activeWalk: ActiveWalk | null;
  /** The most recent finished walk; the Analysis tab pins its theme tips for a day. */
  lastWalk: WalkRecord | null;
  /** Newest first, capped at WALK_HISTORY_LIMIT. */
  walkHistory: WalkRecord[];
  /** Hours shooting, keyed by local date "YYYY-MM-DD". */
  activityLog: Record<string, number>;
  /** Frames logged on the Live Walk screen, keyed by local date. */
  frameLog: Record<string, number>;
  rewards: Reward[];
  customThemes: CustomTheme[];
  /** Set only by the demo fixture. Its presence keeps demo mode on across reloads. */
  demoMode: { seed: number; seededAt: number } | null;
  /** Set once when a new profile is given its starting history. */
  seededHistory: { seed: number; days: number; seededAt: number } | null;
  /** Set once when a new profile is handed the bundled starter album. */
  seededAlbum: { count: number; seededAt: number } | null;
  reminder: Reminder;
}
