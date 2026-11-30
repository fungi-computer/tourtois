import type { ChatPlacement } from "../window-session.js";

export type ChatItem = Readonly<{ surfaceId: string; gillId: string }>;

export type ChatPresentation = Readonly<{
  floating: boolean;
  pending: boolean;
}>;
const tile: ChatPresentation = { floating: false, pending: false };
const pending: ChatPresentation = { floating: false, pending: true };
const floats: ChatPresentation = { floating: true, pending: false };

/**
 * How the desktop's lone chat is drawn: floating above the windows, as a tile,
 * or not yet (`pending`) because the member's stored placement or the shell's
 * layer is not known. A pending chat draws neither, so a pinned member's
 * reload never mounts a floating frame that the tile then replaces.
 *
 * Only Grove's chat floats: the item must be the chat Gill of the surface that
 * holds the inbox role, as the first dashboard's chat is. Another App's widget
 * named `chat` stays a tile and gets no shell-drawn chrome.
 */
export function chatPresentation({
  item,
  editing,
  phone,
  inboxSurfaceId,
  placement,
  root,
}: {
  /** The desktop's only widget, if it has just one. */
  item: ChatItem | undefined;
  editing: boolean;
  phone: boolean;
  inboxSurfaceId: string | null | undefined;
  placement: ChatPlacement | undefined;
  /** The shell's layer above windows: `undefined` where the chat never floats. */
  root: HTMLElement | null | undefined;
}): ChatPresentation {
  const candidate =
    item !== undefined &&
    !editing &&
    root !== undefined &&
    item.gillId === "chat" &&
    inboxSurfaceId !== undefined &&
    inboxSurfaceId !== null &&
    item.surfaceId === inboxSurfaceId;
  if (!candidate) return tile;
  if (placement === undefined) return pending;
  if (!phone && placement !== "floating") return tile;
  // Floating needs the shell's layer; until it exists, draw nothing.
  return root === null ? pending : floats;
}
