// The group review's readings. Measured from the room, never asserted:
// "duration" is the span between the first and last shot shared, "photos" is
// how many were shared, "partners" is who shared them, and the stars are
// what members gave each photo.

import { t } from "@/lib/i18n/core";
import type { CritiqueTag, RoomLikes, RoomPhoto, RoomRating, RoomSnapshot } from "@/lib/rooms/protocol";

/** A critique tag in this person's language. Notes store the canonical key. */
export function critiqueTagLabel(tag: CritiqueTag): string {
  const labels: Record<CritiqueTag, string> = {
    "#RuleOfThirds": t("#RuleOfThirds"),
    "#LeadingLines": t("#LeadingLines"),
    "#LowAngle": t("#LowAngle"),
    "#RimLight": t("#RimLight"),
    "#AvailableLight": t("#AvailableLight"),
    "#Backlit": t("#Backlit"),
    "#NegativeSpace": t("#NegativeSpace"),
    "#Geometry": t("#Geometry"),
  };
  return labels[tag] ?? tag;
}

/** Someone's name in the room, or a stand-in if the server didn't say. */
export function personName(room: Pick<RoomSnapshot, "people">, userId: string): string {
  return room.people[userId]?.name || t("Someone");
}

/** Two letters for an avatar: first and last name's initials, or a one-word name's first two. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}

/** Lens, aperture and shutter speed, e.g. "35mm · ƒ/2 · 1/500s", or "" when the file had none. */
export function settingsOf(photo: RoomPhoto): string {
  const e = photo.exif;
  return [e?.focalLength, e?.aperture?.replace("f/", "ƒ/"), e?.shutter].filter(Boolean).join(" · ");
}


const NO_LIKES: RoomLikes = { count: 0, mine: false };

/** A photo's hearts. Rooms cached before likes existed have none. */
export const likesOf = (photo: RoomPhoto): RoomLikes => photo.likes ?? NO_LIKES;

export type PhotoSort = "new" | "top";

const NO_RATING: RoomRating = { average: 0, count: 0, mine: null };

/** A photo's stars. Rooms cached before ratings existed have none on their photos. */
export const ratingOf = (photo: RoomPhoto): RoomRating => photo.rating ?? NO_RATING;

/** Newest first, or the best average first (more ratings, then newer, break ties). */
export function sortPhotos(photos: readonly RoomPhoto[], sort: PhotoSort): RoomPhoto[] {
  const newest = [...photos].reverse();
  if (sort === "new") return newest;
  return newest.sort((a, b) => {
    const ra = ratingOf(a);
    const rb = ratingOf(b);
    return rb.average - ra.average || rb.count - ra.count;
  });
}
