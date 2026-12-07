import { AppError, failureMessage } from "@fungi.computer/agar/errors";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import {
  desktopSnapshotSchema,
  desktopWidgetsSchema,
  type DesktopMethods,
  type DesktopMutation,
  type DesktopSnapshot,
} from "./desktop-api.js";
import {
  desktopArrangeResultSchema,
  type DesktopArrangeResult,
  type DesktopGill,
} from "./desktop-layout.js";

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
  get: () => DesktopSnapshot & {
    widgets: readonly DesktopGill[];
    refreshFailure: Error | null;
  };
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
}: {
  storage: Pick<AppStorage, "watch">;
  methods: DesktopMethods;
}): Promise<DesktopLayoutClient> {
  // The watch opens while the first layout is read, not before it: the layout
  // is the backend's, the watch only says when it may have changed.
  const watching = storage.watch("desktop");
  let watch: Awaited<typeof watching> | undefined;
  const stops = new Set<() => void>();
  const listeners = new Set<() => void>();
  let snapshot: ReturnType<DesktopLayoutClient["get"]> | undefined;
  let closed = false;
  const isClosed = () => closed;
  const latest = () => snapshot;
  let dirty = false;
  let pending: Promise<void> | undefined;
  let retirePending: (() => void) | undefined;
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
    const attempt = { retired: false };
    const isRetired = () => attempt.retired;
    let timer: ReturnType<typeof setTimeout>;
    const interrupted = new Promise<void>((resolve, reject) => {
      retirePending = () => {
        attempt.retired = true;
        resolve();
      };
      // Bound the entire shared refresh, including coalesced invalidations.
      timer = setTimeout(() => {
        attempt.retired = true;
        reject(
          new AppError("Your desktop read timed out. Try refreshing again.", {
            code: "TIMEOUT",
            retryable: true,
          }),
        );
      }, 10_000);
    });
    const reading = (async () => {
      while (dirty && !isClosed() && !isRetired()) {
        dirty = false;
        const [layout, widgets] = await Promise.all([
          methods
            .call("layout.get", "{}")
            .then((value) =>
              decodeReply("The saved layout", () =>
                desktopSnapshotSchema.parse(value),
              ),
            ),
          methods
            .call("widgets.available", "{}")
            .then((value) =>
              decodeReply("The list of available widgets", () =>
                desktopWidgetsSchema.parse(value),
              ),
            ),
        ]);
        if (isClosed() || isRetired()) return;
        snapshot = {
          ...layout,
          widgets: widgets.widgets,
          refreshFailure: null,
        };
        for (const notify of listeners) notify();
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
        throw cause;
      });
    return pending;
  };
  // Handle background failures through the same idempotent state publisher.
  const invalidate = () => {
    void refresh().catch(publishRefreshFailure);
  };
  const close = () => {
    closed = true;
    retirePending?.();
    for (const stop of stops) stop();
    watch?.close();
    listeners.clear();
  };
  try {
    [watch] = await Promise.all([watching, refresh()]);
  } catch (cause) {
    close();
    // A watch still opening when the read failed is released once it is open.
    void watching.then(
      (opened) => {
        opened.close();
      },
      (failure: unknown) => {
        // A watch that was the cause is already thrown below.
        if (failure !== cause)
          console.error("The desktop watch failed", failure);
      },
    );
    throw cause;
  }
  stops.add(watch.subscribe(invalidate));
  // Only the layers' revisions are read from the watch, never its value: a
  // change between the layout read and the watch's first snapshot re-reads.
  const opened = watch.get();
  const layers = latest();
  if (
    layers !== undefined &&
    (layers.memberRevision !== (opened.member?.revision ?? null) ||
      layers.teamRevision !== (opened.team?.revision ?? null))
  )
    invalidate();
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
