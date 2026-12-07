import { VisuallyHidden } from "@fungi.computer/caps/components/visually-hidden";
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
  const label = opening === 1 ? "1 App" : `${String(opening)} Apps`;
  return (
    <VisuallyHidden role="status">
      {opening === 0 ? "" : `Opening ${label}…`}
    </VisuallyHidden>
  );
}
