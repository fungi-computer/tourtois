import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import {
  FADE_MS,
  SLOW_AFTER_MS,
  useShowAfter,
} from "@fungi.computer/caps/lib/show-after";
import { useEffect, useState } from "react";
import { RowsSkeleton } from "./desktop/desktop-skeleton.js";

/**
 * A window's body while its App opens: a page heading and rows, where an App's
 * own first content goes, so the App's skeleton takes over in the same place.
 * It fades out while the App fades in. A quick opening shows nothing, and only
 * a wait that is really long says what it waits for.
 */
export function OpeningRow({
  message,
  opening,
}: {
  message: string;
  opening: boolean;
}) {
  const shown = useShowAfter(opening, { minMs: 0 });
  const [mounted, setMounted] = useState(opening);
  useEffect(() => {
    if (opening) {
      setMounted(true);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, FADE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [opening]);
  if (!opening && !mounted) return null;
  return (
    <div
      className="tourtois-app-loading"
      aria-hidden="true"
      data-shown={opening && shown ? "" : undefined}
    >
      <Skeleton className="tourtois-skeleton-title" />
      <RowsSkeleton />
      {opening ? (
        <LoadingState
          message={message}
          framed={false}
          size="sm"
          delayMs={SLOW_AFTER_MS}
          slowAfterMs={Infinity}
        />
      ) : null}
    </div>
  );
}
