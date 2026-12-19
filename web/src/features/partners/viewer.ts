// The room photo open full screen on the room page, and what's being drawn
// on it. Shared by the viewer (the photo, its thread), the top bar (back,
// who posted it, take it down) and the dock (the feedback box), which all
// render in different parts of the shell.

import { create } from "zustand";
import type { Stroke } from "./markup";

interface Viewer {
  photoId: string | null;
  /** Pen on: touches on the photo draw instead of scrolling or liking. */
  drawing: boolean;
  strokes: Stroke[];
  /** The full photo once loaded, for posting a marked-up copy. */
  image: HTMLImageElement | null;
}

const CLOSED: Viewer = { photoId: null, drawing: false, strokes: [], image: null };

export const useRoomViewer = create<Viewer>(() => CLOSED);

/** The design's single pen colour: the amber the redesign uses for highlights. */
export const PEN = "#f59e0b";

/** Opens a photo, with a history entry so the phone's Back closes it rather than the room. */
export function openRoomPhoto(photoId: string): void {
  useRoomViewer.setState({ ...CLOSED, photoId });
  window.history.pushState({ ...window.history.state, roomPhoto: photoId }, "");
}

/** Closes the photo the way it was opened: back through its history entry. */
export function closeRoomPhoto(): void {
  if (window.history.state?.roomPhoto) window.history.back();
  else useRoomViewer.setState(CLOSED);
}

/** Forgets the photo without touching history (leaving the room, the photo taken down). */
export function resetRoomViewer(): void {
  useRoomViewer.setState(CLOSED);
}

/** While the room page shows: Back past the photo's entry closes it. Returns the cleanup. */
export function listenForViewerBack(): () => void {
  const onPop = () => {
    if (!window.history.state?.roomPhoto) useRoomViewer.setState(CLOSED);
  };
  window.addEventListener("popstate", onPop);
  return () => window.removeEventListener("popstate", onPop);
}
