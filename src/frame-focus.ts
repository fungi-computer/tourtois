import type { FocusRequest } from "./window-session.js";

/** How long a click or key still counts as the person acting, as browsers do. */
const activationMs = 5_000;

/** The window a person last asked for, and the Apps still loading just then. */
export type WindowRequest = NonNullable<FocusRequest> &
  Readonly<{ at: number; opening: boolean; loading: ReadonlySet<string> }>;

/**
 * A person asks for a window. One that is still opening is asked for again once
 * it has opened, and that is the same request: an App that finished loading in
 * between stays one that was loading.
 */
export function askForWindow(
  windowId: string,
  windows: readonly Readonly<{ windowId: string; status: string }>[],
  previous: WindowRequest | null,
  now: number,
): WindowRequest {
  const loading = new Set(
    windows.filter((item) => item.status === "loading").map((i) => i.windowId),
  );
  if (previous?.windowId === windowId && previous.opening)
    for (const id of previous.loading) loading.add(id);
  const opened = windows.some((item) => item.windowId === windowId);
  return {
    windowId,
    at: now,
    opening: !opened || loading.has(windowId),
    loading,
  };
}

/**
 * Whether a person put the keyboard into this App, or the App took it for
 * itself. Only a person brings a window forward: an App that focuses its own
 * field once it has loaded must not cover the window they asked for meanwhile.
 *
 * A click inside an App's frame is invisible here except as activation, which
 * the request itself also leaves for a moment. Until that moment has passed, an
 * App is believed only where the person can have pressed (`reachable`) or in
 * the window already in front. An App that was still loading at the request is
 * not believed at all until then, and afterwards under the same condition: a
 * slow App may finish while the person clicks in the window that covers it.
 */
export function personFocused(
  windowId: string,
  request: WindowRequest | null,
  {
    activated,
    now,
    reachable,
    inFront,
  }: Readonly<{
    activated: boolean;
    now: number;
    reachable: boolean;
    inFront: boolean;
  }>,
): boolean {
  if (request === null || request.windowId === windowId) return true;
  if (!activated) return false;
  const settled = now - request.at > activationMs;
  const pressed = reachable || inFront;
  if (request.loading.has(windowId)) return settled && pressed;
  return settled || pressed;
}

/**
 * Whether a window is the one in use with none stacked over it. A float over
 * the tile in use is in front of nothing the person is doing, and a clicked
 * tile can be in use under a float. With nothing stacked no window covers
 * another.
 */
export function inUseInFront(
  windowId: string,
  stacking: readonly string[],
  windows: readonly Readonly<{ windowId: string; status: string }>[],
  active: string | null,
): boolean {
  if (windowId !== active) return false;
  const shown = new Set(
    windows.filter((i) => i.status !== "minimized").map((i) => i.windowId),
  );
  const top = [...stacking].reverse().find((id) => shown.has(id));
  return top === undefined || top === windowId;
}

const paneOf = (panes: HTMLElement | null, windowId: string) =>
  [...(panes?.querySelectorAll<HTMLElement>("[data-window-id]") ?? [])].find(
    (candidate) => candidate.dataset.windowId === windowId,
  );

/**
 * Whether the person can have pressed in a window's App just now: the pointer is
 * over it. A finger leaves no pointer behind, so a screen that takes touch
 * believes every window it shows.
 */
export function pressable(panes: HTMLElement | null, windowId: string) {
  const pane = paneOf(panes, windowId);
  if (pane === undefined || pane.hidden) return false;
  return (
    window.matchMedia("(any-pointer: coarse)").matches || pane.matches(":hover")
  );
}

/** Give the keyboard back to a window: its App when it has one, else its frame. */
export function returnKeyboard(panes: HTMLElement | null, windowId: string) {
  const pane = paneOf(panes, windowId);
  (pane?.querySelector("iframe") ?? pane)?.focus({ preventScroll: true });
}
