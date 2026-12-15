import { LoadingState } from "@fungi.computer/caps/blocks/loading-state";
import { STATUS_DELAY_MS } from "@fungi.computer/caps/lib/show-after";

/** A delayed Caps formation centered over the still-empty App body. */
export function OpeningRow({ message }: { message: string }) {
  return (
    <div className="tourtois-app-loading" aria-hidden="true">
      <LoadingState
        message={message}
        framed={false}
        size="lg"
        variant="bloom"
        delayMs={STATUS_DELAY_MS}
        slowAfterMs={Infinity}
      />
    </div>
  );
}
