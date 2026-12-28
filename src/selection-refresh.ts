import {
  reconcileAppWindowFromDirectory,
  type AppWindowReconciliationAction,
} from "./app-directory-reconciliation.js";
import type { AppLaunchDescriptor, AppWindowManager } from "./app-windows.js";

const refreshLimit = 3;

/**
 * How often each window or widget may read the directory because its App was
 * refused. The count belongs to one Release: a move to another starts anew, so
 * a window open across many releases follows each of them.
 */
export function createSelectionRefreshes() {
  const spent = new Map<
    string,
    Readonly<{ releaseId: string; asked: number }>
  >();
  type Asker = Pick<AppLaunchDescriptor, "windowId" | "releaseId">;
  return {
    take({ windowId, releaseId }: Asker): boolean {
      const before = spent.get(windowId);
      const asked = before?.releaseId === releaseId ? before.asked : 0;
      if (asked >= refreshLimit) return false;
      spent.set(windowId, { releaseId, asked: asked + 1 });
      return true;
    },
    /** Asking again on this Release would only repeat what was answered. */
    end({ windowId, releaseId }: Asker): void {
      spent.set(windowId, { releaseId, asked: refreshLimit });
    },
    /** Forget the windows that are closed. */
    keep(live: ReadonlySet<string>): void {
      for (const windowId of spent.keys())
        if (!live.has(windowId)) spent.delete(windowId);
    },
  };
}

export type SelectionRefresh =
  | Readonly<{ kind: "replaced" | "kept" | "spent" }>
  | Readonly<{
      kind: "failed";
      action: AppWindowReconciliationAction;
      cause: unknown;
    }>;

/** Move one refused window to what the Team's directory names now. */
export async function refreshWindowSelection<
  A extends { surfaceId: string; releaseId: string | null },
>(
  input: Readonly<{
    refreshes: ReturnType<typeof createSelectionRefreshes>;
    appWindows: AppWindowManager;
    launch: AppLaunchDescriptor;
    readApps: () => Promise<readonly A[]>;
    launchFor: (
      app: A,
      currentLaunch?: AppLaunchDescriptor,
    ) => AppLaunchDescriptor | null;
  }>,
): Promise<SelectionRefresh> {
  const { refreshes, launch } = input;
  if (!refreshes.take(launch)) return { kind: "spent" };
  const apps = await input.readApps();
  let failure: SelectionRefresh | undefined;
  const replaced = await reconcileAppWindowFromDirectory(
    input.appWindows,
    launch,
    apps,
    input.launchFor,
    { kind: "selection-changed" },
    (action, cause) => {
      failure = { kind: "failed", action, cause };
    },
  );
  if (replaced) return { kind: "replaced" };
  if (failure !== undefined) return failure;
  // The App kept its window, after asking the person where it can.
  const app = apps.find((entry) => entry.surfaceId === launch.surfaceId);
  if (app !== undefined && app.releaseId !== launch.releaseId)
    refreshes.end(launch);
  return { kind: "kept" };
}

/**
 * A widget is no window: its tile moves to the directory's newer Release by
 * itself while nobody has used it, and offers Update once somebody has. So a
 * refused widget only needs the directory read again, and not when it already
 * names another Release than the widget's.
 */
export async function refreshWidgetSelection<
  A extends { surfaceId: string; releaseId: string | null },
>(
  input: Readonly<{
    refreshes: ReturnType<typeof createSelectionRefreshes>;
    launch: AppLaunchDescriptor;
    listed: readonly A[];
    readApps: () => Promise<readonly A[]>;
  }>,
): Promise<void> {
  const { launch } = input;
  const app = input.listed.find(
    (entry) => entry.surfaceId === launch.surfaceId,
  );
  if (app !== undefined && app.releaseId !== launch.releaseId) return;
  if (input.refreshes.take(launch)) await input.readApps();
}
