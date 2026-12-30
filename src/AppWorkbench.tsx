import {
  askForWindow,
  inUseInFront,
  personFocused,
  pressable,
  returnKeyboard,
  watchTabIntoFrame,
  type WindowRequest,
} from "./frame-focus.js";
import type { DesktopMethods } from "./desktop-api.js";
import { waitForOffer } from "./wait-for-offer.js";
import { desktopSettingsHandler } from "./desktop/consent.js";
import { AppError, type FileNavigationInput } from "@fungi.computer/agar";
import type {
  AppOpenInput,
  AppOpenAsker,
  AppOpenPresentation,
  AttributedAppOpen,
} from "@fungi.computer/agar/apps";
import { type AppBarItem } from "@fungi.computer/caps/blocks/app-bar";
import { ResizeHandle } from "@fungi.computer/caps/components/resize-handle";
import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { useShowAfter } from "@fungi.computer/caps/lib/show-after";
import { useQueryClient } from "@tanstack/react-query";
import { tourtoisQueryKeys } from "./queries.js";
import { StandingToaster } from "@fungi.computer/caps/components/standing-toaster";
import { toast, Toaster } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES, WORKBENCH_STANDING } from "./app-toast.js";
import { DesktopNoticeToaster } from "./desktop-notices.js";
import { failureMessage } from "@fungi.computer/agar/errors";
import { WindowSnapPreview } from "@fungi.computer/caps/components/window";
import {
  MaosaicoRegion,
  useLayer,
  useMaosaicoLayout,
} from "@fungi.computer/maosaico";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  addressKey,
  projectAppCatalog,
} from "@fungi.computer/nacre/app-directory";
import { reconcileAppDirectory } from "./app-directory-reconciliation.js";
import {
  launchSelection,
  refreshWidgetSelection,
  refreshWindowSelection,
} from "./selection-refresh.js";
import {
  useSelectionRecoveries,
  useShellRefusalRecovery,
} from "./use-selection-recovery.js";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import { appDirectoryQueryOptions, useAppDirectory } from "./app-directory.js";
import { useAppsNotUpdated } from "./apps-not-updated.js";
import { unsavedDesktop } from "./desktop-resolve.js";
import { AppIcon } from "./app-icon.js";
import { tileGap } from "./tile-gap.js";
import {
  appForRole,
  composeOpenRequests,
  launchForSurfaceGill,
  createAppLaunchDescriptor,
  attachWindowComputer,
  launchComputerId,
  launchForComputer,
  findFileNavigationApp,
  findOpenFileCommand,
  launchForRoleIntent,
  openRecipient,
  reopenAppWindow,
  requireHandledNavigation,
  openInFront,
  resolveFileEditorWindow,
  type ComputersUnread,
  type AppDirectoryApp,
  type ComputerOption,
} from "./app-launch.js";
import {
  useAppSurfaceHost,
  type TourtoisAppSurfaceHost,
} from "./app-surface.js";
import {
  hasVisibleAppWindows,
  type AppLaunchDescriptor,
} from "./app-windows.js";
import { OpeningSummary } from "./opening-summary.js";
import { useAppWish } from "./app-wish.js";
import { desktopVisibility } from "./desktop-visibility.js";
import { AppPane, FocusedWindowControls } from "./AppPane.js";
import { WorkbenchAppBar } from "./WorkbenchAppBar.js";
import { DesktopMenuBar } from "./DesktopMenuBar.js";
import { useQuickChat, type WorkWatch } from "./use-quick-chat.js";
import { quickChatRequest, type TeamAgentFace } from "./top-bar-agent.js";
import { Sigil } from "@fungi.computer/sigils";
import type { PlatformControls } from "./platform-controls.js";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { DesktopGillTransport } from "./desktop/row-gill.js";
import {
  parseSettingsLocation,
  settingsOpenRequest,
  type SettingsLocation,
} from "./settings-routes.js";
import { ShellCommandDialogs, useShellCommands } from "./shell-commands.js";
import { Desktop, type DesktopProps } from "./desktop/Desktop.js";
import type { DesktopLayoutClient } from "./desktop-client.js";
import { useAppOpenUrlHandoff } from "./useAppOpenUrlHandoff.js";
import {
  useAppTileMount,
  useAppWindowManager,
  type WindowEvents,
} from "./useAppWindowManager.js";
import { FILE_HANDOFF_NOTICE_KEY } from "@fungi.computer/agar/notices";
import { clearAppNotice } from "./desktop-notices.js";
import { centeredFrame, useWindowSession } from "./window-session.js";
import { FirstChatWait } from "./first-chat-wait.js";

import { useDirectoryCommands } from "./useDirectoryCommands.js";

const appDirectoryFailureTitles = {
  close: "App could not be closed",
  replace: "App could not be replaced",
  reconfigure: "App permissions could not be updated",
};

/** An open as any host sends it: one built before `askedBy` leaves it out. */
type ReceivedAppOpen = AppOpenPresentation &
  Partial<Pick<AttributedAppOpen, "askedBy">>;

function useEmptyAppBarLabel(loading: boolean, failed: boolean): ReactNode {
  const shown = useShowAfter(loading);
  if (loading && !shown) return null;
  if (loading)
    return (
      <span aria-hidden="true" className="flex gap-sm">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton
            key={index}
            className="block rounded-field"
            style={{ width: 24, height: 24 }}
          />
        ))}
      </span>
    );
  if (failed) return "Apps unavailable";
  return "Apps will appear here when available.";
}

/** "Edit avatar…" exists only where the host backs avatar Settings. */
const avatarMenuAction = (
  sections: readonly string[] | undefined,
  open: () => void,
): (() => void) | undefined =>
  sections === undefined || sections.includes("avatar") ? open : undefined;

/** Choosing Floating with nothing open would otherwise show no change. */
function announceFloating(
  tiled: boolean,
  projection: Parameters<typeof hasVisibleAppWindows>[0],
): void {
  if (!tiled && !hasVisibleAppWindows(projection))
    toast("New windows will float", {
      id: "workbench-layout",
      toasterId: WORKBENCH_NOTICES,
    });
}

/** The trial's starter Apps that are still being set up, if the host says so. */
const installingApps = (
  directory: WorkbenchDirectory | undefined,
): WorkbenchDirectory["installing"] => directory?.installing;

/** Windows cover the desktop, so Show desktop runs before arranging it. */
function arrangeDesktop(
  hide: () => Promise<void> | null,
  arrange: () => void,
  onFailure: (message: string) => void,
): void {
  const hiding = hide();
  if (!hiding) {
    arrange();
    return;
  }
  void hiding.then(arrange).catch((cause: unknown) => {
    console.error("Arrange desktop could not show the desktop", cause);
    onFailure(failureMessage("The desktop could not be shown", cause));
  });
}

/**
 * The Apps a restore may open: none yet while the Team's Computers are still
 * being read, because each window's launch names whether the Team has any.
 */
function restorableApps<App>(
  apps: readonly App[] | undefined,
  computersLoading: boolean,
): readonly App[] | undefined {
  return computersLoading ? undefined : apps;
}

export type AppWorkbenchProps = Readonly<{
  teamId: string;
  teamName: string;
  initialComputerId: string | null;
  computers: readonly ComputerOption[];
  computersUnavailable: boolean;
  /** Why the Computers are unavailable, when they are. */
  computersUnread?: ComputersUnread | undefined;
  /**
   * The Team's Computers are still being read. Each window's launch names
   * whether the Team has Computers, so restored windows wait for the answer
   * rather than open with "unknown" and reopen once it arrives.
   */
  computersLoading: boolean;
  paneLayerRef: RefObject<HTMLDivElement>;
  phone: boolean;
  extraPanes?: (context: {
    activeId: string | null;
    order: readonly string[];
    focus: (id: string) => void;
  }) => ReactNode;
  initialFocusId?: string;
  onLayoutChange?: ((tiled: boolean) => void) | undefined;
  extraLaunchers?: readonly AppBarItem[];
  /** The Settings sections the host backs; absent means every section. */
  settingsSections?: readonly string[] | undefined;
  settingsLaunchers?: readonly Readonly<{
    id: string;
    label: string;
    icon?: ReactNode;
    location: SettingsLocation;
  }>[];
  systemMenuItems?: ReactNode;
  /** Read the Team's App directory through the host's `directory()` port. */
  directoryReader: () => Promise<WorkbenchDirectory>;
  /** The Team's Agents through the host's `agents()` port. */
  agentsReader: () => Promise<readonly TeamAgentFace[]>;
  workWatch?: WorkWatch;
  /** Take the host address's App-open handoff once, instead of this URL's. */
  takeAppOpenRequest?: () => Promise<AppOpenInput | null>;
  /** Team administration, rendered by the host with the owner's authority. */
  platform: PlatformControls;
  desktopStorage: AppStorage;
  desktopMethods: DesktopMethods;
  gills: DesktopGillTransport;
}>;

/** Phone Home uses the same public shell command as the keyboard. */
function phoneShowDesktop(
  phone: boolean,
  covered: boolean,
  host: TourtoisAppSurfaceHost | null,
  onFailure: (message: string) => void,
): (() => void) | undefined {
  if (!phone || !covered || !host) return undefined;
  return () => {
    void host
      .execute({ namespace: "shell", id: "desktop.show" }, { origin: "menu" })
      .then((outcome) => {
        if (outcome.status !== "handled") {
          console.error("Phone Show desktop refused", outcome);
          onFailure(
            `The desktop could not be shown: the host answered ${outcome.status}.`,
          );
        }
      })
      .catch((cause: unknown) => {
        console.error("Phone Show desktop failed", cause);
        onFailure(failureMessage("The desktop could not be shown", cause));
      });
  };
}

/** The Settings App stands for itself among the Apps, like every other App. */
const ownLaunchers = <Launcher,>(
  launchers: readonly Launcher[],
  apps: readonly AppBarItem[],
): readonly Launcher[] =>
  apps.some(({ keywords }) => keywords?.includes("settings")) ? [] : launchers;

const lostConnection = "workbench-lost-connection";

/** A new Settings window has room for its sidebar. */
const settingsSize = { width: 1040, height: 720 };

/** The surface that holds the inbox role: Grove, where setup and quick chat open. */
function inboxSurfaceOf(
  directory:
    { roles: Record<string, { surfaceId: string | null }> } | undefined,
): string | null {
  return directory?.roles.inbox?.surfaceId ?? null;
}

/**
 * Where the shell's notices sit. On a phone the Toaster's own placement stands:
 * the top edge, clear of a window's composer at the bottom. Elsewhere they
 * keep the bottom-right corner.
 */
function noticePlacement(phone: boolean) {
  return phone
    ? {}
    : { position: "bottom-right" as const, offset: 24, mobileOffset: 24 };
}

export function AppWorkbench({
  paneLayerRef,
  phone,
  teamId,
  teamName,
  initialComputerId,
  computers,
  computersUnavailable,
  computersUnread,
  computersLoading,
  extraPanes,
  initialFocusId,
  onLayoutChange,
  extraLaunchers = [],
  settingsLaunchers = [],
  settingsSections,
  systemMenuItems,
  directoryReader,
  agentsReader,
  workWatch,
  takeAppOpenRequest,
  platform,
  desktopStorage,
  desktopMethods,
  gills,
}: AppWorkbenchProps) {
  const setSettingsLocation = platform.openSettings;
  const [appDialOpen, setAppDialOpen] = useState(false);
  const appDialOpenRef = useRef(appDialOpen);
  appDialOpenRef.current = appDialOpen;
  // Layout-menu editing and the desktop controls share this common ancestor.
  const [desktopEditor, setDesktopEditor] =
    useState<DesktopProps["editor"]>(null);
  const enterDesktopEditor = (editor: NonNullable<DesktopProps["editor"]>) => {
    arrangeDesktop(
      hideVisibleWindows,
      () => {
        setDesktopEditor(editor);
      },
      setAppStatus,
    );
  };
  // The windows on screen. A window off screen starts its App when it is
  // shown, so the opening summary names only these.
  const [onScreen, setOnScreen] = useState<ReadonlySet<string>>(new Set());
  const reportOnScreen = useCallback((windowId: string, shown: boolean) => {
    setOnScreen((current) => {
      if (current.has(windowId) === shown) return current;
      const next = new Set(current);
      if (shown) next.add(windowId);
      else next.delete(windowId);
      return next;
    });
  }, []);
  const appDialContainer = useLayer("popover");
  const noticeContainer = useLayer("toast");
  const layout = useMaosaicoLayout();
  const { activeId, focus, mode, order } = layout;
  const latestLayout = useRef(layout);
  useLayoutEffect(() => {
    latestLayout.current = layout;
  });
  const revealVersion = useRef(0);
  const appSurfaceHost = useAppSurfaceHost();
  const {
    window: windowRecovery,
    widget: widgetRecovery,
    shell: shellRecovery,
    notices: selectionNotices,
    stuck: stuckWindows,
    latest: latestSelection,
  } = useSelectionRecoveries();
  const shellEvents: WindowEvents = {
    onNavigation: (input, callerWindowId, askedBy) =>
      openNavigation(input, callerWindowId, askedBy),
    onAppOpen: (input) => openApp(input),
    onAppRole: (role) => {
      const chosen = appForRole(
        appsQuery.data?.apps ?? [],
        directoryRoles,
        role,
      );
      return Promise.resolve(
        chosen ? { displayName: chosen.displayName ?? null } : null,
      );
    },
    onSelectionChanged: (launch) => refreshAppDirectory(launch),
    onComputerCreated: (launch, computerId) =>
      openCreatedComputer(launch.windowId, computerId),
    onAppFocus: (launch) => {
      onFrameFocus(launch.windowId);
    },
  };
  const queryClient = useQueryClient();
  const appWindows = useAppWindowManager(appSurfaceHost, teamId, shellEvents);
  // Hidden windows wait for attachment. Reveal an explicitly requested window
  // before awaiting its host, or a zoomed sibling prevents that host starting.
  // Session restoration keeps the original manager and its lazy background work.
  const placeNewWindow = useRef<(launch: AppLaunchDescriptor) => void>(
    () => undefined,
  );
  const requestedWindows = useMemo(() => {
    async function reveal<Result>(
      request: () => Promise<Result>,
      windowId?: string,
    ): Promise<Result> {
      const previousZoom = latestLayout.current.zoomedId;
      const version = ++revealVersion.current;
      layout.zoom(null);
      let failed = true;
      try {
        const result = await request();
        // Mount failures are projected by the manager rather than rejected.
        const failure = appWindows
          .read()
          .windows.find(
            (window) =>
              window.windowId === windowId && window.status === "error",
          );
        if (failure)
          throw failure.error instanceof Error
            ? failure.error
            : new Error("The App did not report why it could not open.", {
                cause: failure.error,
              });
        failed = false;
        return result;
      } finally {
        const currentZoom = latestLayout.current.zoomedId;
        if (
          failed &&
          previousZoom !== null &&
          version === revealVersion.current &&
          (currentZoom === null || currentZoom === previousZoom)
        )
          layout.zoom(previousZoom);
      }
    }
    return {
      ...appWindows,
      open: (
        launch: AppLaunchDescriptor,
        wait?: Readonly<{ attachWithinMs: number }>,
      ) => {
        placeNewWindow.current(launch);
        return reveal(() => appWindows.open(launch, wait), launch.windowId);
      },
      restore: (windowId: string) =>
        reveal(() => appWindows.restore(windowId), windowId),
      restoreHidden: () => reveal(() => appWindows.restoreHidden()),
    };
  }, [appWindows, layout.zoom]);
  const mountAppTile = useAppTileMount(appSurfaceHost, teamId, {
    ...shellEvents,
    onSelectionChanged: (launch) => refreshWidget(launch),
  });
  const appProjection = useSyncExternalStore(
    appWindows.subscribe,
    appWindows.read,
    appWindows.read,
  );
  useEffect(() => {
    // A mount becoming ready does not renew the recovery budget: only a move to
    // another selection or closing the window does.
    const live = new Map(
      appProjection.windows.map((w) => [w.windowId, launchSelection(w.launch)]),
    );
    windowRecovery.keep(live);
    selectionNotices.keep(live);
  }, [appProjection, windowRecovery, selectionNotices]);
  // Boxed, so the same failure a second time is a second notice.
  const [notice, setNotice] = useState<{ status: string | Error } | null>(null);
  const setAppStatus = useCallback((status: string | Error | null) => {
    setNotice(status === null ? null : { status });
  }, []);
  // Browser network state cannot establish host reachability (notably local
  // Oyster on loopback). Show recovery only for an observed App failure.
  useEffect(() => {
    const appStatus = notice?.status;
    if (!appStatus) return;
    const disconnected =
      appStatus instanceof AppError && appStatus.code === "DISCONNECTED";
    let message =
      appStatus instanceof Error
        ? failureMessage("This App couldn’t complete that request", appStatus)
        : appStatus;
    if (disconnected) message = "This App lost its connection.";
    const options = { closeButton: true, dismissible: true };
    if (disconnected) {
      toast(message, {
        ...options,
        id: lostConnection,
        toasterId: WORKBENCH_STANDING,
        duration: Infinity,
        description: "Reload the workspace to reconnect.",
        action: {
          label: "Reload",
          onClick: () => {
            window.location.reload();
          },
        },
      });
    } else {
      toast.dismiss(lostConnection);
      toast(message, {
        ...options,
        id: "workbench-status",
        toasterId: WORKBENCH_NOTICES,
      });
    }
  }, [notice]);
  const editAvatar = avatarMenuAction(settingsSections, () => {
    menuAction(() => {
      setSettingsLocation({ category: "avatar" });
    });
  });
  const hideVisibleWindows = () => {
    if (!hasVisibleAppWindows(appWindows.read())) return null;
    layout.zoom(null);
    const hiding = appWindows.hideAll();
    afterHide("");
    return hiding;
  };
  /** A menu command's failure is a notice, never only a console line. */
  const menuAction = (run: () => void) => {
    try {
      run();
    } catch (cause) {
      console.error("Menu action failed", cause);
      setAppStatus(
        cause instanceof Error
          ? cause
          : failureMessage("That could not be completed", cause),
      );
    }
  };
  const reconciledDirectoryRef = useRef<readonly AppDirectoryApp[] | null>(
    null,
  );
  // The stored-window restore yields to the latest request in this page.
  const focusRequest = useRef<WindowRequest | null>(null);
  const askFor = useCallback(
    (id: string) => {
      focusRequest.current = askForWindow(
        id,
        appWindows.read().windows,
        focusRequest.current,
        performance.now(),
      );
    },
    [appWindows],
  );
  const focusWindow = useCallback(
    (id: string) => {
      askFor(id);
      focus(id);
      requestAnimationFrame(() => {
        // An open Apps panel owns focus even before its search takes focus
        // on the next frame; landing in a window would dismiss the panel.
        if (
          appDialOpenRef.current ||
          appDialContainer?.contains(document.activeElement)
        )
          return;
        // Another window was asked for since; it takes the keyboard.
        if (focusRequest.current?.windowId !== id) return;
        focus(id);
        const pane = [
          ...(paneLayerRef.current?.querySelectorAll<HTMLElement>(
            "[data-window-id]",
          ) ?? []),
        ].find((candidate) => candidate.dataset.windowId === id);
        // Window activation establishes a Tab starting point; its title is
        // a control only when the person deliberately navigates to it.
        if (pane && !pane.contains(document.activeElement))
          pane.focus({ preventScroll: true });
      });
    },
    [appDialContainer, askFor, focus, paneLayerRef],
  );
  // Tabbing into an App asks for its window; the keyboard is already there.
  const latestFocus = useRef(focus);
  useLayoutEffect(() => {
    latestFocus.current = focus;
  });
  useEffect(
    () =>
      watchTabIntoFrame(
        () => paneLayerRef.current,
        (id) => {
          askFor(id);
          latestFocus.current(id);
        },
      ),
    [askFor, paneLayerRef],
  );
  /** The keyboard goes to the desktop's Apps button, with no window to take it. */
  const focusDesktop = useCallback(() => {
    requestAnimationFrame(() => {
      paneLayerRef.current
        ?.closest(".tourtois-workbench-layout")
        ?.querySelector<HTMLButtonElement>(".caps-app-bar-launcher-button")
        ?.focus();
    });
  }, [paneLayerRef]);
  /**
   * A window asked for earlier has answered. It takes the keyboard only if the
   * person has not asked for, clicked or pressed in another one meanwhile.
   */
  const handOver = (windowId: string) => {
    if (
      focusRequest.current?.windowId === windowId &&
      latestLayout.current.activeId === windowId
    )
      focusWindow(windowId);
  };
  /**
   * A new window failed to open. The keyboard returns to the window the person
   * was in, or the next one still shown, unless they have since gone to another.
   */
  const handBack = (failedId: string, previousId: string | null) => {
    if (focusRequest.current?.windowId !== failedId) return;
    const { activeId: current, stacking } = latestLayout.current;
    if (current !== failedId && current !== previousId) return;
    const shown = appWindows
      .read()
      .windows.filter(
        (item) => item.windowId !== failedId && item.status !== "minimized",
      )
      .map((item) => item.windowId);
    const next =
      previousId !== null && shown.includes(previousId)
        ? previousId
        : ([...stacking].reverse().find((id) => shown.includes(id)) ??
          shown.at(-1));
    if (next !== undefined) {
      focusWindow(next);
      return;
    }
    // The failed window is asked for no longer, so no pending frame of it
    // takes the keyboard from the desktop.
    focusRequest.current = null;
    focusDesktop();
  };
  /** The person asked for this App: it comes in front and takes the keyboard. */
  const focusAsked = (windowId: string) => {
    layout.raise(windowId);
    focusWindow(windowId);
  };
  /** An App's frame took the keyboard: raise it, unless it did so by itself. */
  const onFrameFocus = (windowId: string) => {
    const request = focusRequest.current;
    const { windows } = appWindows.read();
    const asked = personFocused(windowId, request, {
      activated: navigator.userActivation.isActive,
      now: performance.now(),
      reachable: pressable(paneLayerRef.current, windowId),
      inFront: inUseInFront(windowId, layout.stacking, windows, activeId),
    });
    const wanted = windows.find((item) => item.windowId === request?.windowId);
    // Raise only: the App already holds the keyboard inside its frame.
    if (asked || wanted === undefined || wanted.status === "minimized")
      focus(windowId);
    else returnKeyboard(paneLayerRef.current, wanted.windowId);
  };
  const [hiddenWindowId, setHiddenWindowId] = useState<string | null>(null);
  const afterHide = (id: string) => {
    if (layout.zoomedId === id) layout.zoom(null);
    setHiddenWindowId(id);
  };
  // Maosaico owns recent-focus order. Once the hidden pane stops participating,
  // move keyboard focus to its chosen window instead of the last-created App.
  useLayoutEffect(() => {
    if (hiddenWindowId === null || activeId === hiddenWindowId) return;
    setHiddenWindowId(null);
    if (activeId !== null) focusWindow(activeId);
    else focusDesktop();
  }, [activeId, hiddenWindowId, focusWindow, focusDesktop]);
  const activeWindow = appProjection.windows.find(
    (item) => item.windowId === activeId && item.status !== "minimized",
  );
  const activeSurfaceId = activeWindow?.launch.surfaceId ?? null;
  // The App owns its history; a refusal or failure leaves Back in place.
  const goBack = (windowId: string) => {
    void appWindows.back(windowId).catch((cause: unknown) => {
      console.error("App workbench operation failed", cause);
    });
  };
  const goForward = (windowId: string) => {
    void appWindows.forward(windowId).catch((cause: unknown) => {
      console.error("App workbench operation failed", cause);
    });
  };
  // The shell's window keys run through Whistle so /keys, the `:` line and
  // which-key list them; these are the behaviors behind those commands.
  const stepTarget = (step: -1 | 1) =>
    order.length < 2
      ? undefined
      : order[
          (Math.max(0, order.indexOf(activeId ?? "")) + step + order.length) %
            order.length
        ];
  const desktopOwner = useRef<DesktopLayoutClient | null>(null);
  const openSettingsApp = useRef<
    (location: SettingsLocation, fresh?: boolean) => Promise<boolean>
  >(() => Promise.resolve(false));
  useEffect(() => {
    let retired = false;
    let registration:
      | Awaited<ReturnType<PlatformControls["registerDesktopSettings"]>>
      | undefined;
    const close = (value: typeof registration) => {
      if (value)
        void value.close().catch((cause: unknown) => {
          console.error("Desktop settings registration close failed", cause);
          return { kind: "failed", cause };
        });
    };
    void platform
      .registerDesktopSettings({
        ...desktopSettingsHandler(() => desktopOwner.current),
        openSettingsApp: (location) =>
          openSettingsApp.current(parseSettingsLocation(location)),
      })
      .then((value) => {
        if (retired) close(value);
        else registration = value;
      })
      .catch((cause: unknown) => {
        console.error("Desktop settings registration failed", cause);
        setAppStatus(
          "Desktop settings are unavailable. Reopen the desktop to try again.",
        );
        return { kind: "failed", cause };
      });
    return () => {
      retired = true;
      close(registration);
    };
  }, [platform]);

  const receiveDesktopOwner = useCallback(
    (owner: DesktopLayoutClient | null) => {
      desktopOwner.current = owner;
    },
    [],
  );
  const shellCommands = useShellCommands(appSurfaceHost, {
    openApp: () => {
      setAppDialOpen(true);
    },
    showDesktop: async () => {
      layout.zoom(null);
      if (hasVisibleAppWindows(appWindows.read())) {
        const hiding = appWindows.hideAll();
        afterHide("");
        await hiding;
      } else {
        await requestedWindows.restoreHidden();
        const restored = appWindows
          .read()
          .windows.find((item) => item.status !== "minimized");
        if (restored) focusWindow(restored.windowId);
      }
    },
    focusStep: (step) => {
      const next = stepTarget(step);
      if (!next) return;
      layout.zoom(null);
      focusAsked(next);
    },
    swapStep: (step) => {
      const next = stepTarget(step);
      if (next && activeId) layout.swap(activeId, next);
    },
    toggleZoom: () => {
      if (activeId) layout.zoom(layout.zoomedId === activeId ? null : activeId);
    },
    back: () => {
      if (activeId) goBack(activeId);
    },
    forward: () => {
      if (activeId) goForward(activeId);
    },
  });
  // The App's command focus catches up when the person closes Apps. Only the
  // open panel holds it back: the menu that switches Apps on a phone shares
  // the panel's layer, and its choice must bring that App's own commands.
  useEffect(() => {
    if (appDialOpen) return;
    appSurfaceHost?.focus?.(activeSurfaceId);
  }, [appSurfaceHost, activeSurfaceId, activeWindow?.status, appDialOpen]);
  const {
    query: appsQuery,
    apps: listedApps,
    needsUpdate,
    roles: directoryRoles,
    settingUp,
    nextDirectory,
    notUpdated,
  } = useAppDirectory(teamId, directoryReader);
  useAppsNotUpdated(notUpdated);
  // A new Team has no saved desktop, and the directory says so. Its first
  // desktop is then drawn from the directory alone, without waiting for
  // Tourtois's backend to start. Once per page: a later desktop may be saved.
  const firstDesktop = useRef(true);
  // The Desktop reopens when this callback changes, so a new reader does not.
  const firstReader = useRef(directoryReader);
  const readUnsavedDesktop = useCallback(async () => {
    if (!firstDesktop.current) return null;
    firstDesktop.current = false;
    const directory = await queryClient
      .query({
        ...appDirectoryQueryOptions(teamId, firstReader.current),
        staleTime: "static",
      })
      .catch((cause: unknown) => {
        // The directory query shows its own failure and offers Retry.
        console.info("The desktop is read without the App directory", cause);
        return null;
      });
    const stored = directory?.shellStorage;
    if (
      directory === null ||
      stored === undefined ||
      stored.savedKeys.includes("desktop")
    )
      return null;
    return unsavedDesktop(projectAppCatalog(directory), stored.canWriteTeam);
  }, [queryClient, teamId]);
  const windowMoves = useRef(new Set<Promise<unknown>>());
  const pageCheck = useRef(0);
  const canLeave = useRef<(asked?: true) => number | null>(() => null);
  const saveLayout = useRef<() => void>(() => undefined);
  canLeave.current = (asked) => {
    // The host asks this before it leaves the page: a move or resize a moment
    // ago is sent now, while the desktop is still up.
    if (asked) saveLayout.current();
    // A window whose App never started holds nothing, so none has to be open.
    return windowMoves.current.size === 0 &&
      (asked || appWindows.read().windows.length === 0) &&
      desktopEditor === null &&
      !appDialOpen &&
      !layout.interacting &&
      document.querySelector('dialog[open], [role="dialog"]:not([hidden])') ===
        null &&
      !document.activeElement?.matches(
        'input, textarea, [contenteditable="true"]',
      )
      ? appWindows.read().windows.length
      : null;
  };
  const requestPageUpdate = useCallback(
    (asked?: true) => {
      if (asked) {
        platform.checkPageUpdate?.(
          () => canLeave.current(true),
          selectionNotices.stalePage,
          true,
        );
        return;
      }
      const request = ++pageCheck.current;
      void (async () => {
        // Recovery owns retry-triggered reads/admissions after followSelection
        // returns. Wait for those current moves too, not future retry timers.
        while (request === pageCheck.current) {
          await Promise.allSettled([
            windowRecovery.whenIdle(),
            widgetRecovery.whenIdle(),
            shellRecovery.whenIdle(),
            ...windowMoves.current,
          ]);
          if (windowMoves.current.size === 0) break;
        }
        if (request !== pageCheck.current) return;
        platform.checkPageUpdate?.(
          () => canLeave.current(),
          selectionNotices.stalePage,
          asked,
        );
      })();
    },
    [platform, selectionNotices, windowRecovery, widgetRecovery, shellRecovery],
  );
  const refetchApps = appsQuery.refetch;
  useEffect(
    () =>
      platform.subscribeChanges(() => {
        void refetchApps();
      }),
    [platform, refetchApps],
  );
  const launchFor = (
    installation: AppDirectoryApp,
    currentLaunch?: AppLaunchDescriptor,
  ) => {
    return createAppLaunchDescriptor(
      installation,
      currentLaunch
        ? launchComputerId(currentLaunch.href)
        : (appsQuery.data?.computer?.computerId ?? initialComputerId),
      window.location.origin,
      computers,
      computersUnavailable,
    );
  };
  /** What a widget's App would open on now. */
  const widgetLaunch = useRef<
    (surfaceId: string) => AppLaunchDescriptor | null
  >(() => null);
  widgetLaunch.current = (surfaceId) => {
    const app = appsQuery.data?.apps.find(
      (entry) => entry.surfaceId === surfaceId,
    );
    return app ? launchFor(app) : null;
  };
  const readSelection = async () => {
    const refreshed = await appsQuery.refetch({ throwOnError: true });
    return refreshed.data?.apps ?? [];
  };
  const readWindowSelection = async () => {
    const apps = await latestSelection.current.readSelection();
    reconciledDirectoryRef.current = apps;
    return apps;
  };
  const followSelection = async (
    launch: AppLaunchDescriptor,
    reload?: boolean,
    listed?: readonly AppDirectoryApp[],
  ) => {
    const moving = refreshWindowSelection({
      recovery: windowRecovery,
      appWindows,
      launch,
      reload,
      listed,
      recovered: platform.reportWindowRecovery,
      readApps: readWindowSelection,
      launchFor,
      ready: async (next) =>
        (await platform.prepareReplacement?.(next)) ?? true,
      notify: (notice) => {
        if (notice.kind === "kept")
          selectionNotices.set(launch.windowId, "gave-up");
        else if (notice.kind === "failed")
          setAppStatus(
            failureMessage(
              appDirectoryFailureTitles[notice.action],
              notice.cause,
            ),
          );
        else selectionNotices.set(launch.windowId, notice.kind);
      },
    });
    windowMoves.current.add(moving);
    try {
      return (await moving).kind;
    } finally {
      windowMoves.current.delete(moving);
    }
  };
  /**
   * Replace one window for the person's own Reload. It waits out a Team's move,
   * then asks the App, which saves what it holds or keeps the window.
   */
  const reloadWindow = async (windowId: string) => {
    const current = appWindows
      .read()
      .windows.find((window) => window.windowId === windowId);
    if (!current) return "moved";
    windowRecovery.forget(windowId);
    const kind = await followSelection(current.launch, true);
    if (kind === "waiting") return "waiting";
    return kind === "replaced" || kind === "gone" ? "moved" : "stayed";
  };
  // A wait outlives the render it began in: it acts through the latest one.
  latestSelection.current = {
    listedApps,
    readSelection,
    reloadWindow,
    get requestPageUpdate() {
      return platform.checkPageUpdate
        ? () => {
            requestPageUpdate(true);
          }
        : undefined;
    },
    reloadPage: () => {
      // Only a person's explicit fallback request reaches here, never a poll.
      if (
        window.confirm(
          "Reload this page? Any unsent text in open Apps will be lost.",
        )
      )
        window.location.reload();
    },
  };
  const refreshAppDirectory = async (launch: AppLaunchDescriptor) =>
    (await followSelection(launch)) === "replaced";
  const refreshWidget = async (launch: AppLaunchDescriptor) => {
    await refreshWidgetSelection({
      recovery: widgetRecovery,
      launch,
      listed: listedApps ?? [],
      readApps: () => latestSelection.current.readSelection(),
    });
    return false;
  };
  useShellRefusalRecovery({
    platform,
    roles: directoryRoles,
    listedApps,
    recovery: shellRecovery,
    notices: selectionNotices,
    latest: latestSelection,
  });

  /** The file whose editor window failed to open, for that window's Reopen. */
  const unopened = useRef<{
    input: FileNavigationInput;
    callerWindowId: string;
    editorWindowId: string;
  } | null>(null);
  const openNavigation = async (
    input: FileNavigationInput,
    callerWindowId: string,
    askedBy: AppOpenAsker | undefined,
  ): Promise<void> => {
    try {
      await deliverFile(input, askedBy);
    } catch (cause) {
      const editor = findFileNavigationApp(listedApps ?? [], directoryRoles);
      const failed = appWindows
        .read()
        .windows.find(
          (window) =>
            window.launch.surfaceId === editor?.surfaceId &&
            window.failedWhile === "opening" &&
            window.error !== undefined,
        );
      unopened.current = failed
        ? { input, callerWindowId, editorWindowId: failed.windowId }
        : null;
      throw cause;
    }
    unopened.current = null;
    clearAppNotice(callerWindowId, FILE_HANDOFF_NOTICE_KEY);
  };
  const reopened = (windowId: string) => {
    const pending = unopened.current;
    const window = appWindows
      .read()
      .windows.find((item) => item.windowId === windowId);
    // Still failed: the card stays, and its next Reopen tries the file again.
    if (pending?.editorWindowId !== windowId || window?.error !== undefined)
      return;
    // Reopen is the person's own press, whoever asked for the file first.
    void openNavigation(pending.input, pending.callerWindowId, "person").catch(
      (cause: unknown) => {
        console.error("The file was not opened again", cause);
        setAppStatus(failureMessage("The file could not be opened", cause));
      },
    );
  };

  const deliverFile = async (
    input: FileNavigationInput,
    askedBy: AppOpenAsker | undefined,
  ): Promise<void> => {
    // The editor takes the keyboard either way; only the person's own file
    // comes in front of the floating windows.
    // A host built before `askedBy` says nothing for a person's own file.
    const showEditor = askedBy === "agent" ? focusWindow : focusAsked;
    if (!appSurfaceHost)
      throw new Error("Open an editor App before opening this file.");
    const launch = await resolveFileEditorWindow({
      apps: listedApps ?? [],
      roles: directoryRoles,
      appWindows: requestedWindows,
      appSurfaceHost,
      computerId: input.computerId,
      computers,
      computersUnread,
      origin: window.location.origin,
      focusWindow: showEditor,
      onPermissionNeeded: (app) => {
        setSettingsLocation({
          category: "apps",
          appKey: addressKey(app.address),
          section: "permissions",
        });
      },
    });
    const previousLaunch = launch;
    const nextLaunch = launchForComputer(launch, input.computerId);
    try {
      await requestedWindows.restore(launch.windowId);
      // File navigation carries the source Computer. Reconfigure Inkcap's
      // mounted host first so its open-file command receives the exact
      // target; the existing iframe and command contribution stay in place.
      await appWindows.reconfigure(launch.windowId, nextLaunch);
      const mounted = appWindows
        .read()
        .windows.find((window) => window.windowId === launch.windowId);
      if (mounted?.launch.href !== nextLaunch.href)
        throw new Error("The editor could not use the source Computer.");
      showEditor(launch.windowId);
      appSurfaceHost.focus?.(launch.surfaceId);

      const openFile = findOpenFileCommand(
        appSurfaceHost.snapshot(),
        launch.surfaceId,
      );
      if (!openFile)
        throw new Error("The editor's open-file command is unavailable.");
      const outcome = await appSurfaceHost.execute(openFile.command, {
        origin: "programmatic",
        arguments: input,
      });
      requireHandledNavigation(outcome, launch.title);
    } catch (error) {
      if (
        appWindows
          .read()
          .windows.some(
            (window) =>
              window.windowId === launch.windowId &&
              window.launch.href === nextLaunch.href,
          )
      )
        await appWindows
          .reconfigure(launch.windowId, previousLaunch)
          .catch((cause: unknown) => {
            console.error("App workbench operation failed", cause);
            return undefined;
          });
      // The editor's window stays: the person can see it and try again.
      throw error;
    }
  };

  const openAppPermissions = (surfaceId: string) => {
    const app = directory.find((item) => item.surfaceId === surfaceId);
    setSettingsLocation({
      category: "apps",
      appKey: app ? addressKey(app.address) : null,
      section: "permissions",
    });
  };
  /**
   * An App window created a Computer. Re-read the Team's Computers and App
   * directory so the window's offer includes it, then open it there. A Computer
   * the App is not granted stays unselected and says so.
   */
  const openCreatedComputer = async (
    windowId: string,
    computerId: string,
  ): Promise<void> => {
    await queryClient.invalidateQueries({
      queryKey: tourtoisQueryKeys.workbenchComputers(teamId),
    });
    await appsQuery.refetch();
    // The window's offer follows the directory it was refreshed from: wait for
    // the window projection to list the Computer. An App that is not granted it
    // never gets the offer, so one bounded wait ends in the existing refusal.
    await waitForOffer(appWindows, windowId, computerId);
    await selectWindowComputer(windowId, computerId);
  };
  /** The person chose another Computer in one window's status bar. */
  const selectWindowComputer = async (
    windowId: string,
    computerId: string,
  ): Promise<void> => {
    setAppStatus(null);
    try {
      await attachWindowComputer(appWindows, windowId, computerId);
    } catch (cause) {
      console.error("App workbench operation failed", cause);
      setAppStatus("Computer unavailable. Review this App's permissions.");
      const surfaceId = appWindows
        .read()
        .windows.find((item) => item.windowId === windowId)?.launch.surfaceId;
      if (surfaceId) openAppPermissions(surfaceId);
    }
  };

  const presentApp = async (
    apps: readonly AppDirectoryApp[],
    input: ReceivedAppOpen,
  ) => {
    const requested = launchForRoleIntent(
      apps,
      directoryRoles,
      input,
      composeOpenRequests.request.generate(),
      (app) => launchFor(app),
    );
    const existing = appWindows
      .read()
      .windows.some((item) => item.windowId === requested.windowId);
    // Anything but the person's own open takes its tile where it is.
    // A host built before `askedBy` marks only an Agent's open, in `origin`.
    if ((input.askedBy ?? input.origin ?? "person") === "person")
      layout.raise(requested.windowId);
    await openInFront(
      requestedWindows,
      requested,
      requested.title,
      focusWindow,
    );
    // An open window keeps its App: it is handed the new request.
    if (existing) await reopenAppWindow(appWindows, requested);
    focusWindow(requested.windowId);
  };
  // A link or an App can ask for an App that is still being installed.
  const wishForApp = useAppWish<ReceivedAppOpen>({
    settingUp,
    nextDirectory,
    keyOf: (input) =>
      "appId" in input ? `app-${input.appId}` : `role-${input.role}`,
    waiting: "Opening the App…",
    open: (input) => {
      const app = openRecipient(directory, directoryRoles, input);
      return app && launchFor(app) ? presentApp(directory, input) : null;
    },
  });
  const openApp = async (input: ReceivedAppOpen) => {
    const current = await appsQuery.refetch({ throwOnError: true });
    const apps = current.data?.apps ?? [];
    if (
      !openRecipient(apps, directoryRoles, input) &&
      current.data?.installing?.some((entry) => entry.state === "installing") &&
      (await wishForApp(input))
    )
      return;
    await presentApp(apps, input);
  };

  useAppOpenUrlHandoff({
    teamId,
    host: appSurfaceHost,
    ready: appsQuery.isSuccess,
    takeAppOpenRequest,
    // The page address and the host's handoff are the person's own.
    onOpen: (input) => openApp({ ...input, askedBy: "person" }),
    setError: setAppStatus,
  });
  useEffect(() => {
    if (initialFocusId) focus(initialFocusId);
  }, [focus, initialFocusId]);

  useEffect(() => {
    if (!listedApps) return;
    const recovering = windowRecovery.listed(listedApps);
    windowMoves.current.add(recovering);
    void recovering.finally(() => windowMoves.current.delete(recovering));
    if (reconciledDirectoryRef.current === listedApps) {
      reconciledDirectoryRef.current = null;
      return;
    }
    const moving = reconcileAppDirectory(
      appWindows,
      listedApps,
      launchFor,
      (action, cause) => {
        setAppStatus(failureMessage(appDirectoryFailureTitles[action], cause));
      },
      async (launch) =>
        (await followSelection(launch, false, listedApps)) === "replaced",
    );
    windowMoves.current.add(moving);
    void moving.then(
      () => windowMoves.current.delete(moving),
      (cause: unknown) => {
        windowMoves.current.delete(moving);
        setAppStatus(failureMessage("Open Apps could not be updated", cause));
      },
    );
  }, [appWindows, listedApps, initialComputerId, computers]);

  // React Query keeps the same directory object across Hub-only releases.
  // Start only after this read's window moves (including replacement) finish.
  useEffect(() => {
    if (appsQuery.dataUpdatedAt) requestPageUpdate();
    return () => {
      pageCheck.current += 1;
    };
  }, [appsQuery.dataUpdatedAt, requestPageUpdate]);

  const directory = useMemo(() => listedApps ?? [], [listedApps]);
  const windowSession = useWindowSession({
    setup: platform.setup,
    storage: desktopStorage,
    manager: appWindows,
    apps: restorableApps(listedApps, computersLoading),
    launchFor: (app) => launchFor(app),
    snapshot: {
      tiled: mode === "tiled",
      activeWindowId: activeId,
      zoomedWindowId: layout.zoomedId,
      stacking: layout.stacking,
      windows: appProjection.windows.map((item) => ({
        windowId: item.windowId,
        surfaceId: item.launch.surfaceId,
        status: item.status,
      })),
    },
    inboxSurfaceId: inboxSurfaceOf(appsQuery.data),
    installing: installingApps(appsQuery.data),
    bounds: layout.bounds,
    restoreStacking: layout.restoreStacking,
    zoom: layout.zoom,
    interacting: layout.interacting,
    phone,
    onTiledChange: onLayoutChange,
    focusWindow,
    focusRequest: () => focusRequest.current,
    onError: setAppStatus,
  });
  saveLayout.current = windowSession.saveForLeaving;
  // Settings opens over the desktop, in front of a floating Grove. A person
  // who tiles or moves it keeps it there while it stays open.
  placeNewWindow.current = ({ roles, windowId }) => {
    const open = appWindows
      .read()
      .windows.some((item) => item.windowId === windowId);
    if (!open && roles.includes("settings"))
      windowSession.placeFloating(
        windowId,
        centeredFrame(layout.bounds, settingsSize),
      );
  };
  const openSettingsWindow = async (
    launch: AppLaunchDescriptor,
    location: SettingsLocation,
  ) => {
    const { windowId } = launch;
    const request = {
      ...launch,
      openRequest: settingsOpenRequest(
        location,
        composeOpenRequests.request.generate(),
      ),
    };
    const windows = () => appWindows.read().windows;
    const open = windows().some((item) => item.windowId === windowId);
    focusAsked(windowId);
    try {
      if (open) {
        await requestedWindows.restore(windowId);
        await appWindows.reconfigure(windowId, request);
      } else {
        await requestedWindows.open(request);
        // Only now is there a window to put the keyboard in.
        handOver(windowId);
      }
    } catch (cause) {
      // An open window says itself what went wrong, and offers to try again.
      if (!windows().some((item) => item.windowId === windowId)) throw cause;
      console.error("The Settings App did not open", cause);
    }
  };
  // The host asks for the Settings App, whoever wanted to see a page of it.
  const openSettings = useAppWish<SettingsLocation>({
    settingUp,
    nextDirectory,
    keyOf: () => "settings",
    waiting: "Opening Settings…",
    open: (location) => {
      const app = appForRole(directory, directoryRoles, "settings");
      const launch = app && launchFor(app);
      return launch ? openSettingsWindow(launch, location) : null;
    },
  });
  openSettingsApp.current = openSettings;
  /** An App that is already open comes forward instead of opening twice. */
  const bringForward = (windowId: string) => {
    // Restoring shows the window before its App answers. The pick is asked for
    // now, so no slower App takes the front from it meanwhile.
    const restoring = requestedWindows.restore(windowId);
    focusAsked(windowId);
    void restoring
      .then(() => {
        handOver(windowId);
      })
      .catch((cause: unknown) => {
        console.error("App workbench operation failed", cause);
        setAppStatus(failureMessage("App could not be restored", cause));
      });
  };
  const launchApp = (
    installation: AppDirectoryApp,
    requestedLaunch?: AppLaunchDescriptor,
  ) => {
    const windowId = "app:" + installation.surfaceId;
    const launch = requestedLaunch ?? launchFor(installation);
    if (!launch) {
      setAppStatus(
        installation.availability !== "available"
          ? `${installation.displayName ?? "App"} is unavailable.`
          : `${installation.displayName ?? "App"} has nothing to open here.`,
      );
      return;
    }
    setAppStatus(null);
    layout.raise(windowId);
    performance.mark("fungi.app-open.tourtois-launch-start");
    const existing = appWindows
      .read()
      .windows.find((item) => item.windowId === windowId);
    const previousId = latestLayout.current.activeId;
    const opening = existing
      ? openInFront(requestedWindows, launch, launch.title, focusWindow).then(
          () =>
            launch.openRequest === null
              ? undefined
              : reopenAppWindow(appWindows, launch),
        )
      : requestedWindows.open(launch);
    // An open window was asked for above; a new one is asked for here, while
    // its App is still loading.
    if (!existing) focusWindow(windowId);
    void opening
      .then(() => {
        performance.mark("fungi.app-open.tourtois-launch-ready");
        handOver(windowId);
      })
      .catch((cause: unknown) => {
        console.error("App workbench operation failed", cause);
        if (!existing) handBack(windowId, previousId);
        setAppStatus(
          failureMessage(
            `${installation.displayName ?? "App"} could not be opened`,
            cause,
          ),
        );
      });
  };
  const { grove, quickChat, quickChatFace } = useQuickChat({
    teamId,
    platform,
    storage: desktopStorage,
    agentsReader,
    workWatch,
    windows: appProjection.windows,
    directory: appsQuery.data,
    roles: directoryRoles,
  });
  /**
   * Quick chat is Grove's window: forward if it is already open, otherwise
   * opened floating at the centre of the workspace, and asked for the Agent's
   * chat with its composer.
   */
  const openQuickChat = () => {
    if (!grove) {
      setAppStatus(
        "Quick chat needs Grove, and this Team has no Grove that can open right now.",
      );
      return;
    }
    const windowId = "app:" + grove.surfaceId;
    const existing = appWindows
      .read()
      .windows.find((item) => item.windowId === windowId);
    if (!existing)
      windowSession.placeFloating(windowId, centeredFrame(layout.bounds));
    const launch = existing?.launch ?? launchFor(grove);
    if (!launch) {
      launchApp(grove);
      return;
    }
    launchApp(grove, {
      ...launch,
      openRequest: quickChatRequest(
        quickChat,
        composeOpenRequests.request.generate(),
      ),
    });
  };
  useDirectoryCommands({
    host: appSurfaceHost,
    directory,
    manager: requestedWindows,
    launchFor,
    onFocus: focusAsked,
    onError: setAppStatus,
  });
  // A dashboard App opens as the Team's workspace, never as a window in it.
  const windowApps = useMemo(
    () =>
      directory.filter((installation) => !installation.roles.includes("shell")),
    [directory],
  );
  const launchableItems: AppBarItem[] = windowApps
    .filter((installation) => launchFor(installation) !== null)
    .map((installation) => {
      const windowId = "app:" + installation.surfaceId;
      return {
        id: windowId,
        label: installation.displayName ?? "App",
        keywords: installation.roles,
        icon: <AppIcon roles={installation.roles} icon={installation.icon} />,
        onSelect: () => {
          if (appProjection.windows.some((item) => item.windowId === windowId))
            bringForward(windowId);
          else launchApp(installation);
        },
      };
    });
  const appLaunchers = [...launchableItems];
  appLaunchers.push(
    ...ownLaunchers(settingsLaunchers, launchableItems).map((launcher) => {
      const item = {
        id: launcher.id,
        label: launcher.label,
        onSelect: () => {
          setSettingsLocation(launcher.location);
        },
      };
      return launcher.icon ? { ...item, icon: launcher.icon } : item;
    }),
    ...extraLaunchers,
  );
  const visibility = desktopVisibility({
    hasVisibleWindows:
      hasVisibleAppWindows(appProjection) ||
      order.some(
        (id) => !appProjection.windows.some((window) => window.windowId === id),
      ),
    hasTiledWindows: order.length > 0,
    mode,
    zoomedId: layout.zoomedId,
    phone,
  });
  const emptyLabel = useEmptyAppBarLabel(
    appsQuery.isLoading,
    appsQuery.isError,
  );
  const covered = visibility === "covered";
  const desktopRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (desktopRef.current) desktopRef.current.inert = covered;
  }, [covered]);
  return (
    <div className="tourtois-workbench-layout">
      <DesktopMenuBar
        phone={phone}
        onShowDesktop={phoneShowDesktop(
          phone,
          covered,
          appSurfaceHost,
          setAppStatus,
        )}
        teamName={teamName}
        appBar={
          <WorkbenchAppBar
            phone={phone}
            container={appDialContainer}
            isOpen={appDialOpen}
            launcherLabels="wrap"
            onOpenChange={setAppDialOpen}
            emptyLabel={emptyLabel}
            windows={appProjection.windows.map((projection) => ({
              id: projection.windowId,
              label: projection.launch.title,
              icon: (
                <AppIcon
                  roles={projection.launch.roles}
                  icon={
                    directory.find(
                      (app) => app.surfaceId === projection.launch.surfaceId,
                    )?.icon
                  }
                />
              ),
              active: activeId === projection.windowId,
              onSelect: () => {
                bringForward(projection.windowId);
              },
              onClose: () => {
                void appWindows
                  .close(projection.windowId)
                  .then(() => {
                    if (
                      !appWindows
                        .read()
                        .windows.some(
                          (item) => item.windowId === projection.windowId,
                        )
                    )
                      afterHide(projection.windowId);
                  })
                  .catch((cause: unknown) => {
                    console.error("App workbench operation failed", cause);

                    setAppStatus(
                      failureMessage("The App could not be closed", cause),
                    );
                  });
              },
            }))}
            launchers={appLaunchers}
            launcher={{
              label: "Apps",
              icon: <Sigil name="allApps" size={20} />,
            }}
          />
        }
        onOpenSettings={() => {
          menuAction(() => {
            setSettingsLocation({
              category: "apps",
              appKey: null,
              section: "permissions",
            });
          });
        }}
        onEditAvatar={editAvatar}
        focusedId={activeWindow?.windowId ?? null}
        title={activeWindow?.launch.title ?? "Apps"}
        tiled={mode === "tiled"}
        onLayoutChange={
          onLayoutChange
            ? (tiled) => {
                layout.zoom(null);
                onLayoutChange(tiled);
                announceFloating(tiled, appProjection);
              }
            : undefined
        }
        onQuickChat={openQuickChat}
        chat={quickChatFace}
        onRestoreLayout={
          layout.zoomedId
            ? () => {
                layout.zoom(null);
              }
            : undefined
        }
        onArrangeDesktop={() => {
          enterDesktopEditor("arrange");
        }}
        launcherEditor={{
          available: appsQuery.isSuccess,
          open: () => {
            enterDesktopEditor("launcher");
          },
        }}
        focusedControls={
          activeWindow ? (
            <FocusedWindowControls
              key={activeWindow.windowId}
              projection={activeWindow}
              app={directory.find(
                (app) => app.surfaceId === activeWindow.launch.surfaceId,
              )}
              onOpenPermissions={() => {
                openAppPermissions(activeWindow.launch.surfaceId);
              }}
            />
          ) : null
        }
        systemMenuItems={systemMenuItems}
      />
      {noticeContainer
        ? createPortal(
            <>
              <Toaster
                id={WORKBENCH_NOTICES}
                {...noticePlacement(phone)}
                style={{ fontFamily: "var(--font-sans)" }}
                closeButton
              />
              <StandingToaster id={WORKBENCH_STANDING} closeButton />
              <DesktopNoticeToaster />
            </>,
            noticeContainer,
          )
        : null}
      <div className="relative min-h-0 flex-1">
        <MaosaicoRegion
          layer="desktop"
          style={{ position: "absolute", inset: 0 }}
          data-desktop-visibility={visibility}
          ref={desktopRef}
          aria-hidden={covered ? true : undefined}
        >
          <Desktop
            phone={phone}
            snapshotScope={teamId}
            editor={desktopEditor}
            onEditorChange={setDesktopEditor}
            onOwner={receiveDesktopOwner}
            launcherItems={launchableItems}
            onAllApps={() => {
              setAppDialOpen(true);
            }}
            installing={installingApps(appsQuery.data)}
            inboxSurfaceId={inboxSurfaceOf(appsQuery.data)}
            onRetryInstall={platform.retryInstall}
            mountSurface={(container, target, signal, onUse, events) => {
              const app = windowApps.find(
                (app) => app.surfaceId === target.surfaceId,
              );
              const launch = app ? launchFor(app) : null;
              if (!launch)
                return Promise.reject(
                  new Error("The widget's App is unavailable."),
                );
              // Which release the widget mounts on, and when the directory
              // was read, so a first load on an older release can be traced.
              console.debug("Widget mounting", {
                surfaceId: target.surfaceId,
                releaseId: launch.releaseId,
                directoryReadAt: new Date(
                  appsQuery.dataUpdatedAt,
                ).toISOString(),
                mountedAt: new Date().toISOString(),
              });
              const request = composeOpenRequests.request.generate();
              return mountAppTile(
                container,
                launchForSurfaceGill(launch, target, request),
                signal,
                onUse,
                events,
              ).then((mounted) => ({
                ...mounted,
                requestLeave: () => {
                  const next = widgetLaunch.current(target.surfaceId);
                  return (
                    mounted.requestClose?.(
                      next === null
                        ? undefined
                        : launchForSurfaceGill(next, target, request),
                    ) ?? true
                  );
                },
              }));
            }}
            paused={covered}
            windowsOver={visibility === "partial"}
            apps={windowApps}
            needsUpdate={needsUpdate}
            onAppSettings={(app) => {
              setSettingsLocation({
                category: "apps",
                appKey: app === null ? null : addressKey(app.address),
                section: "permissions",
              });
            }}
            loading={appsQuery.isLoading}
            unavailable={appsQuery.isError}
            directoryError={appsQuery.error}
            onOpen={(input) => {
              void openApp({ ...input, askedBy: "person" }).catch(
                (cause: unknown) => {
                  console.error("Gill destination could not be opened", cause);
                  setAppStatus(
                    failureMessage(
                      "The widget’s App could not be opened",
                      cause,
                    ),
                  );
                },
              );
            }}
            computersForGill={(surfaceId) => {
              const app = windowApps.find((app) => app.surfaceId === surfaceId);
              return app ? (launchFor(app)?.computers ?? []) : [];
            }}
            storage={desktopStorage}
            methods={desktopMethods}
            unsaved={readUnsavedDesktop}
            transport={gills}
            onRetryApps={() => {
              void appsQuery.refetch();
            }}
          />
        </MaosaicoRegion>
        <MaosaicoRegion
          layer="windows"
          style={{ height: "100%", pointerEvents: "none" }}
          ref={paneLayerRef}
          className="tourtois-pane-layer"
          data-layout-mode={mode}
          data-desktop={visibility}
        >
          <OpeningSummary
            windows={appProjection.windows.filter((item) =>
              onScreen.has(item.windowId),
            )}
          />
          {appProjection.windows.map((projection, index) => {
            const app = directory.find(
              (item) => item.surfaceId === projection.launch.surfaceId,
            );
            return (
              <AppPane
                key={projection.windowId}
                phoneLayout={phone}
                index={index}
                seedFrame={windowSession.seedFrame(projection.windowId)}
                onFrame={windowSession.reportFrame}
                floats={windowSession.floatsOf(projection.windowId)}
                onFloats={windowSession.setWindowFloats}
                focusWindow={focusWindow}
                onFrameFocus={onFrameFocus}
                afterHide={afterHide}
                onBack={goBack}
                onForward={goForward}
                manager={appWindows}
                onReopened={reopened}
                projection={projection}
                nextLaunch={app ? launchFor(app, projection.launch) : null}
                onReloadStuck={
                  stuckWindows.has(projection.windowId)
                    ? selectionNotices.reloadWindow
                    : undefined
                }
                icon={app?.icon}
                onError={setAppStatus}
                onSelectComputer={(windowId, computerId) => {
                  void selectWindowComputer(windowId, computerId);
                }}
                onChooseComputer={openAppPermissions}
                onNewComputer={() => {
                  setSettingsLocation({ category: "computers" });
                }}
                onScreen={reportOnScreen}
              />
            );
          })}
          <FirstChatWait
            words={windowSession.firstChatWait}
            phone={phone}
            bounds={layout.bounds}
          />
          {extraPanes?.({ activeId, order, focus })}
          {layout.snapPreview && (
            <WindowSnapPreview
              data-snap-side={layout.snapPreview.side}
              style={{
                left: layout.snapPreview.frame.x,
                top: layout.snapPreview.frame.y,
                width: layout.snapPreview.frame.width,
                height: layout.snapPreview.frame.height,
                ...layout.stackingStyle,
              }}
            />
          )}
          {layout.divider ? (
            <ResizeHandle
              {...layout.divider.props}
              className="pointer-events-auto absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
              aria-label="Main window width"
              orientation="vertical"
              min={layout.divider.min}
              max={layout.divider.max}
              value={layout.divider.position}
              onValueChange={layout.resizeMain}
              style={{
                left: layout.divider.position + tileGap / 2,
                ...layout.divider.stackingStyle,
              }}
            />
          ) : null}
        </MaosaicoRegion>
      </div>
      <ShellCommandDialogs
        host={appSurfaceHost}
        state={shellCommands}
        focusedWindow={activeWindow}
        directoryApps={directory.map((app) => ({
          commands: app.commands,
          name: app.displayName ?? "App",
          roles: app.roles,
          surfaceId: app.surfaceId,
        }))}
        onStatus={setAppStatus}
        finalFocus={() =>
          // Ctrl K then O opens the App dial as this dialog closes; focus goes
          // to its search so typing filters, not back to the launcher button.
          appDialOpenRef.current
            ? document.querySelector<HTMLInputElement>(
                ".caps-app-bar-launchers input[type='search']",
              )
            : document.querySelector<HTMLButtonElement>(
                ".caps-app-bar-launcher-button",
              )
        }
      />
    </div>
  );
}
