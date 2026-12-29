import { AppError } from "@fungi.computer/agar/errors";
import {
  windowIsOpening,
  type AppWindowManager,
  type AppLaunchDescriptor,
} from "./app-windows.js";
import { sameOfferedComputers } from "./app-launch.js";

type AppWindow = ReturnType<AppWindowManager["read"]>["windows"][number];

export type AppWindowReconciliationTrigger =
  | Readonly<{ kind: "background-directory-update" }>
  | Readonly<{ kind: "selection-changed" }>;

export type AppWindowReconciliationAction = "close" | "replace" | "reconfigure";

/** Replace open windows when the owner-issued App directory changes authority. */
export async function reconcileAppDirectory<A extends { surfaceId: string }>(
  appWindows: AppWindowManager,
  apps: readonly A[],
  launchFor: (
    app: A,
    currentLaunch?: AppLaunchDescriptor,
  ) => AppLaunchDescriptor | null,
  onFailure: (action: AppWindowReconciliationAction, cause: unknown) => void,
): Promise<void> {
  await Promise.all(
    appWindows.read().windows.map(async (open) => {
      await reconcileAppWindowFromDirectory(
        appWindows,
        open.launch,
        apps,
        launchFor,
        { kind: "background-directory-update" },
        onFailure,
      );
    }),
  );
}

/** Refresh one stale mount and report whether its old generation was retired. */
export async function reconcileAppWindowFromDirectory<
  A extends { surfaceId: string },
>(
  appWindows: AppWindowManager,
  staleLaunch: AppLaunchDescriptor,
  apps: readonly A[],
  launchFor: (
    app: A,
    currentLaunch?: AppLaunchDescriptor,
  ) => AppLaunchDescriptor | null,
  trigger: AppWindowReconciliationTrigger,
  onFailure: (action: AppWindowReconciliationAction, cause: unknown) => void,
): Promise<boolean> {
  const current = appWindows
    .read()
    .windows.find((window) => window.windowId === staleLaunch.windowId);
  if (
    !current?.launch ||
    appLaunchRequiresReplacement(staleLaunch, current.launch)
  )
    return true;

  const app = apps.find(
    (candidate) => candidate.surfaceId === staleLaunch.surfaceId,
  );
  const next = app ? launchFor(app, current.launch) : null;
  if (
    next &&
    !(trigger.kind === "selection-changed"
      ? appLaunchRequiresReplacement(current.launch, next)
      : appLaunchRequiresDirectoryUpdate(current.launch, next))
  ) {
    // The same mount keeps its iframe; only the Computers its status bar
    // offers follow the Team's current grants and names. An unreadable
    // inventory offers nothing new, so the window keeps its last offer.
    const offered = next.computers;
    if (offered !== undefined && !sameOfferedComputers(current.launch, next))
      // Only the offer changes, applied to the launch committed when the
      // queue reaches it: a Computer switch queued ahead of it stands.
      await appWindows
        .update(current.windowId, (latest) => ({
          ...latest,
          computers: offered,
        }))
        .catch((cause: unknown) => {
          console.error("App Computer offer refresh failed", cause);
        });
    return false;
  }

  // Re-admit permission and Team changes in place to preserve the document and
  // its work.
  // Only a conclusive stale/refused admission needs a new mount; transport
  // and lease failures leave the working window available for another attempt.
  if (
    trigger.kind === "background-directory-update" &&
    runsAnApp(current) &&
    next?.appId === current.launch.appId &&
    next.surfaceId === current.launch.surfaceId &&
    next.releaseId === current.launch.releaseId &&
    keepsMountTarget(current.launch.href, next.href)
  ) {
    try {
      // What the window was asked to show stands: an App that is still loading
      // has not read it yet.
      // A Computer chosen while this waited in the queue stands.
      await appWindows.update(current.windowId, (latest) =>
        keepsMountTarget(latest.href, next.href)
          ? { ...next, openRequest: latest.openRequest }
          : latest,
      );
      return false;
    } catch (cause) {
      console.error("App authority reconfiguration failed", cause);
      if (
        !(cause instanceof AppError) ||
        (cause.code !== "SELECTION_CHANGED" &&
          cause.code !== "CAPABILITY_DENIED")
      ) {
        onFailure("reconfigure", cause);
        return false;
      }
    }
  }

  const generation = current.generation;
  try {
    // Only an App that never opened still has to hear its request; one that ran
    // has already acted on it.
    if (next)
      await appWindows.replace(
        current.windowId,
        windowIsOpening(current.status)
          ? { ...next, openRequest: current.launch.openRequest }
          : next,
      );
    else await appWindows.close(current.windowId);
  } catch (cause) {
    console.error("App directory reconciliation failed", cause);

    onFailure(next ? "replace" : "close", cause);
    return false;
  }

  const after = appWindows
    .read()
    .windows.find((window) => window.windowId === current.windowId);
  return after?.generation !== generation;
}

export function appLaunchRequiresReplacement(
  current: AppLaunchDescriptor,
  next: AppLaunchDescriptor,
): boolean {
  return (
    next.appId !== current.appId ||
    next.surfaceId !== current.surfaceId ||
    next.releaseId !== current.releaseId ||
    stableLaunchHref(next.href) !== stableLaunchHref(current.href)
  );
}

function appLaunchRequiresDirectoryUpdate(
  current: AppLaunchDescriptor,
  next: AppLaunchDescriptor,
): boolean {
  return (
    next.appId !== current.appId ||
    next.surfaceId !== current.surfaceId ||
    stableLaunchHref(next.href, true, next.releaseId !== current.releaseId) !==
      stableLaunchHref(current.href, true, next.releaseId !== current.releaseId)
  );
}

function stableLaunchHref(
  href: string,
  ignoreReleaseId = false,
  ignoreAuthorityVersion = false,
): string {
  const url = new URL(href, "https://tourtois.invalid");
  if (ignoreReleaseId) url.searchParams.delete("releaseId");
  // A promotion changes both selection facts. Leave the admitted mount alone
  // until Reload; other authority/permission changes still reconcile normally.
  if (ignoreAuthorityVersion) url.searchParams.delete("authorityVersion");
  return url.pathname + url.search;
}

/**
 * Whether a running App is there to tell. A window that failed, and one the
 * host filled with its funding screen, have none; a new mount retries them.
 */
function runsAnApp(window: AppWindow): boolean {
  return (
    window.error === undefined &&
    window.container.querySelector("[data-app-funding-surface]") === null
  );
}

/**
 * Whether the next address is still this mount's target. That the Team now has
 * Computers, and the default one a window opened without any is then given,
 * are facts the running frame receives by reconfiguration. A window that
 * leaves a Computer it was on is a different target.
 */
function keepsMountTarget(current: string, next: string): boolean {
  const before = new URL(current, "https://tourtois.invalid");
  const after = new URL(next, "https://tourtois.invalid");
  if (!before.searchParams.has("computerId"))
    after.searchParams.delete("computerId");
  for (const url of [before, after]) {
    url.searchParams.delete("authorityVersion");
    url.searchParams.delete("teamHasComputers");
  }
  return before.pathname + before.search === after.pathname + after.search;
}
