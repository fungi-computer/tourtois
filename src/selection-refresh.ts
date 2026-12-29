import {
  appLaunchRequiresReplacement,
  reconcileAppWindowFromDirectory,
  type AppWindowReconciliationAction,
} from "./app-directory-reconciliation.js";
import type { AppLaunchDescriptor, AppWindowManager } from "./app-windows.js";
import { replacedWindow } from "./replaced-window.js";

/**
 * How long to wait before reading the directory again while it still names what
 * the Hub refused; the last delay repeats. A Team that is being moved to a new
 * release lists the old one until the move has ended.
 */
export const selectionRetryDelaysMs = [
  1_000, 2_000, 4_000, 8_000, 15_000, 30_000,
] as const;
/** How long one refusal is followed before the person is told. */
export const selectionRetryCeilingMs = 10 * 60_000;
/** How often one Release's window may be replaced. */
const replaceLimit = 3;
/** The read after which a wait that is still going is worth saying. */
const sayWaitingAfter = 2;

/** What one directory read did for a refused App. */
export type SelectionRefresh =
  /** `spent` reads nothing: this Release has had all it gets. */
  | Readonly<{ kind: "replaced" | "kept" | "waiting" | "gone" | "spent" }>
  | Readonly<{
      kind: "failed";
      action: AppWindowReconciliationAction;
      cause: unknown;
    }>;

type SelectionAttempt = Exclude<SelectionRefresh, Readonly<{ kind: "spent" }>>;

/** What the person has to hear about a refused App. */
export type SelectionNotice =
  /** `settled` takes back `waiting` or `gave-up`. */
  | Readonly<{ kind: "waiting" | "gave-up" | "settled" | "kept" }>
  | Extract<SelectionRefresh, Readonly<{ kind: "failed" }>>;

export type DirectoryApp = Readonly<{
  surfaceId: string;
  releaseId: string | null;
}>;

type Refused<A> = Readonly<{
  key: string;
  releaseId: string;
  readApps: () => Promise<readonly A[]>;
  attempt: (apps: readonly A[]) => Promise<SelectionAttempt>;
  notify?: (notice: SelectionNotice) => void;
  /** The person asked: a wait is worth saying at once. */
  announce?: boolean;
}>;

type Wait<A> = {
  refused: Refused<A>;
  replaced: number;
  since: number;
  /** `idle` has nothing going; `gave-up` waits for another's directory read. */
  phase: "idle" | "reading" | "waiting" | "gave-up" | "ended";
  first: Promise<SelectionRefresh>;
  told: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
};

/**
 * The one owner of what happens after the Hub refused an App because its Team
 * has moved on. While the directory still names the refused Release, it reads
 * again on the schedule above and spends no replacement; once the directory
 * names another, the App moves once.
 */
export function createSelectionRecovery<A extends DirectoryApp>() {
  const waits = new Map<string, Wait<A>>();
  let reading: Promise<readonly A[]> | undefined;
  /** Apps refused together share one directory read. */
  const read = (readApps: Refused<A>["readApps"]) => {
    reading ??= readApps().finally(() => {
      reading = undefined;
    });
    return reading;
  };

  const drop = (wait: Wait<A>) => {
    clearTimeout(wait.timer);
    wait.phase = "ended";
    if (wait.told) wait.refused.notify?.({ kind: "settled" });
    wait.told = false;
  };

  const finish = (wait: Wait<A>, outcome: SelectionAttempt) => {
    if (wait.told) wait.refused.notify?.({ kind: "settled" });
    wait.told = false;
    wait.phase = "idle";
    // Asking again about a kept window would only repeat what was answered.
    if (outcome.kind === "kept") {
      wait.replaced = replaceLimit;
      wait.refused.notify?.({ kind: "kept" });
    } else if (outcome.kind === "replaced") wait.replaced += 1;
    else if (outcome.kind === "failed") {
      wait.replaced += 1;
      wait.refused.notify?.(outcome);
    }
  };

  const attempt = async (
    wait: Wait<A>,
    apps: Promise<readonly A[]>,
  ): Promise<SelectionAttempt> => {
    try {
      return await wait.refused.attempt(await apps);
    } catch (cause) {
      // The Hub is restarting or the network is down: the next read may answer.
      console.info("The App directory could not be read yet", cause);
      return { kind: "waiting" };
    }
  };

  const step = async (wait: Wait<A>, reads: number) => {
    wait.phase = "reading";
    const outcome = await attempt(wait, read(wait.refused.readApps));
    // Closed or superseded while the directory was being read.
    if (waits.get(wait.refused.key) !== wait) return outcome;
    if (outcome.kind !== "waiting") {
      finish(wait, outcome);
      return outcome;
    }
    if (Date.now() - wait.since >= selectionRetryCeilingMs) {
      // One refused save may be all an App ever says, so one refusal is enough.
      wait.phase = "gave-up";
      wait.told = true;
      wait.refused.notify?.({ kind: "gave-up" });
      return outcome;
    }
    wait.phase = "waiting";
    if (!wait.told && (wait.refused.announce || reads >= sayWaitingAfter)) {
      wait.told = true;
      wait.refused.notify?.({ kind: "waiting" });
    }
    const delay =
      selectionRetryDelaysMs[
        Math.min(reads, selectionRetryDelaysMs.length - 1)
      ];
    wait.timer = setTimeout(() => {
      void step(wait, reads + 1);
    }, delay);
    return outcome;
  };

  return {
    /** The Hub refused this App. Resolves with what the first read did. */
    refused(refused: Refused<A>): Promise<SelectionRefresh> {
      let wait = waits.get(refused.key);
      if (wait && wait.refused.releaseId !== refused.releaseId) {
        drop(wait);
        wait = undefined;
      }
      if (wait?.phase === "reading") {
        return wait.first;
      }
      if (wait?.phase === "waiting") {
        return Promise.resolve({ kind: "waiting" });
      }
      if (wait && (wait.phase === "gave-up" || wait.replaced >= replaceLimit))
        return Promise.resolve({ kind: "spent" });
      const next: Wait<A> = {
        refused,
        replaced: wait?.replaced ?? 0,
        since: Date.now(),
        phase: "reading",
        first: Promise.resolve({ kind: "waiting" }),
        told: false,
        timer: undefined,
      };
      waits.set(refused.key, next);
      next.first = step(next, 0);
      return next.first;
    },
    /**
     * Someone else read the directory: an App given up on moves if it can.
     */
    async listed(apps: readonly A[]): Promise<void> {
      for (const wait of waits.values()) {
        if (wait.phase !== "gave-up") continue;
        const outcome = await attempt(wait, Promise.resolve(apps));
        if (outcome.kind !== "waiting") finish(wait, outcome);
      }
    },
    /** The person reloaded this App: its next refusal starts over. */
    forget(key: string): void {
      const wait = waits.get(key);
      if (wait) drop(wait);
      waits.delete(key);
    },
    /**
     * Forget the windows that are closed or already on another Release. A
     * window behind the others opens only when shown, so its own replacement
     * may not have finished.
     */
    keep(live: ReadonlyMap<string, string>): void {
      for (const [key, wait] of waits)
        if (live.get(key) !== wait.refused.releaseId) {
          drop(wait);
          waits.delete(key);
        }
    },
    stop(): void {
      for (const wait of waits.values()) drop(wait);
      waits.clear();
    },
  };
}

/**
 * Move one refused window to what the Team's directory names, once it moves and
 * the host admits it. Until then, whatever the host answers, it waits and
 * spends nothing.
 */
export function refreshWindowSelection<A extends DirectoryApp>(
  input: Readonly<{
    recovery: ReturnType<typeof createSelectionRecovery<A>>;
    appWindows: AppWindowManager;
    launch: AppLaunchDescriptor;
    readApps: () => Promise<readonly A[]>;
    launchFor: (
      app: A,
      currentLaunch?: AppLaunchDescriptor,
    ) => AppLaunchDescriptor | null;
    notify: (notice: SelectionNotice) => void;
    /** Whether the host admits this launch now. */
    ready: (launch: AppLaunchDescriptor) => Promise<boolean>;
    /** The person's Reload: replace even on the same Release, once admitted. */
    reload?: boolean | undefined;
  }>,
): Promise<SelectionRefresh> {
  const { appWindows, launch } = input;
  return input.recovery.refused({
    key: launch.windowId,
    releaseId: launch.releaseId,
    readApps: input.readApps,
    notify: input.notify,
    announce: input.reload === true,
    attempt: async (apps) => {
      const current = appWindows
        .read()
        .windows.find((window) => window.windowId === launch.windowId);
      if (current?.launch.releaseId !== launch.releaseId)
        return { kind: "gone" };
      const app = apps.find((entry) => entry.surfaceId === launch.surfaceId);
      const next = app ? input.launchFor(app, current.launch) : null;
      const moves = !next || appLaunchRequiresReplacement(current.launch, next);
      if (next && (moves || input.reload) && !(await input.ready(next)))
        return { kind: "waiting" };
      if (input.reload) {
        const moved = await replacedWindow(
          appWindows,
          current,
          next ?? current.launch,
        );
        return { kind: moved ? "replaced" : "kept" };
      }
      let failure: SelectionAttempt | undefined;
      const replaced = await reconcileAppWindowFromDirectory(
        appWindows,
        // What the refused mount was launched as: a window that has moved on
        // from it since needs nothing more.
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
      // The App was asked to leave this window and kept it.
      return { kind: moves ? "kept" : "waiting" };
    },
  });
}

/**
 * A widget is no window: its tile moves to the directory's newer Release by
 * itself while nobody has used it, and offers Update once somebody has. So a
 * refused widget only needs the directory read until it names another Release.
 */
export async function refreshWidgetSelection<A extends DirectoryApp>(
  input: Readonly<{
    recovery: ReturnType<typeof createSelectionRecovery<A>>;
    launch: AppLaunchDescriptor;
    listed: readonly A[];
    readApps: () => Promise<readonly A[]>;
  }>,
): Promise<void> {
  const { launch } = input;
  const moved = (apps: readonly A[]) => {
    const app = apps.find((entry) => entry.surfaceId === launch.surfaceId);
    return app !== undefined && app.releaseId !== launch.releaseId;
  };
  if (moved(input.listed)) return;
  await input.recovery.refused({
    key: launch.windowId,
    releaseId: launch.releaseId,
    readApps: input.readApps,
    attempt: (apps) =>
      Promise.resolve({ kind: moved(apps) ? "gone" : "waiting" }),
  });
}

/**
 * The shell itself was refused. Its code cannot be swapped under a running
 * desktop, so once the directory names another shell Release the person is
 * offered a reload. While it names the running one, a reload changes nothing.
 */
export async function refreshShellSelection<A extends DirectoryApp>(
  input: Readonly<{
    recovery: ReturnType<typeof createSelectionRecovery<A>>;
    surfaceId: string;
    listed: readonly A[];
    /** The shell Release this desktop runs, where the host names it. */
    running: string | undefined;
    readApps: () => Promise<readonly A[]>;
    onStale: () => void;
    /** The directory names the shell this desktop runs: nothing to reload. */
    onCurrent: () => void;
  }>,
): Promise<void> {
  const releaseOf = (apps: readonly A[]) =>
    apps.find((entry) => entry.surfaceId === input.surfaceId)?.releaseId;
  const releaseId = input.running ?? releaseOf(input.listed) ?? "";
  await input.recovery.refused({
    key: input.surfaceId,
    releaseId,
    readApps: input.readApps,
    attempt: (apps) => {
      const moved = (releaseOf(apps) ?? "") !== releaseId;
      if (moved) input.onStale();
      else input.onCurrent();
      return Promise.resolve({ kind: moved ? "replaced" : "waiting" });
    },
  });
}
