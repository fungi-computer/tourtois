import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { failureMessage } from "@fungi.computer/agar/errors";
import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { AppDirectoryApp } from "./app-launch.js";
import type { AppLaunchDescriptor } from "./app-windows.js";

/** The member's own storage key for the windows they had open. */
export const windowSessionKey = "windows";

const frameSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

const savedWindowSchema = z.object({
  surfaceId: z.string().min(1),
  frame: frameSchema,
  /** Floats over the tiles while the desktop is tiled. */
  floats: z.boolean().default(false),
  minimized: z.boolean().default(false),
});
const sessionBase = {
  tiled: z.boolean(),
  /** The focused window's surface, raised last so it stays on top. */
  active: z.string().nullable(),
  /** Open windows in tiling order, minimized ones included. */
  windows: z.array(savedWindowSchema).max(16),
};

/** What is stored and written: the member's open windows. */
export const windowSessionSchema = z.object(sessionBase);

export type WindowSession = z.output<typeof windowSessionSchema>;
export type WindowPlacement = z.infer<typeof frameSchema>;

/** What the shell reads from layout and windows to describe the session. */
export type WindowSessionSnapshot = Readonly<{
  tiled: boolean;
  activeWindowId: string | null;
  windows: readonly Readonly<{
    windowId: string;
    surfaceId: string;
    status: string;
  }>[];
  frames: ReadonlyMap<string, WindowPlacement>;
  floats: ReadonlyMap<string, boolean>;
}>;

const windowIdFor = (surfaceId: string) => "app:" + surfaceId;

/** Where a new window floats until the person moves it. */
export const cascade = (index: number): WindowPlacement => ({
  x: 24 + index * 40,
  y: 24 + index * 32,
  width: 600,
  height: 480,
});

/** Pure projection of the live desktop into the stored shape. */
export function windowSessionFrom(
  snapshot: WindowSessionSnapshot,
): WindowSession {
  const windows = snapshot.windows.map((item, index) => ({
    surfaceId: item.surfaceId,
    frame: { ...(snapshot.frames.get(item.windowId) ?? cascade(index)) },
    floats: snapshot.floats.get(item.windowId) ?? false,
    minimized: item.status === "minimized",
  }));
  const active = snapshot.windows.find(
    (item) => item.windowId === snapshot.activeWindowId,
  );
  return windowSessionSchema.parse({
    tiled: snapshot.tiled,
    active:
      active &&
      windows.some(
        (item) => item.surfaceId === active.surfaceId && !item.minimized,
      )
        ? active.surfaceId
        : null,
    windows: windows.slice(0, 16),
  });
}

/**
 * The session to store while the stored windows are still reopening. Every
 * App gets ready on its own clock, so a save that held back until the restore
 * ended lost whatever the person opened meanwhile if the page reloaded first.
 * Storing the windows not back yet beside the open ones keeps both: stored
 * order first, then the new windows, with open windows at their current frame.
 */
export function sessionWhileRestoring(
  current: WindowSession,
  stored: WindowSession,
): WindowSession {
  const open = new Map(current.windows.map((item) => [item.surfaceId, item]));
  const storedIds = new Set(stored.windows.map((item) => item.surfaceId));
  const merged = [
    ...stored.windows.map((item) => open.get(item.surfaceId) ?? item),
    ...current.windows.filter((item) => !storedIds.has(item.surfaceId)),
  ];
  // Over the limit, the windows not back yet go first; the open ones stay.
  for (let index = 0; merged.length > 16 && index < merged.length;) {
    if (open.has(merged[index]?.surfaceId ?? "")) index += 1;
    else merged.splice(index, 1);
  }
  return windowSessionSchema.parse({
    tiled: current.tiled,
    active: current.active ?? stored.active,
    windows: merged.slice(0, 16),
  });
}

/** Launches for the stored windows whose Apps are still installed, in order. */
export function restorableLaunches<
  App extends Readonly<{ surfaceId: string; roles: readonly string[] }>,
  Launch,
>(
  session: WindowSession,
  apps: readonly App[],
  launchFor: (app: App) => Launch | null,
): readonly Readonly<{
  launch: Launch;
  frame: WindowPlacement;
  floats: boolean;
  minimized: boolean;
}>[] {
  return session.windows.flatMap((saved) => {
    const app = apps.find(
      (item) =>
        item.surfaceId === saved.surfaceId && !item.roles.includes("shell"),
    );
    const launch = app ? launchFor(app) : null;
    return launch
      ? [
          {
            launch,
            frame: saved.frame,
            floats: saved.floats,
            minimized: saved.minimized,
          },
        ]
      : [];
  });
}

/** The workbench's latest focus request in this page, or null for none yet. */
export type FocusRequest = Readonly<{ windowId: string }> | null;

/** The window to focus now, and the end of every App's own opening. */
export type RestoredWindows = Readonly<{
  focus: string | null;
  settled: Promise<void>;
}>;

/**
 * Reopen the stored windows together and name the window to focus. The
 * restore runs once per page and waits for the stored session, so the person
 * may open or bring forward an App before it starts or while it runs; their
 * latest choice in this page keeps focus over the stored active window.
 *
 * Every window's record exists, and focus is chosen, before this returns: a
 * slow App holds back only its own window. `settled` ends when every App has
 * finished opening and rejects if one could not be released or minimized.
 */
export function restoreWindows<Launch extends Readonly<{ windowId: string }>>(
  launches: readonly Readonly<{ launch: Launch; minimized: boolean }>[],
  storedActive: string | null,
  manager: Readonly<{
    read: () => Readonly<{
      windows: readonly Readonly<{ windowId: string }>[];
    }>;
    open: (launch: Launch) => Promise<void>;
    minimize: (windowId: string) => Promise<void>;
  }>,
  focusRequest: () => FocusRequest,
): RestoredWindows {
  const isOpen = (windowId: string) =>
    manager.read().windows.some((item) => item.windowId === windowId);
  // `open` records its window before it mounts, so every frame appears at once
  // in stored order and each App leases in parallel. A minimize queues behind
  // its own open.
  const reopening: Promise<void>[] = [];
  for (const { launch, minimized } of launches) {
    if (isOpen(launch.windowId)) continue;
    reopening.push(manager.open(launch));
    if (minimized) reopening.push(manager.minimize(launch.windowId));
  }
  const chosen = focusRequest();
  const active = storedActive && windowIdFor(storedActive);
  const focus =
    chosen !== null && isOpen(chosen.windowId)
      ? chosen.windowId
      : active && isOpen(active)
        ? active
        : null;
  return {
    focus,
    settled: Promise.all(reopening).then(() => undefined),
  };
}

/** A saved session and, if it held one, the chat widget Grove's window replaced. */
export type LoadedSession = Readonly<{
  session: WindowSession;
  retiredChat: RetiredChat | null;
}>;

/** What a session saved while the desktop had a chat widget remembers of it. */
export type RetiredChat = Readonly<{
  /** The widget was on screen, not minimized to the top bar. */
  open: boolean;
  /** Where it floated, if the member had moved it. */
  frame: WindowPlacement | null;
}>;

const retiredChatSchema = z.object({
  chatWindow: z
    .object({
      frame: frameSchema.nullable().default(null),
      minimized: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  chat: z.enum(["floating", "pinned"]).optional(),
  chatOpen: z.boolean().optional(),
});

/**
 * Sessions saved while the desktop had a chat widget carry `chatWindow` (or,
 * older still, `chat` and `chatOpen`). The widget is gone, so the stored fields
 * are dropped on the next save; what they said (was it showing, and where) is
 * read here once, for `withGroveWindow`. A session without any of those keys
 * has already been migrated.
 */
function retiredChatOf(stored: unknown): RetiredChat | null {
  const parsed = retiredChatSchema.safeParse(stored);
  if (!parsed.success) return null;
  const { chatWindow, chat, chatOpen } = parsed.data;
  if (chatWindow === undefined && chat === undefined && chatOpen === undefined)
    return null;
  const minimized = chatWindow?.minimized === true || chatOpen === false;
  return { open: !minimized, frame: chatWindow?.frame ?? null };
}

const groveSize = { width: 480, height: 640 };
const groveMargin = 16;

/** Where Quick chat opens Grove: centred in the workspace, floating. */
export function centeredFrame(bounds: {
  width: number;
  height: number;
}): WindowPlacement {
  if (bounds.width <= 0 || bounds.height <= 0) return cascade(0);
  const width = Math.min(groveSize.width, bounds.width - 2 * groveMargin);
  const height = Math.min(groveSize.height, bounds.height - 2 * groveMargin);
  return {
    x: Math.max(0, Math.round((bounds.width - width) / 2)),
    y: Math.max(0, Math.round((bounds.height - height) / 2)),
    width: Math.max(1, width),
    height: Math.max(1, height),
  };
}

/**
 * Where Grove opens on a first launch: at the workspace's far edge, floating,
 * so the App icons at its start stay in view.
 */
export function firstLaunchFrame(bounds: {
  width: number;
  height: number;
}): WindowPlacement {
  const frame = centeredFrame(bounds);
  return {
    ...frame,
    x: Math.max(0, bounds.width - frame.width - groveMargin),
  };
}

/**
 * The windows to restore with Grove in them where it belongs. A member with no
 * stored session whose Team setup is still pending (`onboarding`) is on their
 * first launch: Grove opens beside the App icons, floating, focused, and its first
 * conversation is the setup. A member whose session still
 * held the retired chat widget, showing, gets that chat back as a Grove window
 * at the place it floated, unless a Grove window is already stored.
 */
export function withGroveWindow(
  loaded: LoadedSession | null,
  grove: Readonly<{
    surfaceId: string;
    bounds: { width: number; height: number };
  }> | null,
  onboarding: boolean,
): WindowSession | null {
  if (grove === null) return loaded?.session ?? null;
  if (loaded === null)
    return !onboarding
      ? null
      : {
          tiled: true,
          active: grove.surfaceId,
          windows: [
            {
              surfaceId: grove.surfaceId,
              frame: firstLaunchFrame(grove.bounds),
              floats: true,
              minimized: false,
            },
          ],
        };
  const { session, retiredChat } = loaded;
  if (
    retiredChat === null ||
    !retiredChat.open ||
    session.windows.some((item) => item.surfaceId === grove.surfaceId) ||
    session.windows.length >= 16
  )
    return session;
  return {
    ...session,
    active: session.active ?? grove.surfaceId,
    windows: [
      ...session.windows,
      {
        surfaceId: grove.surfaceId,
        frame: retiredChat.frame ?? centeredFrame(grove.bounds),
        floats: true,
        minimized: false,
      },
    ],
  };
}

/** How long onboarding waits for the Team's setup status before opening Grove anyway. */
const setupWaitMs = 3_000;

/**
 * Where the Team's setup stands, for a first launch:
 * - `pending`: setup is waiting for its first prompt (a status that cannot be
 *   read, or does not answer in time, is reported with its cause and counts as
 *   pending, so a first launch is never left without Grove);
 * - `finished`: nothing to open;
 * - `unknown`: the host does not know yet. A hosted Team's setup begins when its
 *   starter Agent is created, moments after the Team page first loads, so the
 *   first reads say unknown and the next one says pending;
 * - `none`: the host has no setup status.
 */
async function setupStatus(
  setup: WorkbenchSetupPort | undefined,
  onError: (message: string) => void,
): Promise<"pending" | "finished" | "unknown" | "none"> {
  if (setup === undefined) return "none";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const facts = await Promise.race([
      setup.read(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              `The setup status did not answer within ${String(setupWaitMs / 1000)} seconds`,
            ),
          );
        }, setupWaitMs);
      }),
    ]);
    return facts.completion === "pending" || facts.completion === "finished"
      ? facts.completion
      : "unknown";
  } catch (cause) {
    console.error("Setup status could not be read", cause);
    onError(failureMessage("Setup status could not be read", cause));
    return "pending";
  } finally {
    clearTimeout(timer);
  }
}

class WindowSessionError extends Error {
  constructor(
    readonly code: "window_limit" | "invalid_stored_session",
    message: string,
    options: ErrorOptions,
  ) {
    super(message, options);
    this.name = "WindowSessionError";
  }
}

type WindowSessionPart =
  | WindowSession["windows"][number]
  | WindowPlacement
  | readonly string[]
  | undefined;

/** Apply this tab's edits while retaining windows changed only by another tab. */
function mergeWindowSession(
  base: WindowSession | null,
  current: WindowSession,
  remote: WindowSession,
): WindowSession {
  const previous = new Map(base?.windows.map((item) => [item.surfaceId, item]));
  const incoming = new Map(
    current.windows.map((item) => [item.surfaceId, item]),
  );
  const merged = new Map(remote.windows.map((item) => [item.surfaceId, item]));
  // The maintained schema gives these values the same field order.
  const same = (left: WindowSessionPart, right: WindowSessionPart) =>
    JSON.stringify(left) === JSON.stringify(right);
  for (const id of new Set([...previous.keys(), ...incoming.keys()])) {
    const before = previous.get(id),
      next = incoming.get(id);
    if (same(before, next)) continue;
    if (next === undefined) merged.delete(id);
    else {
      const stored = merged.get(id);
      merged.set(
        id,
        before && stored
          ? {
              surfaceId: id,
              frame: same(before.frame, next.frame) ? stored.frame : next.frame,
              floats:
                before.floats === next.floats ? stored.floats : next.floats,
              minimized:
                before.minimized === next.minimized
                  ? stored.minimized
                  : next.minimized,
            }
          : next,
      );
    }
  }
  const common = (value: WindowSession) =>
    value.windows
      .map((item) => item.surfaceId)
      .filter((id) => previous.has(id) && incoming.has(id) && merged.has(id));
  const reordered = base !== null && !same(common(base), common(current));
  const order = reordered
    ? [...current.windows, ...remote.windows]
    : [...merged.values()];
  const windows = [...new Set(order.map((item) => item.surfaceId))].flatMap(
    (id) => {
      const item = merged.get(id);
      return item ? [item] : [];
    },
  );
  const active =
    base?.active === current.active ? remote.active : current.active;
  const parsed = windowSessionSchema.safeParse({
    tiled: base?.tiled === current.tiled ? remote.tiled : current.tiled,
    active:
      active && merged.has(active) && !merged.get(active)?.minimized
        ? active
        : null,
    windows,
  });
  if (!parsed.success)
    throw new WindowSessionError(
      "window_limit",
      "Another tab opened more windows than can be saved together. Close a window and try again.",
      { cause: parsed.error },
    );
  return parsed.data;
}

/**
 * Another tab or device saved first. The Hub's desktop bundles its storage
 * client apart from this shell, so its error is not this module's class: the
 * code says it, not `instanceof`.
 */
function savedElsewhere(cause: unknown): boolean {
  return cause instanceof Error && "code" in cause && cause.code === "conflict";
}

/** How often one save reads and merges again because another tab was first. */
const conflictRetries = 5;

/** Reads, merges and writes through the member's existing storage layer. */
export function createWindowSessionStore(storage: AppStorage) {
  let revision: number | null = null;
  // Keep the tab's projection separate from the canonical merged value. Its
  // next save must not undo remote windows that never appeared in this tab.
  let local: WindowSession | null = null;
  let canonical: WindowSession | null = null;
  let queue: Promise<void> = Promise.resolve();
  return {
    async load(): Promise<LoadedSession | null> {
      const resolved = await storage.read(windowSessionKey);
      revision = resolved.member?.revision ?? null;
      const parsed = windowSessionSchema.safeParse(resolved.member?.value);
      local = canonical = parsed.success ? parsed.data : null;
      return parsed.success
        ? {
            session: parsed.data,
            retiredChat: retiredChatOf(resolved.member?.value),
          }
        : null;
    },
    save(session: WindowSession, seed?: WindowSession): Promise<void> {
      const parsedInput = windowSessionSchema.safeParse(session);
      if (!parsedInput.success) return Promise.reject(parsedInput.error);
      const parsedSeed =
        seed === undefined ? null : windowSessionSchema.safeParse(seed);
      if (parsedSeed !== null && !parsedSeed.success)
        return Promise.reject(parsedSeed.error);
      const initial = parsedSeed?.data ?? null;
      const current = parsedInput.data;
      const write = async () => {
        const attempt = async () => {
          const value = canonical
            ? mergeWindowSession(local ?? initial, current, canonical)
            : current;
          const result = await storage.write({
            key: windowSessionKey,
            scope: "member",
            basedOn: revision,
            value: z.json().parse(value),
          });
          revision = result.revision;
          local = current;
          canonical = value;
        };
        for (let refused = 0; ; refused += 1) {
          try {
            await attempt();
            return;
          } catch (cause) {
            if (!savedElsewhere(cause) || refused === conflictRetries)
              throw cause;
          }
          const resolved = await storage.read(windowSessionKey);
          revision = resolved.member?.revision ?? null;
          const parsed = windowSessionSchema.safeParse(resolved.member?.value);
          canonical = parsed.success ? parsed.data : null;
          if (resolved.member && !parsed.success)
            throw new WindowSessionError(
              "invalid_stored_session",
              "Open windows saved by another tab could not be read. Try saving again.",
              { cause: parsed.error },
            );
          // A real reset removed the remote windows; only this tab's new edits
          // may add them back. Initial absent/malformed data is still replaceable.
          canonical ??= { tiled: true, active: null, windows: [] };
        }
      };
      // A refused save remains visible to its caller and never poisons the queue.
      const saving = queue.then(write, write);
      queue = saving;
      return saving;
    },
  };
}

/** The part of an App the restore reads to find its stored window. */
export type RestorableApp = Readonly<{
  surfaceId: string;
  roles: readonly string[];
}>;

/** Changes settle this long before a save; a failed save waits longer each time. */
const saveDelay = (failures: number): number =>
  failures === 0 ? 400 : Math.min(5_000 * 2 ** (failures - 1), 60_000);

export type WindowSessionInput<App extends RestorableApp = AppDirectoryApp> =
  Readonly<{
    storage: AppStorage;
    /** Host-owned Team completion: a first launch opens Grove while it is pending. */
    setup?: WorkbenchSetupPort | undefined;
    /** What the restore needs of the window manager. */
    manager: Readonly<{
      read: () => Readonly<{
        windows: readonly Readonly<{ windowId: string }>[];
      }>;
      open: (launch: AppLaunchDescriptor) => Promise<void>;
      minimize: (windowId: string) => Promise<void>;
    }>;
    apps: readonly App[] | undefined;
    launchFor: (app: App) => AppLaunchDescriptor | null;
    snapshot: Omit<WindowSessionSnapshot, "frames" | "floats">;
    /** The surface that holds the inbox role: Grove, which opens on a first launch. */
    inboxSurfaceId: string | null;
    /** The workspace, so Grove can open beside the icons on a first launch. */
    bounds: Readonly<{ width: number; height: number }>;
    interacting: boolean;
    /** A phone is always tiled, so it neither reads nor overwrites the choice. */
    phone: boolean;
    onTiledChange: ((tiled: boolean) => void) | undefined;
    focusWindow: (windowId: string) => void;
    /** The workbench's latest focus request, mid-restore ones included. */
    focusRequest: () => FocusRequest;
    /** Shown to the person as a toast; the session is never lost silently. */
    onError: (message: string) => void;
  }>;

/**
 * Restore the member's windows once the App directory is known, then keep
 * the stored session current. Frames seed panes as they register.
 */
export function useWindowSession<App extends RestorableApp>(
  input: WindowSessionInput<App>,
) {
  const latest = useRef(input);
  latest.current = input;
  const seeds = useRef(new Map<string, WindowPlacement>());
  const [store] = useState(() => createWindowSessionStore(input.storage));
  const [restored, setRestored] = useState(false);
  // The stored session is known; saving starts here, not when the restore ends.
  const [loaded, setLoaded] = useState(false);
  // The stored windows, until their reopening has finished.
  const pendingStored = useRef<WindowSession | null>(null);
  // Automatic setup placement is a baseline, not a user move over another tab.
  const automaticSeed = useRef<WindowSession | null>(null);
  const started = useRef(false);
  // A first launch whose Grove is not installed yet.
  const [awaitingGrove, setAwaitingGrove] = useState(false);
  // A first launch on a host that does not know yet whether setup begins.
  const [awaitingSetup, setAwaitingSetup] = useState(false);
  const groveRequested = useRef(false);
  const preferredTiled = useRef(true);
  // Which windows float over the tiles: seeded from the stored session, then
  // whatever the person chooses.
  const floatSeeds = useRef(new Map<string, boolean>());
  const [chosenFloats, setChosenFloats] = useState<
    ReadonlyMap<string, boolean>
  >(new Map());
  const setWindowFloats = useCallback((windowId: string, floats: boolean) => {
    setChosenFloats((current) => new Map(current).set(windowId, floats));
  }, []);
  const ready = input.apps !== undefined;
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    void (async () => {
      try {
        const read = await store.load();
        const status =
          read === null
            ? await setupStatus(latest.current.setup, (message) => {
                latest.current.onError(message);
              })
            : "none";
        const firstLaunch = status === "pending";
        // Not spent: the first launch waits for the host's setup to begin.
        if (status === "unknown") setAwaitingSetup(true);
        const current = latest.current;
        // Grove installs in the background on a new trial: a first launch
        // that finds no Grove yet opens it once it is there.
        const onboarding = firstLaunch && current.inboxSurfaceId !== null;
        if (firstLaunch && !onboarding) setAwaitingGrove(true);
        const stored = withGroveWindow(
          read,
          current.inboxSurfaceId === null
            ? null
            : { surfaceId: current.inboxSurfaceId, bounds: current.bounds },
          onboarding,
        );
        pendingStored.current = stored;
        if (read === null) automaticSeed.current = stored;
        setLoaded(true);
        if (!stored || !current.apps) return;
        // A first launch has no stored choice: it keeps the host's tiling.
        if (read !== null) {
          preferredTiled.current = stored.tiled;
          current.onTiledChange?.(stored.tiled);
        }
        const launches = restorableLaunches(
          stored,
          current.apps,
          current.launchFor,
        );
        for (const { launch, frame, floats } of launches) {
          seeds.current.set(launch.windowId, frame);
          floatSeeds.current.set(launch.windowId, floats);
        }
        const { focus, settled } = restoreWindows(
          launches,
          stored.active,
          current.manager,
          current.focusRequest,
        );
        // `focusWindow` raises the window now and moves keyboard focus into
        // its pane on the next animation frame, once the pane has rendered.
        if (focus) latest.current.focusWindow(focus);
        // Every window exists now: what the restore still waits for is each
        // App's own opening, which setup and saving do not depend on.
        pendingStored.current = null;
        setRestored(true);
        await settled;
      } catch (cause) {
        console.error("Open windows could not be restored", cause);
        latest.current.onError(
          failureMessage("Your open windows could not be restored", cause),
        );
      } finally {
        pendingStored.current = null;
        setLoaded(true);
        setRestored(true);
      }
    })();
  }, [ready, store]);
  const { snapshot, interacting, phone } = input;
  const { inboxSurfaceId, apps, launchFor, manager, bounds } = input;
  // The host's setup begins after the page loads (a hosted Team's starter is
  // made a moment later): hear it, then open Grove as for any pending setup.
  const setupPort = input.setup;
  useEffect(() => {
    if (!awaitingSetup || !restored || setupPort === undefined) return;
    let current = true;
    let reported = false;
    const check = () =>
      setupPort.read().then(
        (facts) => {
          if (!current) return;
          if (facts.completion === "pending") {
            setAwaitingSetup(false);
            setAwaitingGrove(true);
          } else if (facts.completion === "finished") setAwaitingSetup(false);
        },
        (cause: unknown) => {
          if (!current || reported) return;
          reported = true;
          console.error("Setup status could not be refreshed", cause);
          latest.current.onError(
            failureMessage("Setup status could not be refreshed", cause),
          );
        },
      );
    const stop = setupPort.subscribe(() => {
      void check();
    });
    void check();
    return () => {
      current = false;
      stop();
    };
  }, [awaitingSetup, restored, setupPort]);
  useEffect(() => {
    if (!awaitingGrove || !restored || inboxSurfaceId === null) return;
    // The person's window can arrive before the cancellation effect below.
    if (manager.read().windows.length > 0) return;
    const grove = apps?.find((app) => app.surfaceId === inboxSurfaceId);
    const launch = grove && launchFor(grove);
    if (!launch || groveRequested.current) return;
    groveRequested.current = true;
    automaticSeed.current = withGroveWindow(
      null,
      { surfaceId: inboxSurfaceId, bounds },
      true,
    );
    seeds.current.set(launch.windowId, firstLaunchFrame(bounds));
    floatSeeds.current.set(launch.windowId, true);
    const requestedFocus = latest.current.focusRequest();
    manager.open(launch).then(
      () => {
        if (latest.current.focusRequest() === requestedFocus)
          latest.current.focusWindow(launch.windowId);
      },
      (cause: unknown) => {
        console.error("Grove could not be opened on the first launch", cause);
        latest.current.onError(
          failureMessage("Grove could not be opened", cause),
        );
      },
    );
  }, [
    awaitingGrove,
    restored,
    inboxSurfaceId,
    apps,
    launchFor,
    manager,
    bounds,
  ]);
  // Where each window floats: restored positions, then whatever panes report.
  const [reported, setReported] = useState<
    ReadonlyMap<string, WindowPlacement>
  >(new Map());
  const reportFrame = useCallback(
    (windowId: string, frame: WindowPlacement) => {
      setReported((current) => {
        const known = current.get(windowId);
        if (
          known?.x === frame.x &&
          known.y === frame.y &&
          known.width === frame.width &&
          known.height === frame.height
        )
          return current;
        return new Map(current).set(windowId, frame);
      });
    },
    [],
  );
  const session = windowSessionFrom({
    ...snapshot,
    frames: new Map([...seeds.current, ...reported]),
    floats: new Map([...floatSeeds.current, ...chosenFloats]),
    tiled: phone ? preferredTiled.current : snapshot.tiled,
  });
  // Until the stored windows are back, store them beside the open ones.
  const stored = restored ? null : pendingStored.current;
  const toSave = stored ? sessionWhileRestoring(session, stored) : session;
  const body = JSON.stringify(toSave);
  const saved = useRef<string | null>(null);
  const hasWindows = toSave.windows.length > 0;
  useEffect(() => {
    if (awaitingGrove && hasWindows) setAwaitingGrove(false);
    // The person opened something meanwhile: setup no longer waits on them.
    if (awaitingSetup && hasWindows) setAwaitingSetup(false);
  }, [awaitingGrove, awaitingSetup, hasWindows]);
  // A first launch still waiting for Grove has nothing to save yet, and must
  // not spend the member's first launch on an empty session.
  const savable = loaded && (hasWindows || !(awaitingGrove || awaitingSetup));
  const [failures, setFailures] = useState(0);
  const save = () => {
    if (!savable || saved.current === body) return;
    saved.current = body;
    store.save(toSave, automaticSeed.current ?? undefined).then(
      () => {
        setFailures(0);
      },
      (cause: unknown) => {
        saved.current = null;
        console.error("Open windows were not saved", cause);
        // The next attempt follows by itself; say it once, not at every one.
        if (failures === 0)
          latest.current.onError(
            failureMessage("Your open windows could not be saved", cause),
          );
        setFailures(failures + 1);
      },
    );
  };
  const saveNow = useRef(save);
  saveNow.current = save;
  useEffect(() => {
    if (!savable || interacting || saved.current === body) return;
    const timer = setTimeout(() => {
      saveNow.current();
    }, saveDelay(failures));
    return () => {
      clearTimeout(timer);
    };
  }, [body, interacting, savable, failures]);
  useEffect(() => {
    // A closing or reloading tab runs no more timers. Capture runs before the
    // host's own `pagehide` listener takes this desktop down.
    const leaving = () => {
      saveNow.current();
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") saveNow.current();
    };
    window.addEventListener("pagehide", leaving, { capture: true });
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leaving, { capture: true });
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  /** Where the next open of this window floats: the frame and floating are seeded. */
  const placeFloating = useCallback(
    (windowId: string, frame: WindowPlacement) => {
      seeds.current.set(windowId, frame);
      floatSeeds.current.set(windowId, true);
    },
    [],
  );
  return {
    placeFloating,
    floatsOf: (windowId: string): boolean =>
      chosenFloats.get(windowId) ?? floatSeeds.current.get(windowId) ?? false,
    setWindowFloats,
    reportFrame,
    seedFrame: (windowId: string): WindowPlacement | undefined =>
      seeds.current.get(windowId),
  };
}
