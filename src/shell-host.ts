import {
  parseAppAgentActivity,
  parseAppStatusItems,
} from "@fungi.computer/agar";
import { parseNavigationRelay } from "@fungi.computer/agar/host-contract";
import type { AppCommandContribution } from "@fungi.computer/agar/host";
import {
  type TeamWorkbenchChildEvents,
  type TeamWorkbenchHostHandle,
  type WorkbenchChildHandle,
  type WorkbenchChildLaunch,
  type WorkbenchPlatformDestination,
  type WorkbenchPlatformDestinationGroup,
  type WorkbenchGillRequest,
  type WorkbenchGillWatch,
} from "@fungi.computer/nacre/workbench";
import {
  commandPaletteReservedChordForUserAgent,
  createAppSurfaceCommandHost,
} from "@fungi.computer/nacre/command-host";
import * as Schema from "effect/Schema";
import { type PlatformControls } from "./platform-controls.js";
import type { GillReply } from "@fungi.computer/gills";
import type { MemberAvatar } from "@fungi.computer/sprite-zdog/avatar";
import { parseMemberAvatar } from "./member-avatar.js";
import type { WorkWatch } from "./use-quick-chat.js";
import { sessionWorkSchema } from "./agent-work.js";
import { parseTeamAgentFaces, type TeamAgentFace } from "./top-bar-agent.js";
import * as z from "zod";
import {
  appOpenInputSchema,
  type AppOpenInput,
} from "@fungi.computer/agar/apps";
import type { AppLaunchDescriptor, AppWindowHost } from "./app-windows.js";
import { commandScopeOf } from "./app-launch.js";
import { takeFocusFromApp } from "./leader-focus.js";
import type { TourtoisAppSurfaceHost } from "./app-surface.js";
import {
  workbenchDirectorySchema,
  workbenchComputerDirectorySchema,
  type WorkbenchDirectory,
} from "@fungi.computer/nacre/workbench-directory";
import { showShellFailure } from "./app-toast.js";
import { teamCreditSchema, type TeamCredit } from "./team-credit.js";

const teamIdentitySchema = z.strictObject({
  team: z.strictObject({
    teamId: z.string().min(1),
    name: z.string().min(1),
    handle: z.string().min(1),
  }),
});
export type TeamIdentity = z.output<typeof teamIdentitySchema>["team"];
export type TeamComputerPage = z.output<
  typeof workbenchComputerDirectorySchema
>;

/** The complete inventory offered to the shell's Computer picker. */
export async function readWorkbenchComputers(
  workbench: Pick<TourtoisShell, "computers">,
  signal: AbortSignal,
) {
  const computers: TeamComputerPage["computers"] = [];
  const assertActive = () => {
    if (signal.aborted) throw new DOMException("", "AbortError");
  };
  let offset = 0;
  for (;;) {
    assertActive();
    const page = await workbench.computers({ limit: 100, offset });
    assertActive();
    computers.push(...page.computers);
    if (page.nextOffset === null) return computers;
    if (page.nextOffset <= offset)
      throw new Error("Computer directory pagination did not advance.");
    offset = page.nextOffset;
  }
}

const platformDestinationsSchema = z
  .array(
    z.strictObject({
      id: z.string().min(1).max(64),
      label: z.string().min(1).max(80),
    }),
  )
  .max(8);
const platformDestinationGroupsSchema = z
  .array(
    z.strictObject({
      label: z.string().min(1).max(80),
      destinations: platformDestinationsSchema,
    }),
  )
  .max(8);

function childLaunch(launch: AppLaunchDescriptor): WorkbenchChildLaunch {
  return {
    windowId: launch.windowId,
    appId: launch.appId,
    releaseId: launch.releaseId,
    surfaceId: launch.surfaceId,
    href: launch.href,
    title: launch.title,
    openRequest: launch.openRequest,
  };
}

/**
 * The trusted shell's view of its host: Team/Computer/App directory reads,
 * child-App mounting and host-offered platform destinations. The host
 * composes Tourtois into its own top-level document, so Tourtois runs with
 * the host's escalated permissions; each child App stays in its own sandboxed
 * frame, mounted inside its window.
 */
export type TourtoisShell = Readonly<{
  team(): Promise<TeamIdentity>;
  computers(input: {
    limit: number;
    offset: number;
  }): Promise<TeamComputerPage>;
  directory(): Promise<WorkbenchDirectory>;
  platformDestinations(): Promise<readonly WorkbenchPlatformDestination[]>;
  /** Destinations under a heading; none on a host that offers no such group. */
  platformDestinationGroups(): Promise<
    readonly WorkbenchPlatformDestinationGroup[]
  >;
  settingsSections(): Promise<readonly string[] | null>;
  openPlatformDestination(id: string): Promise<void>;
  takeAppOpenRequest(): Promise<AppOpenInput | null>;
  memberAvatar(): Promise<MemberAvatar | null>;
  /** Absent on a host without credit; null for a member who may not see it. */
  teamCredit?: (() => Promise<TeamCredit | null>) | undefined;
  watchTeamCredit?: ((onChanged: () => void) => () => void) | undefined;
  /** The Team's Agents, first Agent first; none on a host that offers none. */
  agents(): Promise<readonly TeamAgentFace[]>;
  /** Hear conversations' run state; silent on a host that does not tell it. */
  watchAgentWork: WorkWatch;
  /** Team administration the host renders with the owner's own authority. */
  platform: PlatformControls;
  /** Host-admitted Gill requests; the App never receives another App's fetch credentials. */
  requestGill(input: WorkbenchGillRequest): Promise<GillReply>;
  /** Row pictures; absent on a host that predates them. */
  readGillMedia?: TeamWorkbenchHostHandle["readGillMedia"];
  watchGillChanges(
    input: WorkbenchGillRequest,
    onChanged: () => Promise<void>,
  ): Promise<WorkbenchGillWatch>;
  host: TourtoisAppSurfaceHost;
}>;

/** The reserved chord id that opens the leader list. */
const leaderChordId = commandPaletteReservedChordForUserAgent("").id;

/**
 * One remote subscription while anyone listens, each listener told what is
 * already known. The last to leave closes it.
 */
export function sharedWorkWatch(
  workbench: Pick<TeamWorkbenchHostHandle, "watchAgentWork">,
): WorkWatch {
  const listeners = new Set<Parameters<WorkWatch>[0]>();
  let latest: Parameters<Parameters<WorkWatch>[0]>[0] | undefined;
  let remote: Readonly<{ close(): void }> | undefined;
  const open = () => {
    let closed = false;
    const watching = workbench.watchAgentWork?.((value) => {
      if (closed) return Promise.resolve();
      latest = sessionWorkSchema.parse(value);
      for (const notify of listeners) notify(latest);
      return Promise.resolve();
    });
    if (!watching) return undefined;
    void watching.catch((cause: unknown) => {
      console.error("Conversation work could not be followed", cause);
    });
    return {
      close: () => {
        closed = true;
        void watching
          .then((watch) => watch.close())
          .catch((cause: unknown) => {
            console.error("Conversation work could not be released", cause);
          });
      },
    };
  };
  return (listener) => {
    listeners.add(listener);
    if (latest) listener(latest);
    remote ??= open();
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      remote?.close();
      remote = undefined;
      latest = undefined;
    };
  };
}

/** The host's refusals of the shell, or nothing on a host built without them. */
function shellRefusals(
  workbench: Pick<TeamWorkbenchHostHandle, "watchShellRefusals">,
): PlatformControls["subscribeShellRefusals"] {
  if (!workbench.watchShellRefusals) return undefined;
  const listeners = new Set<
    (runningReleaseId?: string, runningAuthority?: string) => void
  >();
  let watching: Promise<void> | undefined;
  return (listener) => {
    listeners.add(listener);
    watching ??= workbench
      .watchShellRefusals?.((runningReleaseId, runningAuthority) => {
        for (const notify of listeners)
          notify(runningReleaseId, runningAuthority);
        return Promise.resolve();
      })
      .catch((cause: unknown) => {
        console.error("The shell's refusals could not be followed", cause);
        return undefined;
      });
    return () => {
      listeners.delete(listener);
    };
  };
}

export function createTourtoisShell(
  workbench: TeamWorkbenchHostHandle,
): TourtoisShell {
  // One Whistle graph for Tourtois's own shell commands and every mounted
  // child's Release-validated commands, so the menu bar and Cmd-K follow focus.
  const commands = createAppSurfaceCommandHost();

  const mount: TourtoisAppSurfaceHost["mount"] = async (
    container,
    launch,
    signal,
    {
      onAgentSessionSelection,
      onDeliveryPending,
      onComputerChoice,
      onComputerCreated,
      onNavigation,
      onAppOpen,
      onAppRole,
      onSelectionChanged,
      onNavigationState,
      onStatusItems,
      onAgentActivity,
      onNotice,
      onFocus,
    },
  ): Promise<AppWindowHost> => {
    const scope = commandScopeOf(launch);
    const commandMount = commands.mount(scope, launch.commands);
    let resolveHandle: (handle: WorkbenchChildHandle) => void = () => undefined;
    const handleReady = new Promise<WorkbenchChildHandle>((resolve) => {
      resolveHandle = resolve;
    });
    let contribution: AppCommandContribution | undefined;
    const events: TeamWorkbenchChildEvents = {
      ...(onDeliveryPending && { onDeliveryPending }),
      ...(onComputerChoice && { onComputerChoice }),
      ...(onComputerCreated && { onComputerCreated }),
      onAgentSessionSelection: (selection) =>
        onAgentSessionSelection(selection),
      ...(onNavigation && { onNavigation }),
      ...(onAppOpen && { onAppOpen }),
      ...(onAppRole && { onAppRole }),
      ...(onSelectionChanged && { onSelectionChanged }),
      onCommands: async (presented) => {
        if (presented.length === 0) {
          contribution?.dispose();
          contribution = undefined;
          return;
        }
        if (contribution !== undefined) {
          contribution.update(presented);
          return;
        }
        contribution = await commandMount.handlers.registerCommands({
          commands: presented,
          invoke: async (commandId, invocation) =>
            (await handleReady).invokeCommand(
              commandId,
              invocation.arguments === undefined
                ? { origin: invocation.origin }
                : {
                    arguments: invocation.arguments,
                    origin: invocation.origin,
                  },
            ),
        });
      },
      onReservedChord: (input) => {
        if (input.id === leaderChordId && !takeFocusFromApp(container))
          return Promise.resolve();
        return commandMount.handlers.invokeReservedChord(input);
      },
      onFocus: (focused) => {
        if (focused) {
          commands.focus(scope);
          onFocus?.();
        }
        return Promise.resolve();
      },
      ...(onNavigationState && {
        onNavigationState: (state) =>
          // The host parsed this at the App's edge; parse again at ours.
          Promise.resolve(state).then((relayed) => {
            onNavigationState(parseNavigationRelay(relayed));
          }),
      }),
      ...(onNotice && {
        onNotice: (notice) => {
          onNotice(notice);
          return Promise.resolve();
        },
      }),
      ...(onStatusItems && {
        onStatusItems: (items) =>
          // The host parsed these at the App's edge; parse again at ours.
          Promise.resolve(items).then((relayed) => {
            onStatusItems(parseAppStatusItems(relayed));
          }),
      }),
      ...(onAgentActivity && {
        onAgentActivity: (activity) =>
          // The host parsed this at the App's edge; parse again at ours.
          Promise.resolve(activity).then((relayed) => {
            onAgentActivity(parseAppAgentActivity(relayed));
          }),
      }),
    };
    let handle: WorkbenchChildHandle;
    try {
      // The child's frame lives in this window's own slot, so the browser
      // moves, clips and stacks it with the window.
      handle = await workbench.mount(
        container,
        childLaunch(launch),
        events,
        signal,
      );
    } catch (error) {
      commandMount.dispose();
      throw error;
    }
    resolveHandle(handle);
    if (signal.aborted) {
      commandMount.dispose();
      await handle.dispose();
      throw signal.reason;
    }
    const close = async () => {
      signal.removeEventListener("abort", closeFromParent);
      commandMount.dispose();
      await handle.dispose();
    };
    const closeFromParent = () => {
      void close().catch((cause: unknown) => {
        console.error("Tourtois shell operation failed", cause);
        return undefined;
      });
    };
    signal.addEventListener("abort", closeFromParent, { once: true });
    return {
      setVisibility: (visibility) => handle.setVisibility(visibility),
      reconfigure: (nextLaunch) => handle.reconfigure(childLaunch(nextLaunch)),
      requestClose: (replacement, mode) =>
        mode === "automatic" && workbench.automaticReplacement !== true
          ? Promise.resolve(false)
          : handle.requestClose(
              replacement === undefined ? undefined : childLaunch(replacement),
              mode,
            ),
      requestBack: () => handle.requestBack(),
      requestForward: () => handle.requestForward(),
      activateNavigation: (activation) => handle.activateNavigation(activation),
      activateStatus: (action) => handle.activateStatus(action),
      dispose: close,
    };
  };

  const host: TourtoisAppSurfaceHost = Object.freeze({
    mount,
    reportAgentSessionSelection: (_teamId, windowId, selection) =>
      workbench.reportAgentSessionSelection(windowId, selection),
    focus: commands.focus,
    registerShellCommands: commands.registerShellCommands,
    registerDirectoryCommands: commands.registerDirectoryCommands,
    appCommand: commands.appCommand,
    menu: commands.menu,
    snapshot: commands.snapshot,
    active: commands.active,
    execute: commands.execute,
    subscribe: commands.subscribe,
  });

  const changeListeners = new Set<() => void>();
  let watching: Promise<void> | undefined;
  const platform: PlatformControls = {
    subscribeShellRefusals: shellRefusals(workbench),
    checkPageUpdate: workbench.checkPageUpdate,
    reportWindowRecovery: workbench.reportWindowRecovery,
    prepareReplacement:
      workbench.prepareReplacement &&
      ((launch) =>
        workbench.prepareReplacement?.(childLaunch(launch)) ??
        Promise.resolve(true)),
    setup: workbench.setup,
    retryInstall: workbench.retryInstall?.bind(workbench),
    registerDesktopSettings: (handler) =>
      workbench.registerDesktopSettings(handler),
    openSettings: (location) => {
      // The host renders Settings itself. Restore our own invoker only after
      // that host-owned dialog closes.
      const active = document.activeElement;
      const invoker =
        active instanceof HTMLElement &&
        active.closest('[role="menu"]') === null
          ? active
          : document.querySelector<HTMLButtonElement>(
              ".tourtois-system-menu-trigger",
            );
      void workbench
        .openSettings(location)
        .then(() => {
          if (invoker?.isConnected) invoker.focus();
        })
        .catch((cause: unknown) => {
          showShellFailure("Settings did not open", cause);
          return undefined;
        });
    },
    subscribeChanges: (listener) => {
      changeListeners.add(listener);
      watching ??= workbench
        .watchSettingsChanges(() => {
          for (const notify of changeListeners) notify();
          return Promise.resolve();
        })
        .catch((cause: unknown) => {
          console.error("Tourtois shell operation failed", cause);
          return undefined;
        });
      return () => {
        changeListeners.delete(listener);
      };
    },
  };

  const teamCredit = workbench.teamCredit?.bind(workbench);
  return {
    ...(teamCredit && {
      teamCredit: async () =>
        teamCreditSchema
          .nullable()
          .parse(await teamCredit({ readsApprovalQuote: true })),
    }),
    ...(workbench.watchTeamCredit && {
      watchTeamCredit: workbench.watchTeamCredit.bind(workbench),
    }),
    team: async () => teamIdentitySchema.parse(await workbench.team()).team,
    computers: async (input) =>
      workbenchComputerDirectorySchema.parse(await workbench.computers(input)),
    directory: async () =>
      workbenchDirectorySchema.parse(await workbench.directory()),
    platformDestinations: async () =>
      platformDestinationsSchema.parse(await workbench.platformDestinations()),
    platformDestinationGroups: async () =>
      platformDestinationGroupsSchema.parse(
        (await workbench.platformDestinationGroups?.()) ?? [],
      ),
    settingsSections: async () =>
      z
        .array(z.string())
        .nullable()
        .parse(await workbench.settingsSections()),
    openPlatformDestination: (id) => workbench.openPlatformDestination(id),
    takeAppOpenRequest: async () => {
      const request = await workbench.takeAppOpenRequest();
      return request === null
        ? null
        : Schema.decodeUnknownSync(appOpenInputSchema)(request);
    },
    memberAvatar: async () => parseMemberAvatar(await workbench.memberAvatar()),
    agents: async () =>
      workbench.agents ? parseTeamAgentFaces(await workbench.agents()) : [],
    watchAgentWork: sharedWorkWatch(workbench),
    platform,
    requestGill: (input) => workbench.requestGill(input),
    readGillMedia: workbench.readGillMedia?.bind(workbench),
    watchGillChanges: (input, onChanged) =>
      workbench.watchGillChanges(input, onChanged),
    host,
  };
}
