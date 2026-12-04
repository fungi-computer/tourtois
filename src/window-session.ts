import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { AppSetup } from "@fungi.computer/agar";
import { failureMessage } from "@fungi.computer/agar/errors";
import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
import { AppStorageError, type AppStorage } from "@fungi.computer/agar/storage";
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

/**
 * The desktop chat, an ordinary window: whether it floats over the tiles (the
 * default) or tiles with the rest, the frame it was left at while it floats,
 * and whether it is minimized to its Sprite in the top bar.
 */
const chatWindowSchema = z.object({
  /** Absent until the member chooses; host defaults are never preferences. */
  floats: z.boolean().optional(),
  /** Where it floats; null until the person moves it, then the default place. */
  frame: frameSchema.nullable().default(null),
  minimized: z.boolean().optional(),
  /**
   * The Agent the chat last belonged to in this Team, so a return visit draws
   * its name and Sprite before the chat frame has loaded. A hint only: the
   * frame's own answer replaces it, and a record the directory no longer has
   * is ignored.
   */
  agentId: z.string().min(1).nullable().default(null),
});
export type ChatWindow = z.infer<typeof chatWindowSchema> & {
  floats: boolean;
  minimized: boolean;
};

/** A new member's chat: floating, at its default place, open. */
export const defaultChatWindow: ChatWindow = {
  floats: true,
  frame: null,
  minimized: false,
  agentId: null,
};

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

/**
 * Sessions saved before the chat was a window kept `chat` ("floating" or
 * "pinned") and `chatOpen`, and no `chatWindow`. The one read-side mapping:
 * floating is `floats`, pinned is tiled, and an open panel is a chat that is
 * not minimized. A session with neither leaves the choice to the default.
 */
const olderSessionSchema = z
  .object({
    ...sessionBase,
    chat: z.enum(["floating", "pinned"]).optional(),
    chatOpen: z.boolean().optional(),
  })
  .transform(({ chat, chatOpen, ...rest }) => ({
    ...rest,
    chatWindow:
      chat === undefined && chatOpen === undefined
        ? null
        : chatWindowSchema.parse({
            floats: chat !== "pinned",
            minimized: chatOpen === false,
          }),
  }));

/** What is stored and written: always the chat window's own shape. */
export const windowSessionSchema = z.union([
  z.object({
    ...sessionBase,
    /** The chat record; defaults stay absent even when its Agent/frame is saved. */
    chatWindow: chatWindowSchema.nullable(),
  }),
  olderSessionSchema,
]);

export type WindowSession = z.output<typeof windowSessionSchema>;
export type WindowPlacement = z.infer<typeof frameSchema>;

/** What the shell reads from layout and windows to describe the session. */
export type WindowSessionSnapshot = Readonly<{
  tiled: boolean;
  chatWindow: WindowSession["chatWindow"];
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
    chatWindow: snapshot.chatWindow,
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
 * The session to store while the stored windows are still reopening. A reopen
 * waits for each App to get ready, so a save that held back until the restore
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
    chatWindow: current.chatWindow,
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

/**
 * Reopen the stored windows one by one and name the window to focus. The
 * restore runs once per page and waits for the stored session, so the person
 * may open or bring forward an App before it starts or while it runs; their
 * latest choice in this page keeps focus over the stored active window.
 */
export async function restoreWindows<
  Launch extends Readonly<{ windowId: string }>,
>(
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
): Promise<string | null> {
  const isOpen = (windowId: string) =>
    manager.read().windows.some((item) => item.windowId === windowId);
  for (const { launch, minimized } of launches) {
    if (isOpen(launch.windowId)) continue;
    await manager.open(launch);
    if (minimized) await manager.minimize(launch.windowId);
  }
  const chosen = focusRequest();
  if (chosen !== null && isOpen(chosen.windowId)) return chosen.windowId;
  const active = storedActive && windowIdFor(storedActive);
  return active && isOpen(active) ? active : null;
}

/** Reads and writes the session through the member's storage layer. */
export function createWindowSessionStore(storage: AppStorage) {
  let revision: number | null = null;
  let queue: Promise<void> = Promise.resolve();
  return {
    async load(): Promise<WindowSession | null> {
      const resolved = await storage.read(windowSessionKey);
      revision = resolved.member?.revision ?? null;
      const parsed = windowSessionSchema.safeParse(resolved.member?.value);
      return parsed.success ? parsed.data : null;
    },
    save(session: WindowSession): Promise<void> {
      const attempt = async () => {
        const result = await storage.write({
          key: windowSessionKey,
          scope: "member",
          basedOn: revision,
          value: z.json().parse(session),
        });
        revision = result.revision;
      };
      const write = async () => {
        try {
          await attempt();
        } catch (cause) {
          // Another tab saved first. This tab's state is the current one, so
          // take the stored revision and save over it once; anything else is a
          // real failure.
          if (!(cause instanceof AppStorageError) || cause.code !== "conflict")
            throw cause;
          const resolved = await storage.read(windowSessionKey);
          revision = resolved.member?.revision ?? null;
          await attempt();
        }
      };
      // Each save waits for the previous one to settle, then runs; the caller
      // of a failed save receives that failure.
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

export type WindowSessionInput<App extends RestorableApp = AppDirectoryApp> =
  Readonly<{
    storage: AppStorage;
    /** Host-owned Team completion, separate from the member’s window preferences. */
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
    snapshot: Omit<WindowSessionSnapshot, "frames" | "floats" | "chatWindow">;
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

/** How long the chat waits for the stored session before it floats anyway. */
const chatPlacementWaitMs = 3_000;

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
  const started = useRef(false);
  const preferredTiled = useRef(true);
  // The desktop's chat window: unknown until the stored session is read, so the
  // desktop draws no chat first and swaps it; a choice made before then is
  // never overwritten by what was stored.
  const [chatWindow, setChatWindow] = useState<
    WindowSession["chatWindow"] | undefined
  >(undefined);
  const changedChat = useRef<Partial<ChatWindow>>({});
  const changeChat = useCallback((change: Partial<ChatWindow>) => {
    changedChat.current = { ...changedChat.current, ...change };
    setChatWindow((current) => ({
      frame: null,
      agentId: null,
      ...current,
      ...change,
    }));
  }, []);
  const [completion, setCompletion] = useState<AppSetup["completion"]>();
  const setup = input.setup;
  useEffect(() => {
    if (setup === undefined) return;
    let current = true;
    let reportedFailure = false;
    const refresh = async () => {
      try {
        const facts = await setup.read();
        if (current) setCompletion(facts.completion);
      } catch (cause) {
        if (!current || reportedFailure) return;
        reportedFailure = true;
        console.error("Setup status could not be refreshed", cause);
        latest.current.onError(
          failureMessage("Setup status could not be refreshed", cause),
        );
      }
    };
    const stop = setup.subscribe(() => {
      void refresh();
    });
    void refresh();
    return () => {
      current = false;
      stop();
    };
  }, [setup]);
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
  // A load that never settles must not hide the chat, which onboarding relies
  // on: after a bounded wait it floats, as for a member with no stored choice.
  useEffect(() => {
    const timer = setTimeout(() => {
      setChatWindow((current) => current ?? null);
    }, chatPlacementWaitMs);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    void (async () => {
      try {
        const stored = await store.load();
        pendingStored.current = stored;
        setLoaded(true);
        const current = latest.current;
        setChatWindow(
          Object.keys(changedChat.current).length === 0
            ? (stored?.chatWindow ?? null)
            : {
                frame: null,
                agentId: null,
                ...stored?.chatWindow,
                ...changedChat.current,
              },
        );
        if (!stored || !current.apps) return;
        preferredTiled.current = stored.tiled;
        current.onTiledChange?.(stored.tiled);
        const launches = restorableLaunches(
          stored,
          current.apps,
          current.launchFor,
        );
        for (const { launch, frame, floats } of launches) {
          seeds.current.set(launch.windowId, frame);
          floatSeeds.current.set(launch.windowId, floats);
        }
        const focused = await restoreWindows(
          launches,
          stored.active,
          current.manager,
          current.focusRequest,
        );
        if (focused) latest.current.focusWindow(focused);
      } catch (cause) {
        console.error("Open windows could not be restored", cause);
        latest.current.onError(
          failureMessage("Your open windows could not be restored", cause),
        );
      } finally {
        setChatWindow((current) => current ?? null);
        pendingStored.current = null;
        setLoaded(true);
        setRestored(true);
      }
    })();
  }, [ready, store]);
  const { snapshot, interacting, phone } = input;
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
    chatWindow: chatWindow ?? null,
    frames: new Map([...seeds.current, ...reported]),
    floats: new Map([...floatSeeds.current, ...chosenFloats]),
    tiled: phone ? preferredTiled.current : snapshot.tiled,
  });
  // Until the stored windows are back, store them beside the open ones.
  const stored = restored ? null : pendingStored.current;
  const toSave = stored ? sessionWhileRestoring(session, stored) : session;
  const body = JSON.stringify(toSave);
  const pending = useRef(toSave);
  pending.current = toSave;
  const saved = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || interacting || saved.current === body) return;
    const timer = setTimeout(() => {
      saved.current = body;
      void store.save(pending.current).catch((cause: unknown) => {
        saved.current = null;
        console.error("Open windows were not saved", cause);
        latest.current.onError(
          failureMessage("Your open windows could not be saved", cause),
        );
      });
    }, 400);
    return () => {
      clearTimeout(timer);
    };
  }, [body, interacting, loaded, store]);
  // Setup supplies defaults, never persisted choices. Its float/open defaults
  // currently match the ordinary chat defaults; completion alone changes no UI.
  const defaults =
    completion === "pending"
      ? { ...defaultChatWindow, floats: true, minimized: false }
      : defaultChatWindow;
  return {
    chatWindow:
      chatWindow === undefined
        ? undefined
        : {
            ...defaults,
            ...chatWindow,
            floats: chatWindow?.floats ?? defaults.floats,
            minimized: chatWindow?.minimized ?? defaults.minimized,
          },
    changeChat,
    floatsOf: (windowId: string): boolean =>
      chosenFloats.get(windowId) ?? floatSeeds.current.get(windowId) ?? false,
    setWindowFloats,
    reportFrame,
    seedFrame: (windowId: string): WindowPlacement | undefined =>
      seeds.current.get(windowId),
  };
}
