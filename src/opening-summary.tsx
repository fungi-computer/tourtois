import { VisuallyHidden } from "@fungi.computer/caps/components/visually-hidden";
import {
  STATUS_DELAY_MS,
  useShowAfter,
} from "@fungi.computer/caps/lib/show-after";
import type { AppWindowProjection } from "./app-windows.js";

/**
 * One summary for every window still opening, so a restore of many windows
 * is announced once rather than once per window. It empties when all are done.
 */
export function OpeningSummary({
  windows,
}: {
  windows: readonly Pick<AppWindowProjection, "status">[];
}) {
  const opening = windows.filter(
    (item) => item.status === "loading" || item.status === "getting-ready",
  ).length;
  // Clear the live region on completion so a new batch gets its own delay.
  const shown = useShowAfter(opening > 0, {
    delayMs: STATUS_DELAY_MS,
    minMs: 0,
  });
  const label = opening === 1 ? "1 App" : `${String(opening)} Apps`;
  return (
    <VisuallyHidden role="status">
      {!shown || opening === 0 ? "" : `Opening ${label}…`}
    </VisuallyHidden>
  );
}
