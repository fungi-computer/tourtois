import type { FocusRequest } from "./window-session.js";

/** How long a click or key still counts as the person acting, as browsers do. */
const activationMs = 5_000;

/** The window a person last asked for, and the Apps still loading just then. */
export type WindowRequest = NonNullable<FocusRequest> &
  Readonly<{ at: number; loading: ReadonlySet<string> }>;

/**
 * Whether a person put the keyboard into this App, or the App took it for
 * itself. Only a person brings a window forward: an App that focuses its own
 * field once it has loaded must not cover the window they asked for meanwhile.
 *
 * A click inside an App's frame is invisible here except as activation, which
 * the request itself also leaves for a moment. An App that was still loading
 * at the request is therefore not believed until that moment has passed, and
 * then only where the person can have pressed (`reachable`) or in the window
 * already in front: a slow App may finish while the person clicks in the window
 * that covers it.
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
  if (!request.loading.has(windowId)) return true;
  return now - request.at > activationMs && (reachable || inFront);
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
