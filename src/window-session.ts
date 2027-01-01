import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { z } from "zod";
import { failureMessage } from "@fungi.computer/agar/errors";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
import type { InstallingApp } from "@fungi.computer/nacre/workbench-directory";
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
  /** The surface whose window was maximized, if one was. */
  zoomed: z.string().exactOptional(),
  /** Open windows in tiling order, minimized ones included. */
  windows: z.array(savedWindowSchema).max(16),
  /** The surfaces stacked over the other tiles, front last. */
  stacking: z.array(z.string().min(1)).max(16).default([]),
};

/** What is stored and written: the member's open windows. */
export const windowSessionSchema = z.object(sessionBase);

export type WindowSession = z.output<typeof windowSessionSchema>;
export type WindowPlacement = z.infer<typeof frameSchema>;

/** JSON omits an absent zoom instead of storing an undefined value. */
function withZoom(
  session: WindowSession,
  zoomed: string | undefined,
): WindowSession {
  const next = { ...session };
  const active = session.windows.find(
    (item) => item.surfaceId === session.active,
  );
  const zoom = session.windows.find((item) => item.surfaceId === zoomed);
  if (
    zoomed === undefined ||
    !zoom ||
    zoom.minimized ||
    (active !== undefined && active.surfaceId !== zoomed && !active.floats)
  )
    delete next.zoomed;
  else next.zoomed = zoomed;
  return next;
}

/** What the shell reads from layout and windows to describe the session. */
export type WindowSessionSnapshot = Readonly<{
  tiled: boolean;
  activeWindowId: string | null;
  zoomedWindowId: string | null;
  /** Window ids stacked over the other tiles, front last. */
  stacking: readonly string[];
  windows: readonly Readonly<{
    windowId: string;
    surfaceId: string;
    status: string;
  }>[];
  frames: ReadonlyMap<string, WindowPlacement>;
  floats: ReadonlyMap<string, boolean>;
}>;

const windowIdFor = (surfaceId: string) => "app:" + surfaceId;

/** A phone presents one tile but keeps the desktop's saved layout choices. */
function snapshotForDevice(
  snapshot: WindowSessionSnapshot,
  phone: boolean,
  desktop: Pick<
    WindowSessionSnapshot,
    "tiled" | "stacking" | "zoomedWindowId" | "activeWindowId"
  >,
): WindowSessionSnapshot {
  if (!phone) return snapshot;
  return {
    ...snapshot,
    ...desktop,
    // Without a desktop zoom, focus still follows the phone's current tile.
    activeWindowId:
      desktop.zoomedWindowId === null
        ? snapshot.activeWindowId
        : desktop.activeWindowId,
  };
}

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
  const zoomed = snapshot.windows.find(
    (item) =>
      item.windowId === snapshot.zoomedWindowId && item.status !== "minimized",
  );
  return windowSessionSchema.parse({
    tiled: snapshot.tiled,
    ...(zoomed && { zoomed: zoomed.surfaceId }),
    active:
      active &&
      windows.some(
        (item) => item.surfaceId === active.surfaceId && !item.minimized,
      )
        ? active.surfaceId
        : null,
    windows: windows.slice(0, 16),
    stacking: snapshot.stacking
      .flatMap((windowId) => {
        const stacked = snapshot.windows.find(
          (item) => item.windowId === windowId,
        );
        return stacked ? [stacked.surfaceId] : [];
      })
      .slice(-16),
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
  return windowSessionSchema.parse(
    withZoom(
      {
        tiled: current.tiled,
        active: current.active ?? stored.active,
        windows: merged.slice(0, 16),
        // What the person stacked since stands over what is not back yet.
        stacking: [
          ...stored.stacking.filter((id) => !current.stacking.includes(id)),
          ...current.stacking,
        ].slice(-16),
      },
      current.zoomed ?? stored.zoomed,
    ),
  );
}

/** The stored session without the windows the person has since closed. */
function withoutClosed(
  stored: WindowSession,
  closed: ReadonlySet<string>,
): WindowSession {
  return closed.size === 0
    ? stored
    : {
        ...withZoom(
          stored,
          stored.zoomed !== undefined && closed.has(stored.zoomed)
            ? undefined
            : stored.zoomed,
        ),
        active:
          stored.active !== null && closed.has(stored.active)
            ? null
            : stored.active,
        windows: stored.windows.filter((item) => !closed.has(item.surfaceId)),
        stacking: stored.stacking.filter((id) => !closed.has(id)),
      };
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
const centeredMargin = 16;

/** The centre of the workspace, where Quick chat opens Grove, floating. */
export function centeredFrame(
  bounds: { width: number; height: number },
  size = groveSize,
): WindowPlacement {
  if (bounds.width <= 0 || bounds.height <= 0) return cascade(0);
  const width = Math.min(size.width, bounds.width - 2 * centeredMargin);
  const height = Math.min(size.height, bounds.height - 2 * centeredMargin);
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
    x: Math.max(0, bounds.width - frame.width - centeredMargin),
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
          stacking: [],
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

/** How long a first launch names its wait before it stops claiming one. */
const firstChatWaitMs = 90_000;

/**
 * What a first launch whose Grove window is not open yet waits for, in the
 * order it can tell: Grove's install, then the host's setup (the starter Agent
 * is made), then the window. Only a Team seen setting up its Apps has such a
 * wait; it stops once Grove's own setup failed, or after
 * {@link firstChatWaitMs}, so a wait that will not end is never claimed.
 */
function useFirstChatWait({
  awaitingGrove,
  awaitingSetup,
  inboxSurfaceId,
  installing = [],
}: {
  awaitingGrove: boolean;
  awaitingSetup: boolean;
  inboxSurfaceId: string | null;
  installing: readonly InstallingApp[] | undefined;
}): string | null {
  const waiting = awaitingGrove || awaitingSetup;
  const settingUp = installing.some((app) => app.state === "installing");
  // The Apps can all be in before the host's setup begins: the wait goes on.
  const [seen, setSeen] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (waiting && settingUp) setSeen(true);
  }, [waiting, settingUp]);
  useEffect(() => {
    if (!seen || !waiting) return;
    const timer = setTimeout(() => {
      setGaveUp(true);
    }, firstChatWaitMs);
    return () => {
      clearTimeout(timer);
    };
  }, [seen, waiting]);
  const failed = installing.some(
    (app) => app.displayName === "Grove" && app.state !== "installing",
  );
  if (!waiting || !(seen || settingUp) || failed || gaveUp) return null;
  if (inboxSurfaceId === null) return "Installing Grove…";
  return awaitingGrove ? "Opening your first chat…" : "Waking Shiitake…";
}

/** How long onboarding waits for the Team's setup status before opening Grove anyway. */
const setupWaitMs = 3_000;
/** How long a status that never answered holds Grove back before it opens. */
const setupOpenMs = 10_000;
/** The longest pause between two reads of a status that has not answered. */
const setupRetryMs = 30_000;

/**
 * Where the Team's setup stands, for a first launch:
 * - `pending`: setup is waiting for its first prompt (a status that cannot be
 *   read is reported with its cause and counts as pending, so a first launch is
 *   never left without Grove);
 * - `finished`: nothing to open;
 * - `unknown`: the host does not know yet. A hosted Team's setup begins when its
 *   starter Agent is created, moments after the Team page first loads, so the
 *   first reads say unknown and the next one says pending;
 * - `silent`: nothing answered in time. It is logged and read again, and Grove
 *   opens anyway once it has been silent for too long;
 * - `none`: the host has no setup status.
 */
async function setupStatus(
  setup: WorkbenchSetupPort | undefined,
  onError: (message: string) => void,
): Promise<"pending" | "finished" | "unknown" | "silent" | "none"> {
  if (setup === undefined) return "none";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const facts = await Promise.race([
      setup.read(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          resolve(null);
        }, setupWaitMs);
      }),
    ]);
    if (facts === null) {
      console.warn(
        `The setup status did not answer within ${String(setupWaitMs / 1000)} seconds`,
      );
      return "silent";
    }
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
  // This tab's stacking wins when it changed; windows only the other tab has
  // stay beneath it.
  const stacking = same(base?.stacking, current.stacking)
    ? remote.stacking
    : [
        ...remote.stacking.filter((id) => !incoming.has(id)),
        ...current.stacking,
      ];
  const zoomed =
    base?.zoomed === current.zoomed ? remote.zoomed : current.zoomed;
  const parsed = windowSessionSchema.safeParse(
    withZoom(
      {
        tiled: base?.tiled === current.tiled ? remote.tiled : current.tiled,
        active:
          active && merged.has(active) && !merged.get(active)?.minimized
            ? active
            : null,
        windows,
        stacking: stacking.filter((id) => merged.has(id)).slice(-16),
      },
      zoomed !== undefined &&
        merged.has(zoomed) &&
        !merged.get(zoomed)?.minimized
        ? zoomed
        : undefined,
    ),
  );
  if (!parsed.success)
    throw new WindowSessionError(
      "window_limit",
      "Another tab opened more windows than can be saved together. Close a window and try again.",
      { cause: parsed.error },
    );
  return parsed.data;
}

const writeIds = defineIdFamily({
  family: "tourtois-window-session",
  version: 1,
  kinds: { write: { prefix: "write" } },
});

/** Whether a write's outcome is unknown: it was sent and no answer came back. */
function answerLost(cause: unknown): boolean {
  return (
    cause instanceof Error && "code" in cause && cause.code === "unavailable"
  );
}

/**
 * Another tab or device saved first. The Hub's desktop bundles its storage
 * client apart from this shell, so its error is not this module's class: the
 * code says it, not `instanceof`.
 */
function savedElsewhere(cause: unknown): boolean {
  return cause instanceof Error && "code" in cause && cause.code === "conflict";
}

/** The storage client's refusal, as far as it names the fields it refused. */
const refusedFields = z.object({
  code: z.literal("invalid"),
  cause: z.object({
    issue: z.object({
      issues: z.array(z.object({ path: z.array(z.unknown()) })),
    }),
  }),
});

/**
 * A host from before writes were named refuses the name itself. Trying again
 * cannot help: the host needs updating.
 */
function refusedByOlderHost(cause: unknown): boolean {
  const refusal = refusedFields.safeParse(cause);
  return (
    refusal.success &&
    refusal.data.cause.issue.issues.some(
      ({ path }) => path[0] === "writeId" || path[0] === "follows",
    )
  );
}

const olderHostMessage =
  "This Oyster is older than its desktop, so window changes aren't kept. Update Oyster.";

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
  // The newest write sent without an answer: it may or may not have landed.
  let unanswered: Readonly<{
    id: string;
    current: WindowSession;
    value: WindowSession;
  }> | null = null;
  // Saves by the order they were asked for: the newest one sent and answered.
  let asked = 0;
  let sent = 0;
  let answered = 0;
  let sendNewest: (() => Promise<void>) | null = null;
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
      const order = ++asked;
      const write = async () => {
        // A newer save left first, and it carries everything this one does.
        if (order < sent) return;
        sent = order;
        const attempt = async () => {
          const before = unanswered;
          const base = before?.current ?? local ?? initial;
          const remote = before?.value ?? canonical;
          const value = remote
            ? mergeWindowSession(base, current, remote)
            : current;
          const id = writeIds.write.generate();
          const input = {
            key: windowSessionKey,
            scope: "member" as const,
            basedOn: revision,
            value: z.json().parse(value),
            writeId: id,
          };
          const mine = { id, current, value };
          unanswered = mine;
          let result;
          try {
            result = await storage.write(
              before === null ? input : { ...input, follows: before.id },
            );
          } catch (cause) {
            // A refusal settles this write: it did not land.
            if (unanswered === mine && !answerLost(cause))
              unanswered = savedElsewhere(cause) ? null : before;
            throw cause;
          }
          if (unanswered === mine) unanswered = null;
          if (order < answered) return;
          answered = order;
          revision = result.revision;
          local = current;
          canonical = value;
        };
        for (let refused = 0; ; refused += 1) {
          try {
            await attempt();
            return;
          } catch (cause) {
            if (!savedElsewhere(cause)) throw cause;
            // Refused because a newer save of this tab arrived first.
            if (order < sent) return;
            if (refused === conflictRetries) throw cause;
          }
          const resolved = await storage.read(windowSessionKey);
          // A newer save left while this one was reading; it carries this one.
          if (order < sent) return;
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
          canonical ??= {
            tiled: true,
            active: null,
            windows: [],
            stacking: [],
          };
        }
      };
      // A refused save remains visible to its caller and never poisons the queue.
      let deliver: (outcome: Promise<void>) => void = () => undefined;
      const answer = new Promise<void>((resolve) => {
        deliver = resolve;
      });
      let dispatched = false;
      const send = () => {
        if (!dispatched) {
          dispatched = true;
          deliver(write());
        }
        return Promise.allSettled([answer]).then(() => undefined);
      };
      sendNewest = send;
      queue = queue.then(send);
      return answer;
    },
    /**
     * Send the newest save now, ahead of any still unanswered: a page that is
     * leaving gets no later chance.
     */
    flush(): void {
      void sendNewest?.();
    },
  };
}

/** The part of an App the restore reads to find its stored window. */
export type RestorableApp = Readonly<{
  surfaceId: string;
  roles: readonly string[];
}>;

/**
 * What a person changes in one act: the tiling choice, which windows are open
 * and in what order, and whether each floats or is minimized. Frames and focus
 * move continuously and are not part of it.
 */
const arrangementOf = (session: WindowSession): string =>
  JSON.stringify([
    session.tiled,
    session.zoomed ?? null,
    session.stacking,
    session.windows.map((item) => [
      item.surfaceId,
      item.floats,
      item.minimized,
    ]),
  ]);

/**
 * Frames and focus settle this long before a save (a new arrangement is saved
 * at once); a failed save waits longer each time.
 */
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
    /** Starter Apps the host is still setting up. */
    installing?: readonly InstallingApp[] | undefined;
    /** The workspace, so Grove can open beside the icons on a first launch. */
    bounds: Readonly<{ width: number; height: number }>;
    /** Give the layout the kept stacking before the windows' panes exist. */
    restoreStacking: (windowIds: readonly string[]) => void;
    interacting: boolean;
    /** Maximize once the window's pane is registered; null restores all. */
    zoom: (windowId: string | null) => void;
    /** A phone is always tiled, so it neither reads nor overwrites the choice. */
    phone: boolean;
    onTiledChange: ((tiled: boolean) => void) | undefined;
    focusWindow: (windowId: string) => void;
    /** The workbench's latest focus request, mid-restore ones included. */
    focusRequest: () => FocusRequest;
    /** Shown to the person as a toast; the session is never lost silently. */
    onError: (message: string) => void;
  }>;

/** A newer open-window choice supersedes the stored desktop maximize. */
function zoomForRestore(
  stored: WindowSession,
  current: Pick<WindowSessionInput, "phone" | "manager">,
  asked: string | undefined,
): string | null {
  const zoomed =
    stored.zoomed === undefined ? undefined : windowIdFor(stored.zoomed);
  const chosenOther =
    asked !== zoomed &&
    current.manager.read().windows.some((item) => item.windowId === asked);
  return zoomed !== undefined && !current.phone && !chosenOther ? zoomed : null;
}

/** What widening changes in the layout; null leaves the person's view alone. */
function zoomOnWidening(
  snapshot: WindowSessionInput["snapshot"],
  preferred: string | null,
  floats: (windowId: string) => boolean,
): Readonly<{ zoom: string | null; focus: string | null }> | null {
  const { activeWindowId: active, tiled, windows } = snapshot;
  const shown = windows.some(
    (item) => item.windowId === preferred && item.status !== "minimized",
  );
  const zoom = shown ? preferred : null;
  if (zoom === snapshot.zoomedWindowId) return null;
  if (zoom === null || active === null || active === zoom)
    return { zoom, focus: zoom };
  // Another window brought forward at phone width is the newer choice, unless
  // it floats over the maximized one. Only a tiled desktop has such windows.
  return tiled && floats(active) ? { zoom, focus: active } : null;
}

/** Seed Grove if needed, exclude closed windows, then normalize active/zoom. */
function sessionForRestore(
  read: LoadedSession | null,
  current: Pick<WindowSessionInput, "inboxSurfaceId" | "bounds">,
  onboarding: boolean,
  closed: ReadonlySet<string>,
): WindowSession | null {
  const wanted = withGroveWindow(
    read,
    current.inboxSurfaceId === null
      ? null
      : { surfaceId: current.inboxSurfaceId, bounds: current.bounds },
    onboarding,
  );
  if (wanted === null) return null;
  const kept = withoutClosed(wanted, closed);
  return withZoom(kept, kept.zoomed);
}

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
  // A first launch whose setup status has not answered at all yet.
  const [setupSilent, setSetupSilent] = useState(false);
  const awaitingSetupRef = useRef(awaitingSetup);
  awaitingSetupRef.current = awaitingSetup;
  const groveRequested = useRef(false);
  const preferredTiled = useRef(true);
  // A phone stacks nothing: it keeps the desktop's order as it was.
  const preferredStacking = useRef<readonly string[]>([]);
  // A phone's one-pane layout does not change the desktop's maximize.
  const preferredZoom = useRef<string | null>(null);
  const preferredActive = useRef<string | null>(null);
  // Which windows float over the tiles: seeded from the stored session, then
  // whatever the person chooses.
  const floatSeeds = useRef(new Map<string, boolean>());
  const [chosenFloats, setChosenFloats] = useState<
    ReadonlyMap<string, boolean>
  >(new Map());
  // The stored maximized window, until its pane is there to take the zoom. A
  // phone sets no such wish: its choice stays in `preferredZoom` until the page
  // is wide again.
  const [zoomWanted, setZoomWanted] = useState<
    Readonly<{ windowId: string; focus: FocusRequest }> | undefined
  >(undefined);
  // Focusing renders at once, before React clears the wish above: without this
  // the next render gave the turn back again, without end.
  const zoomSettled = useRef(false);
  // At phone width the layout's maximize is the phone's own. This stays set
  // until the desktop's choice is back in the layout.
  const awayFromDesktop = useRef(false);
  const [, renderDesktopAgain] = useReducer((count: number) => count + 1, 0);
  const setWindowFloats = useCallback((windowId: string, floats: boolean) => {
    setChosenFloats((current) => new Map(current).set(windowId, floats));
  }, []);
  const ready = input.apps !== undefined;
  // The stored session is read at once: a window closed while the host still
  // reads what the Apps need must be saved as closed.
  const reading = useRef<Promise<LoadedSession | null> | null>(null);
  // Set while the stored windows wait for the Apps: what is stored, and how.
  const [waiting, setWaiting] = useState<WindowSession | null>(null);
  // The surfaces this page has shown, and those of them since closed.
  const openHere = useRef(new Set<string>());
  const closedHere = useRef(new Set<string>());
  // Both the early pending-save read and the directory-ready restore seed the
  // same existing pair; neither waits for the phone's presentation to settle.
  function rememberActiveZoom(session: WindowSession) {
    preferredZoom.current =
      session.zoomed === undefined ? null : windowIdFor(session.zoomed);
    preferredActive.current =
      session.active === null ? null : windowIdFor(session.active);
  }
  /** Setup may still be starting; only a pending first launch seeds Grove. */
  function prepareFirstLaunch(status: Awaited<ReturnType<typeof setupStatus>>) {
    // Not spent: the first launch waits for the host's setup to begin.
    if (status === "unknown" || status === "silent") setAwaitingSetup(true);
    if (status === "silent") setSetupSilent(true);
    const current = latest.current;
    const firstLaunch = status === "pending";
    const onboarding = firstLaunch && current.inboxSurfaceId !== null;
    // Grove can install after the directory arrives on a new trial.
    if (firstLaunch && !onboarding) setAwaitingGrove(true);
    return { current, onboarding };
  }
  function restoreStored(
    stored: WindowSession,
    current: WindowSessionInput<App>,
    hasStoredChoice: boolean,
  ) {
    if (!current.apps) return;
    // A first launch has no stored choice: it keeps the host's tiling.
    if (hasStoredChoice) {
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
    preferredStacking.current = stored.stacking.map(windowIdFor);
    current.restoreStacking(preferredStacking.current);
    const asked = current.focusRequest()?.windowId;
    rememberActiveZoom(stored);
    const zoomed = zoomForRestore(stored, current, asked);
    const { focus, settled } = restoreWindows(
      launches,
      stored.active,
      current.manager,
      current.focusRequest,
    );
    // Raising happens now; keyboard focus enters once the pane has rendered.
    if (focus) latest.current.focusWindow(focus);
    // A removed App has no window, so no pane will ever take its maximize.
    if (current.manager.read().windows.some((item) => item.windowId === zoomed))
      setZoomWanted({
        windowId: String(zoomed),
        focus: current.focusRequest(),
      });
    // Every window exists now; only the Apps' own openings remain unsettled.
    pendingStored.current = null;
    setRestored(true);
    return settled;
  }
  useEffect(() => {
    reading.current ??= store.load();
    reading.current.then(
      (read) => {
        if (read?.retiredChat !== null || started.current) return;
        // Pending saves begin here, before the directory permits restoration.
        // A phone must already keep the desktop's pair in those saves.
        rememberActiveZoom(read.session);
        pendingStored.current = read.session;
        sentArrangement.current ??= arrangementOf(read.session);
        setWaiting(read.session);
      },
      // The restore reads the same promise and reports why it failed.
      () => undefined,
    );
  }, [store]);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    void (async () => {
      try {
        reading.current ??= store.load();
        const read = await reading.current;
        const status =
          read === null
            ? await setupStatus(latest.current.setup, (message) => {
                latest.current.onError(message);
              })
            : "none";
        // Inventory may have failed while storage or setup was answering.
        // Keep the read/pending session and saving gate intact until Retry.
        if (latest.current.apps === undefined) {
          started.current = false;
          return;
        }
        const { current, onboarding } = prepareFirstLaunch(status);
        const stored = sessionForRestore(
          read,
          current,
          onboarding,
          closedHere.current,
        );
        pendingStored.current = stored;
        if (read === null) automaticSeed.current = stored;
        setLoaded(true);
        const settling =
          stored && restoreStored(stored, current, read !== null);
        if (settling) await settling;
      } catch (cause) {
        console.error("Open windows could not be restored", cause);
        latest.current.onError(
          failureMessage("Your open windows could not be restored", cause),
        );
      }
      // A deferred restore returned above: only a completed attempt enables
      // ordinary saves and drops the pending stored layout.
      pendingStored.current = null;
      setLoaded(true);
      setRestored(true);
    })();
  }, [ready, store]);
  // The arrangement last handed to the store: at first, the stored one.
  const sentArrangement = useRef<string | null>(null);
  const { snapshot, interacting, phone } = input;
  const { inboxSurfaceId, apps, launchFor, manager, bounds } = input;
  // The host's setup begins after the page loads (a hosted Team's starter is
  // made a moment later): hear it, then open Grove as for any pending setup.
  const setupPort = input.setup;
  useEffect(() => {
    if (!setupSilent || !restored || setupPort === undefined) return;
    let current = true;
    let failure: unknown;
    let late = false;
    let told = false;
    let pause = 1_000;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const openGrove = () => {
      // The person who opened something meanwhile is no longer waiting.
      if (!awaitingSetupRef.current) return;
      setAwaitingSetup(false);
      setAwaitingGrove(true);
    };
    // Slow is not broken: only a read that failed is worth telling, once.
    const tell = () => {
      if (!late || told || failure === undefined) return;
      told = true;
      latest.current.onError(
        `${failureMessage("Couldn't read setup status", failure)} Retrying.`,
      );
    };
    const deadline = setTimeout(() => {
      late = true;
      openGrove();
      tell();
    }, setupOpenMs - setupWaitMs);
    // A read that hangs does not hold back the next one.
    const read = () => {
      retry = setTimeout(read, pause);
      pause = Math.min(pause * 2, setupRetryMs);
      setupPort.read().then(
        (facts) => {
          if (!current) return;
          current = false;
          clearTimeout(retry);
          clearTimeout(deadline);
          if (facts.completion === "pending") openGrove();
          else if (facts.completion === "finished") {
            setAwaitingSetup(false);
            // Grove may still be installing after the deadline asked for it.
            setAwaitingGrove(false);
          }
          // Still unknown: the host's own change signal is heard from here.
          setSetupSilent(false);
        },
        (cause: unknown) => {
          if (!current) return;
          failure = cause;
          console.error("Setup status could not be read", cause);
          tell();
        },
      );
    };
    read();
    return () => {
      current = false;
      clearTimeout(retry);
      clearTimeout(deadline);
    };
  }, [setupSilent, restored, setupPort]);
  useEffect(() => {
    if (!awaitingSetup || setupSilent) return;
    if (!restored || setupPort === undefined) return;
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
  }, [awaitingSetup, setupSilent, restored, setupPort]);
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
        setAwaitingGrove(false);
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
  function restoreZoom(wanted: NonNullable<typeof zoomWanted>) {
    const inUse = wanted.focus?.windowId;
    const newer = input.focusRequest()?.windowId !== inUse;
    const zoomed = input.snapshot.zoomedWindowId;
    if (!newer && zoomed === null) {
      input.zoom(wanted.windowId);
      return;
    }
    zoomSettled.current = true;
    setZoomWanted(undefined);
    // Maximizing takes the front. A window floating over it that was in use
    // gets it back.
    if (
      !newer &&
      inUse !== undefined &&
      inUse !== zoomed &&
      floatSeeds.current.get(inUse) === true
    )
      input.focusWindow(inUse);
  }
  /** A page leaving phone width takes back the desktop's maximize. */
  function returnDesktopZoom() {
    const change = zoomOnWidening(
      input.snapshot,
      preferredZoom.current,
      (windowId) =>
        (chosenFloats.get(windowId) ?? floatSeeds.current.get(windowId)) ===
        true,
    );
    if (change === null) return;
    input.zoom(change.zoom);
    if (change.focus !== null) input.focusWindow(change.focus);
  }
  useEffect(() => {
    if (input.phone || !awayFromDesktop.current) return;
    // Cleared first: focusing renders at once and must not come back here.
    awayFromDesktop.current = false;
    // An unfinished restore applies the stored choice itself.
    if (!restored || zoomWanted !== undefined) return;
    returnDesktopZoom();
    renderDesktopAgain();
  });
  // Tried after each render, as the pane arrives. A window the person brought
  // forward or maximized meanwhile is their newer choice.
  useEffect(() => {
    if (zoomWanted === undefined || zoomSettled.current || input.phone) return;
    restoreZoom(zoomWanted);
  });
  const openNow = new Set(snapshot.windows.map((item) => item.surfaceId));
  for (const id of openHere.current)
    if (!openNow.has(id)) closedHere.current.add(id);
  for (const id of openNow) {
    openHere.current.add(id);
    closedHere.current.delete(id);
  }
  const desktopZoom = zoomWanted?.windowId ?? snapshot.zoomedWindowId;
  if (phone) awayFromDesktop.current = true;
  // The first wide render still shows the phone's layout.
  const holdDesktop = phone || awayFromDesktop.current;
  if (!holdDesktop && restored) {
    preferredStacking.current = snapshot.stacking;
    preferredZoom.current = desktopZoom;
    preferredActive.current = snapshot.activeWindowId;
  }
  const session = windowSessionFrom(
    snapshotForDevice(
      {
        ...snapshot,
        zoomedWindowId: desktopZoom,
        frames: new Map([...seeds.current, ...reported]),
        floats: new Map([...floatSeeds.current, ...chosenFloats]),
      },
      holdDesktop,
      {
        tiled: preferredTiled.current,
        stacking: preferredStacking.current,
        zoomedWindowId: preferredZoom.current,
        activeWindowId: preferredActive.current,
      },
    ),
  );
  // Until the stored windows are back, store them beside the open ones.
  const stored =
    restored || pendingStored.current === null
      ? null
      : withoutClosed(pendingStored.current, closedHere.current);
  const toSave = stored
    ? {
        ...sessionWhileRestoring(session, stored),
        // The stored tiling choice stands until the restore has applied it.
        tiled: loaded ? session.tiled : stored.tiled,
      }
    : session;
  const body = JSON.stringify(toSave);
  const saved = useRef<string | null>(null);
  const hasWindows = toSave.windows.length > 0;
  useEffect(() => {
    if (awaitingGrove && hasWindows) setAwaitingGrove(false);
    // The person opened something meanwhile: setup no longer waits on them.
    if (awaitingSetup && hasWindows) setAwaitingSetup(false);
  }, [awaitingGrove, awaitingSetup, hasWindows]);
  const arrangement = arrangementOf(toSave);
  // A first launch still waiting for Grove has nothing to save yet, and must
  // not spend the member's first launch on an empty session. Before the Apps
  // are ready, only a change the person made is saved over what is stored.
  const savable = loaded
    ? hasWindows || !(awaitingGrove || awaitingSetup)
    : waiting !== null && arrangement !== arrangementOf(waiting);
  const [failures, setFailures] = useState(0);
  const toldOlderHost = useRef(false);
  const save = () => {
    if (!savable || saved.current === body) return;
    saved.current = body;
    sentArrangement.current = arrangement;
    store.save(toSave, automaticSeed.current ?? undefined).then(
      () => {
        setFailures(0);
      },
      (cause: unknown) => {
        saved.current = null;
        console.error("Open windows were not saved", cause);
        // An older host refuses every save: say what to do, once a session.
        if (refusedByOlderHost(cause)) {
          if (!toldOlderHost.current) latest.current.onError(olderHostMessage);
          toldOlderHost.current = true;
        }
        // The next attempt follows by itself; say it once, not at every one.
        else if (failures === 0)
          latest.current.onError(
            failureMessage("Your open windows could not be saved", cause),
          );
        setFailures(failures + 1);
      },
    );
  };
  const saveNow = useRef(save);
  saveNow.current = save;
  /** Send what is not yet saved, ahead of any save still unanswered. */
  const saveForLeaving = useCallback(() => {
    saveNow.current();
    store.flush();
  }, [store]);
  useEffect(() => {
    if (!savable || saved.current === body) return;
    sentArrangement.current ??= arrangement;
    // A closed window must not come back after a reload that follows at once.
    if (sentArrangement.current !== arrangement) {
      saveNow.current();
      return;
    }
    if (interacting) return;
    const timer = setTimeout(() => {
      saveNow.current();
    }, saveDelay(failures));
    return () => {
      clearTimeout(timer);
    };
  }, [body, arrangement, interacting, savable, failures]);
  useEffect(() => {
    // A closing or reloading tab runs no more timers. Capture runs before the
    // host's own `pagehide` listener takes this desktop down.
    const hidden = () => {
      if (document.visibilityState === "hidden") saveForLeaving();
    };
    window.addEventListener("pagehide", saveForLeaving, { capture: true });
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", saveForLeaving, {
        capture: true,
      });
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [saveForLeaving]);
  /** Where the next open of this window floats: the frame and floating are seeded. */
  const placeFloating = useCallback(
    (windowId: string, frame: WindowPlacement) => {
      seeds.current.set(windowId, frame);
      floatSeeds.current.set(windowId, true);
    },
    [],
  );
  const firstChatWait = useFirstChatWait({
    awaitingGrove,
    awaitingSetup,
    inboxSurfaceId,
    installing: input.installing,
  });
  return {
    /** What a first launch still waiting for Grove's window says, or null. */
    firstChatWait,
    placeFloating,
    saveForLeaving,
    floatsOf: (windowId: string): boolean =>
      chosenFloats.get(windowId) ?? floatSeeds.current.get(windowId) ?? false,
    setWindowFloats,
    reportFrame,
    seedFrame: (windowId: string): WindowPlacement | undefined =>
      seeds.current.get(windowId),
  };
}
