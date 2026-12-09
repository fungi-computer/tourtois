import {
  createDesktopNotices,
  type NoticeInput,
  type NoticeSourceInfo,
} from "@fungi.computer/agar/notices";
import { legacyToastFor } from "@fungi.computer/agar/host-contract";
import { showNotice } from "@fungi.computer/caps/components/toaster";

/** The one Toaster mount an App's notice reaches in the Tourtois shell. */
export const WORKBENCH_NOTICES = "workbench-notices";

const desktopNotices = createDesktopNotices();

/** Close a window's door to the desktop when the window closes. */
export function releaseAppNotices(id: string): void {
  desktopNotices.app({ id, label: "" }).dispose();
}

/**
 * Draw one App notice that reaches the desktop. `app` is who the shell knows
 * the window to be; an App's own words never name it. A success or info notice over the App's rate to
 * the desktop is left to its own list.
 */
export function showAppToast(app: NoticeSourceInfo, notice: NoticeInput): void {
  const live = desktopNotices.app(app).report(notice);
  if (live === undefined) return;
  showNotice(legacyToastFor(live, live.sourceLabel), WORKBENCH_NOTICES);
}
