/** The desktop stays mounted; layout determines whether it can receive input. */
export type DesktopVisibility = "revealed" | "partial" | "covered";

export function desktopVisibility({
  hasVisibleWindows,
  hasTiledWindows,
  mode,
  zoomedId,
  phone,
}: {
  hasVisibleWindows: boolean;
  /** A window sits in the tiled arrangement; floated ones do not count. */
  hasTiledWindows: boolean;
  mode: "tiled" | "floating";
  zoomedId: string | null;
  phone: boolean;
}): DesktopVisibility {
  if (!hasVisibleWindows) return "revealed";
  if (zoomedId !== null || phone) return "covered";
  // Tiles cover the desktop; windows floated over an empty tiled arrangement
  // sit above its widgets, as they do in a floating layout.
  return mode === "tiled" && hasTiledWindows ? "covered" : "partial";
}
