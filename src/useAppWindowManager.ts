import type { AppOpenAsker } from "@fungi.computer/agar/apps";
import { describesAppError } from "@fungi.computer/agar/failure";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type {
  TourtoisAppMountEvents,
  TourtoisAppSurfaceHost,
} from "./app-surface.js";
import { releaseAppNotices, showAppToast } from "./desktop-notices.js";
import {
  createAppWindowManager,
  type AppLaunchDescriptor,
} from "./app-windows.js";

export type WindowEvents = Required<
  Pick<TourtoisAppMountEvents, "onAppOpen" | "onAppRole">
> & {
  /** An App window asked for a file to be opened in the Team's editor. */
  onNavigation: (
    input: Parameters<NonNullable<TourtoisAppMountEvents["onNavigation"]>>[0],
    callerWindowId: string,
    askedBy: AppOpenAsker | undefined,
  ) => Promise<void>;
  onSelectionChanged: (launch: AppLaunchDescriptor) => Promise<boolean>;
  /** An App window created a Computer: offer it to the window and open it there. */
  onComputerCreated: (
    launch: AppLaunchDescriptor,
    computerId: string,
  ) => Promise<void>;
  /** The App's own document took focus; raise its window. */
  onAppFocus: (launch: AppLaunchDescriptor) => void;
};

type MountEvents = Pick<
  TourtoisAppMountEvents,
  | "onDeliveryPending"
  | "onNavigationState"
  | "onStatusItems"
  | "onAgentActivity"
  | "onComputerChoice"
>;

/** One App frame mounted through the host, with the shell's shared event routing. */
function mountWithShellEvents(
  host: TourtoisAppSurfaceHost | null,
  teamId: string,
  latest: { readonly current: WindowEvents },
  container: Parameters<TourtoisAppSurfaceHost["mount"]>[0],
  launch: AppLaunchDescriptor,
  signal: AbortSignal,
  projectionEvents: MountEvents,
  /** Replaces the window raise: a tile reports use instead of raising anything. */
  onFocus?: () => void,
) {
  if (!host) throw new Error("App host unavailable");
  signal.addEventListener(
    "abort",
    () => {
      releaseAppNotices(launch.windowId);
    },
    { once: true },
  );
  return host.mount(container, launch, signal, {
    ...(projectionEvents.onDeliveryPending && {
      onDeliveryPending: projectionEvents.onDeliveryPending,
    }),
    onAgentSessionSelection: (selection) => {
      if (!host.reportAgentSessionSelection)
        return Promise.reject(new Error("Hub Agent browser host unavailable"));
      return Promise.resolve(
        host.reportAgentSessionSelection(teamId, launch.windowId, selection),
      ).then(() => undefined);
    },
    onNavigation: (input, askedBy) =>
      latest.current.onNavigation(input, launch.windowId, askedBy),
    onAppOpen: (input) => latest.current.onAppOpen(input),
    onAppRole: (role) => latest.current.onAppRole(role),
    onSelectionChanged: () => latest.current.onSelectionChanged(launch),
    onComputerCreated: (computerId) =>
      latest.current.onComputerCreated(launch, computerId),
    onFocus: () => {
      if (onFocus) onFocus();
      else latest.current.onAppFocus(launch);
    },
    ...(projectionEvents.onNavigationState && {
      onNavigationState: projectionEvents.onNavigationState,
    }),
    ...(projectionEvents.onStatusItems && {
      onStatusItems: projectionEvents.onStatusItems,
    }),
    ...(projectionEvents.onAgentActivity && {
      onAgentActivity: projectionEvents.onAgentActivity,
    }),
    onNotice: (notice) => {
      showAppToast({ id: launch.windowId, label: launch.title }, notice);
    },
    ...(projectionEvents.onComputerChoice && {
      onComputerChoice: projectionEvents.onComputerChoice,
    }),
  });
}

/**
 * Mount an App frame into a desktop tile through the same host mount the
 * windows use. A tile has no window chrome, so it takes no navigation
 * readouts; a surface tile takes the frame's status items. The returned
 * function is stable per host and Team.
 */
export function useAppTileMount(
  host: TourtoisAppSurfaceHost | null,
  teamId: string,
  events: WindowEvents,
) {
  // A tile is not a window and raises none. The shell's command focus follows the
  // frame itself.
  // The App's own focus report, the only sign of use that crosses its sandboxed
  // frame, goes to the tile as `onUse` instead.
  const latest = useRef(events);
  latest.current = {
    ...events,
    onAppFocus: () => undefined,
    onComputerCreated: () => Promise.resolve(),
  };
  return useCallback(
    async (
      container: Parameters<TourtoisAppSurfaceHost["mount"]>[0],
      launch: AppLaunchDescriptor,
      signal: AbortSignal,
      onUse: () => void,
      projectionEvents: Pick<MountEvents, "onStatusItems"> = {},
    ) =>
      await mountWithShellEvents(
        host,
        teamId,
        latest,
        container,
        launch,
        signal,
        projectionEvents,
        onUse,
      ),
    [host, teamId],
  );
}

/** One mounted host connection owns its windows, including StrictMode teardown. */
export function useAppWindowManager(
  host: TourtoisAppSurfaceHost | null,
  teamId: string,
  events: WindowEvents,
) {
  const latest = useRef(events);
  latest.current = events;
  const manager = useMemo(
    () =>
      createAppWindowManager({
        waitForAttachment: true,
        mount: async (container, launch, signal, projectionEvents) =>
          await mountWithShellEvents(
            host,
            teamId,
            latest,
            container,
            launch,
            signal,
            projectionEvents,
          ),
      }),
    [host, teamId],
  );
  useEffect(() => {
    const attempted = new Map<string, number>();
    let stopped = false;
    const changed = () => {
      const windows = manager.read().windows;
      const live = new Set(windows.map((window) => window.windowId));
      for (const id of attempted.keys())
        if (!live.has(id)) attempted.delete(id);
      for (const window of windows) {
        if (
          window.status !== "error" ||
          window.failedWhile !== "opening" ||
          !(window.error instanceof Error) ||
          !describesAppError(window.error) ||
          !("code" in window.error) ||
          window.error.code !== "SELECTION_CHANGED" ||
          attempted.get(window.windowId) === window.generation
        )
          continue;
        attempted.set(window.windowId, window.generation);
        // Preparation can refuse before an App exists to request recovery.
        // Use the shell's same bounded refresh after the failed mount settles.
        void Promise.resolve()
          .then(async () => {
            if (!stopped)
              await latest.current.onSelectionChanged(window.launch);
          })
          .catch((cause: unknown) => {
            console.error("App opening selection refresh failed", cause);
          });
      }
    };
    const unsubscribe = manager.subscribe(changed);
    changed();
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [manager]);
  const setups = useRef(
    new Map<ReturnType<typeof createAppWindowManager>, number>(),
  );
  useEffect(() => {
    setups.current.set(manager, (setups.current.get(manager) ?? 0) + 1);
    return () => {
      queueMicrotask(() => {
        const remaining = (setups.current.get(manager) ?? 1) - 1;
        if (remaining === 0) {
          setups.current.delete(manager);
          void manager.dispose();
        } else setups.current.set(manager, remaining);
      });
    };
  }, [manager]);
  return manager;
}
