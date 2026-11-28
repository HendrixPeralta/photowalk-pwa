"use client";

import { useEffect, useState } from "react";
import { imageUrl, thumbUrl } from "@/lib/db";

function useStoredUrl(imageId: string | null | undefined, load: (id: string) => Promise<string | null>): string | null | undefined {
  const [loaded, setLoaded] = useState<{ id: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!imageId) return;
    let live = true;
    load(imageId).then((url) => { if (live) setLoaded({ id: imageId, url }); });
    return () => { live = false; };
  }, [imageId, load]);

  if (!imageId) return null;
  return loaded && loaded.id === imageId ? loaded.url : undefined;
}

/**
 * An object URL for a photo stored in IndexedDB: undefined while it loads,
 * null if it isn't in storage. Full size: for the detail view and Analysis.
 */
export function useImageUrl(imageId: string | null | undefined): string | null | undefined {
  return useStoredUrl(imageId, imageUrl);
}

/** Like useImageUrl, but a small thumbnail for grids and tiles (the full image if there's none). */
export function useThumbUrl(imageId: string | null | undefined): string | null | undefined {
  return useStoredUrl(imageId, thumbUrl);
}
