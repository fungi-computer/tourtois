import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AppDirectoryApp } from "./app-launch.js";
import type { PlatformControls } from "./platform-controls.js";
import {
  createSelectionNotices,
  type ReloadResult,
} from "./selection-notices.js";
import {
  createSelectionRecovery,
  refreshShellSelection,
} from "./selection-refresh.js";

/** Read at the time of the refusal: a wait outlives the render. */
export type Desktop = Readonly<{
  listedApps: readonly AppDirectoryApp[] | undefined;
  readSelection: () => Promise<readonly AppDirectoryApp[]>;
  reloadWindow: (windowId: string) => Promise<ReloadResult>;
  requestPageUpdate: (() => void) | undefined;
  reloadPage: () => void;
}>;
export type LatestDesktop = { current: Desktop };
/** Until the desktop's first render has written itself in. */
const notYet: Desktop = {
  listedApps: undefined,
  readSelection: () => Promise.resolve([]),
  reloadWindow: () => Promise.resolve("stayed"),
  requestPageUpdate: undefined,
  reloadPage: () => undefined,
};

/**
 * One recovery for each kind of thing a Team's move leaves behind, and the one
 * notice they share.
 */
export function useSelectionRecoveries() {
  const [latest] = useState<LatestDesktop>(() => ({ current: notYet }));
  const [recoveries] = useState(() => ({
    window: createSelectionRecovery<AppDirectoryApp>(),
    widget: createSelectionRecovery<AppDirectoryApp>(),
    shell: createSelectionRecovery<AppDirectoryApp>(),
    notices: createSelectionNotices({
      reloadWindow: (windowId) => latest.current.reloadWindow(windowId),
      get requestPageUpdate() {
        return latest.current.requestPageUpdate;
      },
      reloadPage: () => {
        latest.current.reloadPage();
      },
    }),
  }));
  useEffect(
    () => () => {
      recoveries.window.stop();
      recoveries.widget.stop();
      recoveries.shell.stop();
    },
    [recoveries],
  );
  const stuck = useSyncExternalStore(
    recoveries.notices.subscribe,
    recoveries.notices.stuck,
  );
  return { ...recoveries, stuck, latest };
}

/** The Hub can refuse the shell's own doors, which no window hears. */
export function useShellRefusalRecovery({
  platform,
  roles,
  listedApps,
  recovery,
  notices,
  latest,
}: {
  platform: PlatformControls;
  roles: { shell?: { surfaceId: string | null } | null | undefined };
  listedApps: readonly AppDirectoryApp[] | undefined;
  recovery: ReturnType<typeof createSelectionRecovery<AppDirectoryApp>>;
  notices: ReturnType<typeof createSelectionNotices>;
  latest: LatestDesktop;
}) {
  const surfaceId = roles.shell?.surfaceId;
  /** The shell Release the host says is running, once it has said. */
  const running = useRef<string | undefined>(undefined);
  const listed = listedApps?.find((app) => app.surfaceId === surfaceId);
  useEffect(() => {
    if (
      running.current !== undefined &&
      JSON.stringify([
        listed?.releaseId,
        listed?.authorityVersion.toString(),
      ]) === running.current
    )
      notices.currentShell();
  }, [listed, notices]);
  useEffect(() => {
    if (!surfaceId) return;
    return platform.subscribeShellRefusals?.(
      (runningReleaseId, runningAuthority) => {
        running.current = JSON.stringify([runningReleaseId, runningAuthority]);
        void refreshShellSelection({
          recovery,
          surfaceId,
          listed: latest.current.listedApps ?? [],
          running: runningReleaseId,
          runningAuthority,
          readApps: () => latest.current.readSelection(),
          onStale: notices.staleShell,
          onCurrent: notices.currentShell,
        });
      },
    );
  }, [latest, notices, platform, recovery, surfaceId]);
}
