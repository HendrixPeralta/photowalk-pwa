// Opening a stored photo on the Analysis screen from anywhere else (a walk's
// frame, a room photo, an album reference).

import { navigate } from "@/lib/nav";
import { track } from "@/lib/usage";
import { analyzeStored, type StoredPhoto } from "./session";

export function openAnalysis(photo: StoredPhoto, from: "album" | "room" | "walk"): void {
  track("analysis.photo", from);
  void analyzeStored(photo);
  navigate("analyze");
}
