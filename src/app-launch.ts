import type { AppOpenRequest } from "@fungi.computer/agar";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import type {
  AppOpenInput,
  AppOpenPresentation,
} from "@fungi.computer/agar/apps";
import {
  sameWhistleCommand,
  type WhistleMenuProjection,
  type WhistleSnapshot,
} from "@fungi.computer/whistle";
import { type TourtoisAppSurfaceHost } from "./app-surface.js";
import { AppError } from "@fungi.computer/agar";
import { appCallRoleJobs, isAppCallRole } from "@fungi.computer/puffball/app";
import { WindowNotOpenedError } from "@fungi.computer/nacre/window-manager";
import {
  createAppWindowManager,
  type AppLaunchDescriptor,
  type AppWindowManager,
  type AppWindowProjection,
} from "./app-windows.js";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import { appSurfaceCommandKey } from "@fungi.computer/nacre/command-host";

export type AppDirectoryApp = WorkbenchDirectory["apps"][number];

export type AppDirectoryRoles = WorkbenchDirectory["roles"];

/** The Team's effective App for a role when it can be launched now. */
export function appForRole(
  apps: readonly AppDirectoryApp[],
  roles: AppDirectoryRoles,
  role: string,
): AppDirectoryApp | undefined {
  const surfaceId = roles[role]?.surfaceId;
  return surfaceId == null
    ? undefined
    : apps.find(
        (app) =>
          app.surfaceId === surfaceId &&
          app.availability === "available" &&
          app.releaseId !== null &&
          app.surface !== null,
      );
}

/** The launchable App an open request names, by identity or by role. */
export function openRecipient(
  apps: readonly AppDirectoryApp[],
  roles: AppDirectoryRoles,
  input: AppOpenInput,
): AppDirectoryApp | undefined {
  return "appId" in input
    ? apps.find(
        (app) =>
          app.appId === input.appId &&
          app.availability === "available" &&
          app.releaseId !== null &&
          app.surface !== null,
      )
    : appForRole(apps, roles, input.role);
}

/** Project a role intent through the Team's current default, including forks. */
export function launchForRoleIntent(
  apps: readonly AppDirectoryApp[],
  roles: AppDirectoryRoles,
  input: AppOpenPresentation,
  requestId: string,
  launchFor: (app: AppDirectoryApp) => AppLaunchDescriptor | null,
): AppLaunchDescriptor {
  const recipient = openRecipient(apps, roles, input);
  if (!recipient)
    throw new Error(
      "role" in input && isAppCallRole(input.role)
        ? `No App is chosen for ${appCallRoleJobs[input.role]}. A Team owner or admin can choose one in Settings, Default Apps.`
        : "The requested App is not available in this Team.",
    );
  const launch = launchFor(recipient);
  if (!launch) throw new Error("The chosen App is unavailable.");
  const openRequest: AppOpenRequest = { ...input.intent, requestId };
  if (input.origin !== undefined)
    Object.assign(openRequest, { origin: input.origin });
  return { ...launch, openRequest };
}

/**
 * Quick chat on a Grove window that is already open: its own launch, asking
 * for a composer. An empty compose is that request; a compose with text is a
 * draft to write.
 */
export function launchForQuickChat(
  open: AppLaunchDescriptor,
  requestId: string,
): AppLaunchDescriptor {
  return {
    ...open,
    openRequest: { kind: "compose", requestId, text: "" },
  };
}

export const composeOpenRequests = defineIdFamily({
  family: "tourtois-compose-open-request",
  version: 1,
  kinds: { request: { prefix: "request" } },
});

export type ComputerOption = Readonly<{ computerId: string; name: string }>;

/**
 * The launch for one surface tile: the App's ordinary frame, owned by the tile
 * rather than the App's window, told which Gill it renders through the
 * existing navigate params.
 */
export function launchForSurfaceGill(
  launch: AppLaunchDescriptor,
  target: Readonly<{
    itemId: string;
    gillId: string;
    hidden?: boolean | undefined;
  }>,
  requestId: string,
): AppLaunchDescriptor {
  const scope = "gill:" + target.itemId;
  return {
    ...launch,
    windowId: scope,
    commandScope: scope,
    openRequest: {
      kind: "navigate",
      requestId,
      params: [
        { key: "gill", value: target.gillId },
        ...(target.hidden === true
          ? [{ key: "visibility", value: "hidden" }]
          : []),
      ],
    },
  };
}

/**
 * The command and focus scope of one mount. A window of an App is its surface;
 * a surface tile has its own, so a tile and a window of the same App never
 * share a command mount or a focus.
 */
export function commandScopeOf(
  launch: Pick<AppLaunchDescriptor, "surfaceId" | "commandScope">,
): string {
  return launch.commandScope ?? launch.surfaceId;
}

/** Build the owner-issued launch descriptor for one currently available surface. */
export function createAppLaunchDescriptor(
  installation: AppDirectoryApp,
  homeComputerId: string | null,
  origin: string,
  computers: readonly ComputerOption[],
  computersUnavailable = false,
): AppLaunchDescriptor | null {
  if (
    installation.availability !== "available" ||
    installation.surface === null ||
    installation.releaseId === null
  )
    return null;
  const href = new URL(installation.surfacePath, origin);
  href.searchParams.set(
    "teamHasComputers",
    computersUnavailable ? "unknown" : String(computers.length > 0),
  );
  const allowedComputers = computersForApp(installation, computers);
  const attachesToComputer =
    installation.computer !== undefined ||
    installation.declaredCapabilities.some((capability) =>
      capability.startsWith("computer."),
    );
  const selectedComputer =
    allowedComputers.find(
      (computer) => computer.computerId === homeComputerId,
    ) ?? allowedComputers[0];
  if (selectedComputer)
    href.searchParams.set("computerId", selectedComputer.computerId);
  href.searchParams.set(
    "authorityVersion",
    String(installation.authorityVersion),
  );
  href.searchParams.set("releaseId", installation.releaseId);
  if (installation.surface.stableRoute !== null)
    href.searchParams.set("surfaceRoute", installation.surface.stableRoute);
  return {
    windowId: "app:" + installation.surfaceId,
    surfaceId: installation.surfaceId,
    installationId: installation.installationId,
    appId: installation.appId,
    releaseId: installation.releaseId,
    title: installation.displayName ?? "App",
    href: href.pathname + href.search,
    openRequest: null,
    roles: installation.roles,
    commands: installation.commands,
    ...(attachesToComputer &&
      !computersUnavailable && {
        computers: allowedComputers.map(({ computerId, name }) => ({
          computerId,
          name,
        })),
      }),
  };
}

/**
 * Attach one window to the Computer the person chose in its status bar,
 * from the window's offered list. Only that window changes; a stale or
 * unoffered choice changes nothing.
 * Resolves `false` when the window already uses that Computer.
 */
export async function attachWindowComputer(
  appWindows: Pick<AppWindowManager, "read" | "update">,
  windowId: string,
  computerId: string,
): Promise<boolean> {
  const open = appWindows
    .read()
    .windows.find((item) => item.windowId === windowId);
  if (
    !open?.launch.computers?.some(
      (computer) => computer.computerId === computerId,
    )
  )
    throw new AppError("That Computer is not offered to this App", {
      code: "CAPABILITY_DENIED",
      retryable: false,
    });
  if (launchComputerId(open.launch.href) === computerId) return false;
  // Derive from the launch committed when the window's queue reaches this
  // change, so a concurrent offer refresh is neither lost nor reverted.
  await appWindows.update(windowId, (latest) => {
    if (
      !latest.computers?.some((computer) => computer.computerId === computerId)
    )
      throw new AppError("That Computer is no longer offered to this App", {
        code: "CAPABILITY_DENIED",
        retryable: false,
      });
    return launchForComputer(latest, computerId);
  });
  return true;
}

/**
 * Bring a new request to an App's open window. The window stays on its own
 * Computer, whatever the Team's default is: only file opening names another
 * one, through its own path. A Computer no longer offered gives way; while the
 * Team's Computers cannot be read, none is offered and the window's own stays.
 */
export function reopenAppWindow(
  appWindows: Pick<AppWindowManager, "update">,
  requested: AppLaunchDescriptor,
): Promise<void> {
  return appWindows.update(requested.windowId, (open) => {
    const own = launchComputerId(open.href);
    const offered = requested.computers;
    return own !== null &&
      (offered === undefined ||
        offered.some((computer) => computer.computerId === own))
      ? launchForComputer(requested, own)
      : requested;
  });
}

/** Whether two launches offer the same Computers, in the same order. */
export function sameOfferedComputers(
  left: AppLaunchDescriptor,
  right: AppLaunchDescriptor,
): boolean {
  if (left.computers === undefined || right.computers === undefined)
    return left.computers === right.computers;
  const next = right.computers;
  return (
    left.computers.length === next.length &&
    left.computers.every((computer, index) => {
      const other = next.at(index);
      return (
        computer.computerId === other?.computerId &&
        computer.name === other.name
      );
    })
  );
}

function computersForApp(
  app: AppDirectoryApp,
  computers: readonly ComputerOption[],
): readonly ComputerOption[] {
  // Standalone context is fixed or owner-fleet, never fabricated Team grants.
  // Only an offered inventory entry can become a window's Computer choice.
  const context = app.computer;
  if (context === "owner-fleet") return computers;
  if (context !== undefined)
    return computers.filter(
      (computer) => computer.computerId === context.computerId,
    );
  const approved = (app.permission?.authority?.approvedGrants ?? []).filter(
    (grant) => grant.capability.startsWith("computer."),
  );
  if (approved.some((grant) => grant.resources === "tenant-scope"))
    return computers;
  const allowedIds = new Set(
    approved.flatMap((grant) =>
      grant.resources === "tenant-scope"
        ? []
        : grant.resources
            .filter((resource) => resource.kind === "computer")
            .map((resource) => resource.id),
    ),
  );
  return computers.filter((computer) => allowedIds.has(computer.computerId));
}

export function launchComputerId(href: string): string | null {
  return new URL(href, "https://tourtois.invalid").searchParams.get(
    "computerId",
  );
}

/** Keep the admitted App identity and point its existing surface at one Computer. */
export function launchForComputer(
  launch: AppLaunchDescriptor,
  computerId: string,
): AppLaunchDescriptor {
  const href = new URL(launch.href, "https://tourtois.invalid");
  href.searchParams.set("computerId", computerId);
  return {
    ...launch,
    href: href.pathname + href.search,
  };
}

/** An editor surface's admitted open-file row, once the App registered it. */
export function findOpenFileCommand(
  snapshot: WhistleSnapshot,
  surfaceId: string,
): WhistleMenuProjection | undefined {
  const key = appSurfaceCommandKey({ surfaceId, commandId: "open-file" });
  return snapshot.menu.find((row) => sameWhistleCommand(row.command, key));
}

/** Find the user's already-open editor by its admitted open-file command. */
export function findOpenFileEditor<
  Window extends Pick<AppWindowProjection, "launch">,
>(windows: readonly Window[], snapshot: WhistleSnapshot): Window | undefined {
  return windows.find(
    (window) =>
      findOpenFileCommand(snapshot, window.launch.surfaceId) !== undefined,
  );
}

/** How long a file hand-off waits for each step of the editor's start. */
const handOffLimitMs = 10_000;

/**
 * A refused hand-off, in the words the calling App shows: a stated reason
 * crosses to it, where a plain Error reaches it as our bug.
 */
function handOffRefused(detail: string, cause?: unknown): AppError {
  return new AppError(detail, {
    code: "CONFLICT",
    reason: "app_hand_off_refused",
    detail,
    retryable: true,
    cause,
  });
}

const closedInTransit = (title: string) =>
  `${title} was closed while the file was on its way. Open the file again.`;

/**
 * Resolve once a just-mounted App has registered a declared command: an App
 * window is ready when its host connects, and registers its commands after.
 */
export function waitForSurfaceCommand(
  host: Pick<TourtoisAppSurfaceHost, "subscribe">,
  isRegistered: () => boolean,
): Promise<void> {
  if (isRegistered()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      unsubscribe();
      reject(new Error("The App was not ready within 10 seconds"));
    }, handOffLimitMs);
    const check = () => {
      if (!isRegistered()) return;
      window.clearTimeout(timeout);
      unsubscribe();
      resolve();
    };
    const unsubscribe = host.subscribe(check);
    check();
  });
}

/**
 * Open a window another App is waiting on. It comes to the front first: one
 * left behind others (a restored one, a tile that does not fit) is healthy and
 * starts only when shown. One that is shown and still does not finish opening
 * has failed, says so itself, and the next request replaces it.
 */
export async function openInFront(
  appWindows: Pick<AppWindowManager, "open" | "read" | "close">,
  launch: AppLaunchDescriptor,
  title: string,
  focusWindow: (windowId: string) => void,
): Promise<void> {
  const current = () =>
    appWindows.read().windows.find((item) => item.windowId === launch.windowId);
  // A window that failed while hidden reads "minimized": its error says so.
  if (current()?.error !== undefined) await appWindows.close(launch.windowId);
  const opening = appWindows.open(launch, { attachWithinMs: handOffLimitMs });
  focusWindow(launch.windowId);
  const refused = (cause: unknown) =>
    handOffRefused(`${title} did not finish opening. Try again.`, cause);
  try {
    await opening;
  } catch (cause) {
    if (cause instanceof WindowNotOpenedError) throw refused(cause);
    if (cause instanceof Error) throw windowRefusal(cause, title);
    throw cause;
  }
  // A mount the host refused settles too: the window holds the reason.
  const failure = current()?.error;
  if (failure instanceof WindowNotOpenedError) throw refused(failure);
  if (failure instanceof Error) throw windowRefusal(failure, title);
}

/**
 * What a caller is told about a window that holds a failure. The host's own
 * refusal stands, except that "this App" would read as the one asking.
 */
function windowRefusal(failure: Error, title: string): Error {
  return failure instanceof AppError &&
    failure.code === "CAPABILITY_DENIED" &&
    failure.reason === undefined
    ? handOffRefused(`${title} doesn't have access to open here.`, failure)
    : failure;
}

export type ComputersUnread = "loading" | "failed";

/** A stated reason holds 200 characters, so a long name is said once. */
function notAllowed(title: string): string {
  const said = (whose: string) =>
    `${title} isn't allowed to use this Computer yet. A Team owner or admin can allow it in Settings, under ${whose} permissions.`;
  const named = said(`${title}'s`);
  return named.length <= 200 ? named : said("the App's");
}

/**
 * Select the Team's Files App for file navigation before it is mounted, or
 * any App that declares it opens files when no Files App handles them.
 */
export function findFileNavigationApp(
  apps: readonly AppDirectoryApp[],
  roles: AppDirectoryRoles,
): AppDirectoryApp | undefined {
  const files = appForRole(apps, roles, "files");
  if (files?.handlers.includes("file.open")) return files;
  return apps.find(
    (app) =>
      app.availability === "available" &&
      app.releaseId !== null &&
      app.surface !== null &&
      app.handlers.includes("file.open"),
  );
}

export async function resolveFileEditorWindow(options: {
  apps: readonly AppDirectoryApp[];
  roles: AppDirectoryRoles;
  appWindows: ReturnType<typeof createAppWindowManager>;
  appSurfaceHost: Pick<TourtoisAppSurfaceHost, "snapshot" | "subscribe">;
  computerId: string;
  computers: readonly ComputerOption[];
  /** Set while the Team's Computers are not known: none is then "gone". */
  computersUnread?: ComputersUnread | undefined;
  origin: string;
  onPermissionNeeded: (app: AppDirectoryApp) => void;
  /** Bring a window to the front: one that is not shown does not start. */
  focusWindow: (windowId: string) => void;
}): Promise<AppLaunchDescriptor> {
  const existing = findOpenFileEditor(
    options.appWindows.read().windows,
    options.appSurfaceHost.snapshot(),
  );
  const installation = existing
    ? options.apps.find((app) => app.surfaceId === existing.launch.surfaceId)
    : findFileNavigationApp(options.apps, options.roles);
  if (!installation)
    throw new Error("No file editor is available for this Team.");
  const title = installation.displayName ?? "The file editor";
  const isTarget = (computer: ComputerOption) =>
    computer.computerId === options.computerId;
  const offered = computersForApp(installation, options.computers);
  if (!offered.some(isTarget)) {
    if (options.computersUnread === "loading")
      throw handOffRefused(
        "Your Team's Computers are still loading. Try again in a moment.",
      );
    if (options.computersUnread === "failed")
      throw handOffRefused(
        `Your Team's Computers couldn't be loaded, so ${title} couldn't open the file. Try again.`,
      );
    // A Computer that is listed, with no host-fixed context, is one the Team
    // has and has not granted this App. Anything else is not there to grant.
    if (
      installation.computer !== undefined ||
      !options.computers.some(isTarget)
    )
      throw handOffRefused(
        `The Computer this file is on isn't available any more, so ${title} couldn't open it.`,
      );
    options.onPermissionNeeded(installation);
    throw handOffRefused(notAllowed(title));
  }
  if (existing) return existing.launch;

  const candidate = createAppLaunchDescriptor(
    installation,
    options.computerId,
    options.origin,
    options.computers,
  );
  if (!candidate) throw new Error("No file editor is available for this Team.");

  await openInFront(options.appWindows, candidate, title, options.focusWindow);
  const mounted = options.appWindows
    .read()
    .windows.find((window) => window.windowId === candidate.windowId);
  if (!mounted) throw handOffRefused(closedInTransit(title));
  try {
    await waitForSurfaceCommand(
      options.appSurfaceHost,
      () =>
        findOpenFileCommand(
          options.appSurfaceHost.snapshot(),
          mounted.launch.surfaceId,
        ) !== undefined,
    );
  } catch (cause) {
    const now = options.appWindows
      .read()
      .windows.find((window) => window.windowId === mounted.windowId);
    if (!now) throw handOffRefused(closedInTransit(title), cause);
    if (now.error instanceof Error) throw windowRefusal(now.error, title);
    // A slow start is not a failed one: its window stays for the next try.
    throw handOffRefused(
      `${title} opened but took longer than ${String(handOffLimitMs / 1000)} seconds to load, so it did not get the file. Try again once it has loaded.`,
      cause,
    );
  }
  return mounted.launch;
}

export function requireHandledNavigation(
  outcome: Awaited<ReturnType<TourtoisAppSurfaceHost["execute"]>>,
  title: string,
): void {
  if (outcome.status === "handled") return;
  if (outcome.status === "failed") throw new Error(outcome.error.message);
  if (outcome.status === "unavailable") throw new Error(outcome.reason);
  if (outcome.status === "closed") throw handOffRefused(closedInTransit(title));
  throw new Error("The editor's open-file command is unavailable.");
}
