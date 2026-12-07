import type { WindowFailedWhile } from "@fungi.computer/nacre/window-manager";
import { describeAppError } from "@fungi.computer/agar/errors";

/** What a failed window's card says, and whether the App may have run. */
export type WindowFailureCopy = Readonly<{
  title: string;
  message: string;
  /** The App was running, so a request may have finished unseen. */
  duringCall: boolean;
}>;

/**
 * A failure while the App was running keeps the generic caution: a request
 * may have finished unseen. A failure while it opened ran nothing, so the card
 * names the cause alone. The window's phase decides, never the error's code.
 * The overrides apply only when the host stated no reason of its own.
 */
export function windowFailureCopy(
  error: Error | undefined,
  failedWhile: WindowFailedWhile | undefined,
  appTitle: string,
): WindowFailureCopy {
  const described = describeAppError(error, {
    CAPABILITY_DENIED: {
      title: "Access needed",
      message: `${appTitle} doesn't have access to open here.`,
    },
    DISCONNECTED: {
      title: "This App lost its connection",
      message: `${appTitle} stopped answering.`,
    },
  });
  return {
    title: described.title,
    message: described.message,
    duringCall: failedWhile === "running",
  };
}
