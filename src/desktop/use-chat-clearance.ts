import { useEffect, type RefObject } from "react";

/** The layout-relative line below which the floating chat panel is clear. */
const chatClearVar = "--tourtois-chat-clear";

/**
 * The least height the panel keeps, in pixels: its header, the composer and a
 * few lines of reply. A title bar so low that clearing it would leave less is
 * the person's own placing of that window, and the chat they can type into
 * wins over keeping that bar uncovered.
 */
export const minPanelHeight = 240;

/**
 * Where the panel should start: below every title bar it would cover, sliding
 * down until none is left, or null where it covers none. A bar whose bottom is
 * past `floor` is not cleared, so the panel never shrinks below its least height.
 */
export function clearedTop(
  column: Readonly<{ top: number; bottom: number }>,
  bars: readonly Readonly<{ top: number; bottom: number }>[],
  floor: number,
): number | null {
  const height = column.bottom - column.top;
  const reachable = bars.filter((bar) => bar.bottom <= floor);
  let top = column.top;
  for (let moved = true; moved;) {
    moved = false;
    for (const bar of reachable) {
      if (bar.bottom > top && bar.top < top + height) {
        top = bar.bottom;
        moved = true;
      }
    }
  }
  return top === column.top ? null : top;
}

/**
 * Keeps the floating chat panel's top clear of the title bars of the windows
 * under its column. The shell draws windows in script (a floating window's
 * place is a style value), so no stylesheet knows where a title bar is, and a
 * coarse pointer's bar is taller than a fine one's. This reads the real bars.
 * One measurement, owned by the workbench, runs when the layout, the panel or
 * a title bar changes size, and when a window moves or is added or removed.
 * It sets one custom property on the layout, which CSS applies only while it
 * is set; with no window under the column the panel keeps its default top. A
 * title bar below the panel's floor (see minPanelHeight) is not cleared.
 */
export function useChatClearance(
  layoutRef: RefObject<HTMLElement | null>,
  windowsRef: RefObject<HTMLElement | null>,
  /** Changes when the set of windows does, so the observers re-arm. */
  windowKey: string,
) {
  useEffect(() => {
    const layout = layoutRef.current;
    const windows = windowsRef.current;
    if (!layout || !windows) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      layout.style.removeProperty(chatClearVar);
      const panel = layout.querySelector<HTMLElement>(
        "[data-floating-chat]:not([data-sheet]) .tourtois-floating-chat-panel",
      );
      const column = panel?.getBoundingClientRect();
      if (!column || column.height === 0) return;
      // The panel stretches to the layout's bottom margin; its floor is that
      // edge less the least height it keeps.
      const floor =
        (panel?.parentElement?.getBoundingClientRect().bottom ??
          column.bottom) - minPanelHeight;
      const bars = [
        ...windows.querySelectorAll<HTMLElement>(
          "[data-window-id]:not([hidden]) .caps-window-header",
        ),
      ]
        .map((bar) => bar.getBoundingClientRect())
        .filter(
          (bar) =>
            bar.height > 0 &&
            bar.left < column.right &&
            bar.right > column.left,
        );
      const top = clearedTop(column, bars, floor);
      if (top === null) return;
      layout.style.setProperty(
        chatClearVar,
        `${String(top - layout.getBoundingClientRect().top)}px`,
      );
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(layout);
    for (const element of layout.querySelectorAll(
      "[data-floating-chat] .tourtois-floating-chat-panel, [data-window-id] .caps-window-header",
    ))
      resize.observe(element);
    // A floating window moves by its style, which is no resize.
    const moves = new MutationObserver(schedule);
    moves.observe(windows, {
      attributes: true,
      attributeFilter: ["style", "hidden"],
      childList: true,
      subtree: true,
    });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      moves.disconnect();
    };
  }, [layoutRef, windowsRef, windowKey]);
}
