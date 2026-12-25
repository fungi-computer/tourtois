import { toast } from "@fungi.computer/caps/components/toaster";
import { failureMessage } from "@fungi.computer/agar/errors";

/** The one Toaster mount the shell's other toasts use until their callers move to notices. */
export const WORKBENCH_NOTICES = "workbench-notices";
/** The mount for a toast that stays until the person answers it. */
export const WORKBENCH_STANDING = "workbench-standing";

/** A shell menu action that failed is told once, with its cause. */
export function showShellFailure(what: string, cause: unknown): void {
  console.error(what, cause);
  toast.error(`${failureMessage(what, cause)} Try again.`, {
    toasterId: WORKBENCH_NOTICES,
  });
}
