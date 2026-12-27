import { useEffect, useRef } from "react";
import { toast } from "@fungi.computer/caps/components/toaster";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import { WORKBENCH_NOTICES } from "./app-toast.js";

/** Say once, per App and cause, that an App stayed on its earlier version. */
export function useAppsNotUpdated(
  apps: WorkbenchDirectory["notUpdated"],
): void {
  // The directory is read again and again; only a change is news.
  const news = JSON.stringify(apps ?? []);
  const latest = useRef(apps);
  latest.current = apps;
  useEffect(() => {
    for (const app of latest.current ?? [])
      toast.error(
        `${app.displayName} was not updated and is still on its earlier version: ${app.reason}`,
        {
          id: `app-not-updated:${app.installationId}`,
          toasterId: WORKBENCH_NOTICES,
          closeButton: true,
        },
      );
  }, [news]);
}
