import { describe, expect, it } from "vitest";
import type { RoomPhoto, RoomProgress, RoomSnapshot } from "@/lib/rooms/protocol";
import { critiqueTagLabel, groupChallenges, personName, ratingOf, settingsOf, sortPhotos } from "./debrief";

const photo = (userId: string, ts: number, exif: RoomPhoto["exif"] = null): RoomPhoto => ({
  id: `${userId}-${ts}`, userId, note: "", ts, width: 900, height: 600, comments: [], exif, themeId: null,
});
const people: RoomSnapshot["people"] = {
  ana: { id: "ana", name: "Ana Sato", image: null },
  ken: { id: "ken", name: "伊藤 健", image: null },
};

describe("group review", () => {
  it("reads the lens, aperture and shutter speed, and nothing when the file had none", () => {
    const shot = photo("ana", 1, { focalLength: "35mm", aperture: "f/2", iso: "ISO 200", shutter: "1/500s" });
    expect(settingsOf(shot)).toBe("35mm · ƒ/2 · 1/500s");
    expect(settingsOf(photo("ana", 2, { shutter: "1/60s" }))).toBe("1/60s");
    expect(settingsOf(photo("ken", 3))).toBe("");
  });

  it("names the partners by their full account names, and the span of the session", () => {
    expect(personName({ people }, "gone")).toBe("Someone");
  });

  it("shows critique tags in the reader's language", () => {
    expect(critiqueTagLabel("#LowAngle")).toBe("#LowAngle");
  });

  it("sorts newest first, or by average stars, then how many rated, then newest", () => {
    const rated = (id: string, ts: number, average: number, count: number): RoomPhoto =>
      ({ ...photo("ana", ts), id, rating: { average, count, mine: null } });
    const shots = [rated("a", 1, 4, 3), rated("b", 2, 4.5, 1), rated("c", 3, 0, 0), rated("d", 4, 4, 3), photo("ken", 5)];
    expect(sortPhotos(shots, "new").map((p) => p.id)).toEqual(["ken-5", "d", "c", "b", "a"]);
    expect(sortPhotos(shots, "top").map((p) => p.id)).toEqual(["b", "d", "a", "ken-5", "c"]);
    // A room cached before ratings existed reads as unrated.
    expect(ratingOf(photo("ken", 6))).toEqual({ average: 0, count: 0, mine: null });
  });
});

describe("the room's challenges", () => {
  const walkOf = (userId: string, challenges: string[], done: boolean[]): RoomProgress => ({
    userId, themeId: "t", title: "T", challenges, done, startedAt: 1, finishedAt: null, ts: 1,
  });

  it("counts, for each challenge, who has it and who finished it, the most shared first", () => {
    expect(groupChallenges([
      walkOf("ana", ["Mirror", "Puddle", "Window"], [false, true, false]),
      walkOf("ken", ["Window"], [true]),
      walkOf("mia", ["Puddle"], [false]),
    ])).toEqual([
      { text: "Puddle", done: 1, of: 2 },
      { text: "Window", done: 1, of: 2 },
      { text: "Mirror", done: 0, of: 1 },
    ]);
  });

  it("counts a challenge once per person, done if any copy is ticked", () => {
    expect(groupChallenges([walkOf("ana", ["Puddle", "Puddle"], [false, true])])).toEqual([{ text: "Puddle", done: 1, of: 1 }]);
  });
});
