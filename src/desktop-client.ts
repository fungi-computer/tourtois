import { AppError, failureMessage } from "@fungi.computer/agar/errors";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import {
  desktopSnapshotSchema,
  type DesktopMethods,
  type DesktopMutation,
  type DesktopSnapshot,
} from "./desktop-api.js";
import {
  desktopArrangeResultSchema,
  type DesktopArrangeResult,
} from "./desktop-layout.js";

/** How long one read of the desktop may take. */
const READ_DEADLINE_MS = 10_000;
/** The waits before a failed background read is tried again; the last repeats. */
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];

/** Decode one reply of the desktop's backend, naming which reply was malformed. */
function decodeReply<A>(what: string, decode: () => A): A {
  try {
    return decode();
  } catch (cause) {
    throw new Error(`${what} came back in a shape this version cannot read`, {
      cause,
    });
  }
}

export type DesktopLayoutClient = Readonly<{
  get: () => DesktopSnapshot & { refreshFailure: Error | null };
  subscribe: (listener: () => void) => () => void;
  refresh: () => Promise<void>;
  /** Re-read in the background; a failure shows through `refreshFailure`. */
  invalidate: () => void;
  mutate: (
    method: DesktopMutation,
    input: WhistleJsonValue,
  ) => Promise<DesktopArrangeResult>;
  close: () => void;
}>;

/** Watch invalidations only; the backend owns resolution, catalog and every write. */
export async function createDesktopLayoutClient({
  storage,
  methods,
  unsaved = () => Promise.resolve(null),
}: {
  storage: Pick<AppStorage, "watch">;
  methods: DesktopMethods;
  /**
   * The desktop when the host says that none was ever saved, or null. It
   * answers the first read only: the backend resolves every later one, and
   * the watch re-reads when something was saved meanwhile.
   */
  unsaved?: (() => Promise<DesktopSnapshot | null>) | undefined;
}): Promise<DesktopLayoutClient> {
  // The watch opens while the first layout is read, and the desktop shows from
  // that read without waiting for it: the layout is the backend's, the watch
  // only says when it may have changed.
  const watching = storage.watch("desktop");
  let watch: Awaited<typeof watching> | undefined;
  let watchFailure: { cause: unknown } | undefined;
  const stops = new Set<() => void>();
  const listeners = new Set<() => void>();
  let snapshot: ReturnType<DesktopLayoutClient["get"]> | undefined;
  let closed = false;
  const isClosed = () => closed;
  const latest = () => snapshot;
  let dirty = false;
  let pending: Promise<void> | undefined;
  let retirePending: (() => void) | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let failedReads = 0;
  const publishRefreshFailure = (cause: unknown): void => {
    if (isClosed() || snapshot === undefined) return;
    const previous = snapshot.refreshFailure;
    if (
      previous !== null &&
      (previous === cause ||
        (!(previous instanceof AppError) && previous.cause === cause))
    )
      return;
    snapshot = {
      ...snapshot,
      refreshFailure:
        cause instanceof AppError
          ? cause
          : new Error(
              failureMessage("Your desktop could not be refreshed", cause),
              { cause },
            ),
    };
    for (const notify of listeners) notify();
  };
  const refresh = (): Promise<void> => {
    if (isClosed()) return Promise.resolve();
    dirty = true;
    if (pending) return pending;
    clearTimeout(retryTimer);
    const attempt = { retired: false };
    const isRetired = () => attempt.retired;
    let timer: ReturnType<typeof setTimeout>;
    let restartDeadline = (): void => undefined;
    const interrupted = new Promise<void>((resolve, reject) => {
      retirePending = () => {
        attempt.retired = true;
        resolve();
      };
      // Bound each read, not the chain: while a new Team's Apps arrive, one
      // re-read follows another for longer than any single one may take.
      restartDeadline = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          attempt.retired = true;
          reject(
            new AppError("Your desktop read timed out. Try refreshing again.", {
              code: "TIMEOUT",
              retryable: true,
            }),
          );
        }, READ_DEADLINE_MS);
      };
      restartDeadline();
    });
    const reading = (async () => {
      while (dirty && !isClosed() && !isRetired()) {
        dirty = false;
        const first = snapshot === undefined ? await unsaved() : null;
        const layout: DesktopSnapshot =
          first ??
          (await methods
            .call("layout.get", "{}")
            .then((value) =>
              decodeReply("The saved layout", () =>
                desktopSnapshotSchema.parse(value),
              ),
            ));
        if (isClosed() || isRetired()) return;
        snapshot = {
          ...layout,
          refreshFailure: null,
        };
        failedReads = 0;
        for (const notify of listeners) notify();
        restartDeadline();
      }
    })();
    pending = Promise.race([reading, interrupted])
      .finally(() => {
        clearTimeout(timer);
        retirePending = undefined;
        pending = undefined;
      })
      .catch((cause: unknown) => {
        publishRefreshFailure(cause);
        retryLater(cause);
        throw cause;
      });
    return pending;
  };
  // A read that may work later is tried again without anyone asking. The first
  // read has no desktop to keep, so its caller answers for it.
  const retryLater = (cause: unknown) => {
    if (isClosed() || snapshot === undefined) return;
    if (!(cause instanceof AppError && cause.retryable)) return;
    const delay =
      RETRY_DELAYS_MS[Math.min(failedReads, RETRY_DELAYS_MS.length - 1)];
    failedReads += 1;
    retryTimer = setTimeout(invalidate, delay);
  };
  // Handle background failures through the same idempotent state publisher.
  const invalidate = () => {
    void refresh().catch(publishRefreshFailure);
  };
  const close = () => {
    closed = true;
    clearTimeout(retryTimer);
    retirePending?.();
    for (const stop of stops) stop();
    watch?.close();
    listeners.clear();
  };
  // Runs when the first layout and the watch's opening have both settled,
  // whichever settles last. Only the layers' revisions are read from the
  // watch, never its value: a change between the layout read and the watch's
  // first snapshot re-reads.
  const reconcile = () => {
    const layers = latest();
    if (layers === undefined || isClosed()) return;
    // A watch that could not open shows as the desktop's refresh failure.
    if (watchFailure !== undefined) {
      publishRefreshFailure(watchFailure.cause);
      return;
    }
    if (watch === undefined) return;
    const opened = watch.get();
    if (
      layers.memberRevision !== (opened.member?.revision ?? null) ||
      layers.teamRevision !== (opened.team?.revision ?? null)
    )
      invalidate();
  };
  void watching.then(
    (opened) => {
      // A watch still opening when the client closed is released once open.
      if (isClosed()) {
        opened.close();
        return;
      }
      watch = opened;
      stops.add(opened.subscribe(invalidate));
      // A watch that failed on its own shows as the desktop's refresh failure.
      stops.add(opened.onFailure(publishRefreshFailure));
      reconcile();
    },
    (cause: unknown) => {
      watchFailure = { cause };
      reconcile();
    },
  );
  try {
    await refresh();
  } catch (cause) {
    close();
    throw cause;
  }
  reconcile();
  return {
    get: () => {
      if (snapshot === undefined)
        throw new Error("The desktop has not loaded.");
      return snapshot;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    invalidate,
    async mutate(method, input) {
      const result = desktopArrangeResultSchema.parse(
        await methods.call(method, JSON.stringify(input)),
      );
      if (result.kind === "accepted" || result.code === "conflict")
        await refresh();
      return result;
    },
    close,
  };
}
