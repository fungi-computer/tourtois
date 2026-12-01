export type ChatItem = Readonly<{ surfaceId: string; gillId: string }>;

export type ChatPresentation = Readonly<{
  /** The chat is an ordinary window (floating or tiled), drawn by `ChatPane`. */
  window: boolean;
  /** The member's stored chat window is not known yet: draw neither. */
  pending: boolean;
}>;
const asTile: ChatPresentation = { window: false, pending: false };
const asPending: ChatPresentation = { window: false, pending: true };
const asWindow: ChatPresentation = { window: true, pending: false };

/**
 * How the desktop's chat is drawn: as a window, as a tile while the desktop
 * is being arranged (or on a host that floats nothing), or not yet (`pending`)
 * because the member's stored chat window is not known. A pending chat draws
 * neither, so a reload never mounts a frame that is then replaced.
 *
 * Only Grove's chat is a window: the item must be the chat Gill of the surface
 * that holds the inbox role, as the first dashboard's chat is. Another App's
 * widget named `chat` stays a tile and gets no shell-drawn chrome.
 */
export function chatPresentation({
  item,
  editing,
  inboxSurfaceId,
  known,
  floats,
}: {
  /** The desktop's chat widget, if it has one, whatever else is placed. */
  item: ChatItem | undefined;
  editing: boolean;
  inboxSurfaceId: string | null | undefined;
  /** The member's stored chat window has been read. */
  known: boolean;
  /** This host draws the chat as a window; absent or false, it stays a tile. */
  floats: boolean | undefined;
}): ChatPresentation {
  const candidate =
    item !== undefined &&
    !editing &&
    floats === true &&
    item.gillId === "chat" &&
    inboxSurfaceId !== undefined &&
    inboxSurfaceId !== null &&
    item.surfaceId === inboxSurfaceId;
  if (!candidate) return asTile;
  return known ? asWindow : asPending;
}
