import { useEffect, useState } from "react";

/** Nothing that resolves faster than this ever shows a skeleton. */
export const SKELETON_DELAY_MS = 150;

/**
 * True once `active` has held for `delayMs`, and false again as soon as it
 * ends. A fast read therefore never draws a skeleton at all.
 *
 * Stand-in until Caps ships `useShowAfter`; swap this call for that hook.
 */
export function useShowAfter(
  active: boolean,
  delayMs: number = SKELETON_DELAY_MS,
): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setShown(true);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [active, delayMs]);
  return active && shown;
}
