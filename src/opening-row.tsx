import { Loader } from "@fungi.computer/caps/components/loader";
import {
  STATUS_DELAY_MS,
  useShowAfter,
} from "@fungi.computer/caps/lib/show-after";

/**
 * Says what a window is waiting for, but only after a second, and floating
 * over the top of the still-empty App slot: it takes no room, so nothing in
 * the window moves when it appears or leaves.
 */
export function OpeningRow({ message }: { message: string }) {
  const shown = useShowAfter(true, { delayMs: STATUS_DELAY_MS });
  return (
    <div className="tourtois-app-loading" aria-hidden="true">
      <div
        className="tourtois-app-loading-row"
        data-shown={shown ? "" : undefined}
      >
        <Loader decorative variant="line" size="sm" />
        <span>{message}</span>
      </div>
    </div>
  );
}
