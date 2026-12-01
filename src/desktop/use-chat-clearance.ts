import { useEffect, type RefObject } from "react";

/** The layout-relative line below which the floating chat panel is clear. */
const chatClearVar = "--tourtois-chat-clear";

/**
 * Keeps the floating chat panel's top clear of the title bars of the windows
 * under its column. The shell draws windows in script (a floating window's
 * place is a style value), so no stylesheet knows where a title bar is, and a
 * coarse pointer's bar is taller than a fine one's. This reads the real bars.
 * One measurement, owned by the workbench, runs when the layout, the panel or
 * a title bar changes size, and when a window moves or is added or removed.
 * It sets one custom property on the layout, which CSS applies only while it
 * is set; with no window under the column the panel keeps its default top.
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
      // Slide below each bar the panel would cover, until none is left.
      let top = column.top;
      for (let moved = true; moved;) {
        moved = false;
        for (const bar of bars) {
          if (bar.bottom > top && bar.top < top + column.height) {
            top = bar.bottom;
            moved = true;
          }
        }
      }
      if (top === column.top) return;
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
