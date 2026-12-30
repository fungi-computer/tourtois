import type { AppLaunchDescriptor } from "./app-windows.js";
import type {
  TeamWorkbenchHostHandle,
  WorkbenchSetupPort,
} from "@fungi.computer/nacre/workbench";
import type { WorkbenchHostControls } from "@fungi.computer/nacre/workbench";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import { AppError } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import { Toaster, toast } from "@fungi.computer/caps/components/toaster";
import {
  OverlayRoot,
  type OverlayContainers,
} from "@fungi.computer/caps/components/overlay-root";
import {
  desktopGillAdditionSchema,
  desktopGillSelectionSchema,
  type WorkbenchDesktopSettings,
  type WorkbenchDesktopRegistration,
} from "@fungi.computer/nacre/workbench";
import { tourtoisQueryKeys } from "./queries.js";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { useQuery } from "@tanstack/react-query";
import type {
  AppPermissionOutcome,
  AppPermissionRequest,
} from "@fungi.computer/agar";
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";
import { AppAccessConsent, type AppAccessRequest } from "./AppAccessConsent.js";
import { RouterProvider, useRouterState } from "@tanstack/react-router";
import {
  createSettingsRouter,
  navigateSettings,
  settingsLocationSchema,
  type SettingsLocation,
} from "./settings-routes.js";
export { parseSettingsLocation } from "./settings-routes.js";
export { WORKBENCH_NOTICES };
import type { SettingsSectionPorts } from "./settings-sections.js";
export type {
  SettingsIdentity,
  SettingsSectionPorts,
} from "./settings-sections.js";
export {
  connectionToolsSchema,
  connectionsViewSchema,
  type ConnectionAccess,
  type ConnectionsPort,
  type ConnectionsView,
} from "./connections-contract.js";
export {
  agentModelsViewSchema,
  vaultViewSchema,
  VaultRefusal,
  type AgentModelChoiceDraft,
  type AgentModelsView,
  type VaultCredential,
  type VaultCredentialChange,
  type VaultDestination,
  type VaultModelKey,
  type VaultModelKeyDraft,
  type VaultPlacement,
  type VaultPort,
  type VaultSecretDraft,
  type VaultSubject,
  type VaultUse,
  type VaultView,
} from "@fungi.computer/nacre/settings-forms";
export type {
  KeyAppOption,
  KeyGrantOption,
  KeyGrantPreviewProps,
  KeyTargetOption,
  KeyChange,
  KeyIssueDraft,
  KeyIssueResult,
  KeysPort,
  KeysView,
} from "./Keys.js";

/**
 * Team administration a dashboard may ask for but never performs itself:
 * Settings (App permissions, keys, Connections, Computers, the Team itself)
 * and one-click App access consent. The host renders them with the Team
 * owner's own authority; the dashboard only opens them and hears that the
 * Team's Apps changed.
 */
export type PlatformControls = Readonly<{
  /** Team setup facts; pending defaults chat to floating and open. Finished preserves member choice. */
  setup?: WorkbenchSetupPort | undefined;
  openSettings: (location: SettingsLocation) => void;
  /** Ask the host to retry one App whose first setup failed. */
  retryInstall?: ((installationId: string) => Promise<void>) | undefined;
  registerDesktopSettings: (
    handler: WorkbenchDesktopSettings,
  ) => Promise<WorkbenchDesktopRegistration>;
  /** Observe Team App changes these controls made, to refresh a directory. */
  subscribeChanges: (listener: () => void) => () => void;
  /** Hear the host refuse the shell's own doors; absent where it never does. */
  subscribeShellRefusals?:
    | ((
        listener: (
          runningReleaseId?: string,
          runningAuthority?: string,
        ) => void,
      ) => () => void)
    | undefined;
  checkPageUpdate?: TeamWorkbenchHostHandle["checkPageUpdate"];
  reportWindowRecovery?: (() => void) | undefined;
  /** Whether the host admits this launch now; absent where it cannot say. */
  prepareReplacement?:
    ((launch: AppLaunchDescriptor) => Promise<boolean>) | undefined;
}>;

/** The mounted App asking for access, identified by its directory surface. */
export type AppAccessTarget = Readonly<{ surfaceId: string; title: string }>;

/** The host side: the controls plus the consent entry for child Apps. */
export type PlatformControlsHost = PlatformControls &
  Readonly<{
    openSettings: (
      location: SettingsLocation,
      options?: Readonly<{ restoreFocus: boolean; appInitiated?: boolean }>,
    ) => void;
    restoreSettingsFocus: () => boolean;
    desktopConsentReadyAt: () => number;
    /** A child App can suggest Settings; only the member's Review opens them. */
    suggestDesktopSettings: (target: AppAccessTarget) => void;
    requestAppAccess: WorkbenchHostControls["requestAppAccess"];
    /** View wiring: current location, navigation and the consent handler. */
    /** Settings the embedding host backs with real data and actions. */
    sections?: readonly SettingsLocation["category"][] | undefined;
    router: ReturnType<typeof createSettingsRouter>;
    navigate: (location: SettingsLocation | null) => void;
    /** The native dialog has finished closing, including its focus trap. */
    settingsClosed: () => void;
    subscribeSettingsClosed: (listener: () => void) => () => void;
    attach: (handler: PlatformControlsHost["requestAppAccess"]) => () => void;
    changed: () => void;
    attachDesktopSettings: (handler: WorkbenchDesktopSettings) => () => void;
    desktopSettings: WorkbenchDesktopSettings;
  }>;

const overlayLayers = ["dialog", "toast", "tooltip"] as const;

/**
 * Settings mount in their own React root, outside the shell's layers, yet must
 * paint in the shell's order. Each layer gets one element of ours that hangs in
 * the shell's layer, or in the body where no shell is mounted. A desktop that
 * reloads replaces its layers; ours stay, so an open page keeps what a person
 * was typing or about to confirm.
 */
function ShellOverlays({ children }: { children: ReactNode }) {
  const [containers] = useState((): OverlayContainers => {
    const [dialog, toast, tooltip] = overlayLayers.map(() => {
      const element = document.createElement("div");
      element.style.display = "contents";
      return element;
    });
    // Settings are dialogs: their menus and pickers must paint above them.
    return {
      popover: dialog ?? null,
      dialog: dialog ?? null,
      toast: toast ?? null,
      tooltip: tooltip ?? null,
    };
  });
  useLayoutEffect(() => {
    let focused: HTMLElement | null = null;
    let frame = 0;
    const enter = ({ target }: FocusEvent) => {
      focused = target instanceof HTMLElement ? target : null;
    };
    const leave = () => {
      // A field that left the document gets the keyboard back.
      if (focused?.isConnected === true) focused = null;
    };
    const sync = () => {
      // An open dialog hides the rest of the page from assistive technology.
      // It stays where it is until it closes: a new layer is hidden with it.
      const open =
        containers.dialog?.querySelector("[role$=dialog][data-open]") != null;
      const field = focused;
      let returned = false;
      for (const name of overlayLayers) {
        const element = containers[name];
        if (element === null || (open && element.isConnected)) continue;
        const layer =
          (open
            ? null
            : document.querySelector(`[data-maosaico-layer="${name}"]`)) ??
          document.body;
        if (element.parentElement === layer) continue;
        layer.append(element);
        returned = true;
      }
      if (!open || !returned || field === null) return;
      field.focus({ preventScroll: true });
      // The dialog answers the loss by focusing its own frame, one frame later.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const active = document.activeElement;
          if (active?.matches("[role$=dialog]") && active.contains(field))
            field.focus({ preventScroll: true });
        });
      });
    };
    sync();
    containers.dialog?.addEventListener("focusin", enter);
    containers.dialog?.addEventListener("focusout", leave);
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      containers.dialog?.removeEventListener("focusin", enter);
      containers.dialog?.removeEventListener("focusout", leave);
      for (const name of overlayLayers) containers[name]?.remove();
    };
  }, [containers]);
  return <OverlayRoot containers={containers}>{children}</OverlayRoot>;
}

/** What a host does about Settings that its desktop cannot open. */
export type SettingsAppHost = Readonly<{
  unavailable: (location: SettingsLocation, cause?: unknown) => void;
  /** The Settings App opened; nobody waits for a page of it any more. */
  opened?: () => void;
}>;

/** One host's platform controls; render them with `PlatformControlsView`. */
export function createPlatformControls(
  options?: Readonly<{
    sections?: readonly SettingsLocation["category"][];
    /** Set by a host whose Settings are an installed App. */
    settingsApp?: SettingsAppHost;
  }>,
): PlatformControlsHost {
  const sections = options?.sections?.slice();
  const settingsApp = options?.settingsApp;
  const requireOffered = (location: SettingsLocation | null) => {
    if (
      location !== null &&
      sections !== undefined &&
      !sections.includes(location.category)
    )
      throw new AppError("This host does not offer those Settings", {
        code: "CAPABILITY_DENIED",
        retryable: false,
      });
  };
  const router = createSettingsRouter();
  let restoreSettingsFocus = true;
  let settingsOpen = false;
  let appInitiated = false;
  let appReopenAllowedAt = 0;
  let consentReadyAt = 0;
  let handler: PlatformControlsHost["requestAppAccess"] | undefined;
  let desktopHandler: WorkbenchDesktopSettings | undefined;
  /** The page asked for before a desktop was there, as a link does. */
  let waitingForDesktop: SettingsLocation | undefined;
  /** The page the present desktop was asked for and has not answered yet. */
  let askedOfDesktop: SettingsLocation | undefined;
  const attachDesktopSettings = (handler: WorkbenchDesktopSettings) => {
    desktopHandler = handler;
    const waiting = waitingForDesktop;
    waitingForDesktop = undefined;
    if (waiting !== undefined) controls.openSettings(waiting);
    return () => {
      if (desktopHandler !== handler) return;
      desktopHandler = undefined;
      // A desktop that goes away unanswered leaves the wish to the next one.
      waitingForDesktop = askedOfDesktop;
      askedOfDesktop = undefined;
    };
  };
  const changeListeners = new Set<() => void>();
  const settingsCloseListeners = new Set<() => void>();
  const navigate = (next: SettingsLocation | null) => {
    requireOffered(next);
    void navigateSettings(router, next).catch((cause: unknown) => {
      console.error("Settings navigation failed", cause);
    });
  };
  const dismissedSuggestions = new Set<string>();
  let retireSuggestion: (() => void) | undefined;
  /** Open the Settings App at this page, once a desktop is there to hold it. */
  const openInApp = (next: SettingsLocation, app: SettingsAppHost) => {
    if (desktopHandler === undefined) {
      waitingForDesktop = next;
      return;
    }
    const asked = desktopHandler;
    const open = asked.openSettingsApp;
    if (open === undefined) {
      app.unavailable(next);
      return;
    }
    askedOfDesktop = next;
    /** Whether that desktop is still the one there is; it has answered. */
    const answered = () => {
      if (desktopHandler !== asked) return false;
      if (askedOfDesktop === next) askedOfDesktop = undefined;
      return true;
    };
    void open(next).then(
      (opened) => {
        if (!answered()) return;
        if (opened) app.opened?.();
        else app.unavailable(next);
      },
      (cause: unknown) => {
        if (!answered()) return;
        console.error("The Settings App could not open", cause);
        app.unavailable(next, cause);
      },
    );
  };
  /** A host without a Settings App draws them itself, in a dialog. */
  const showHere = (
    next: SettingsLocation,
    options: Parameters<PlatformControlsHost["openSettings"]>[1],
  ) => {
    if (
      options?.appInitiated &&
      (settingsOpen || Date.now() < appReopenAllowedAt)
    )
      throw new AppError(
        "Close Settings and wait before requesting desktop settings again.",
        { code: "CAPABILITY_DENIED", retryable: false },
      );
    if (!settingsOpen) {
      appInitiated = options?.appInitiated ?? false;
      consentReadyAt = appInitiated ? Date.now() + 500 : 0;
    }
    settingsOpen = true;
    // Navigation within the same dialog preserves its return-focus owner.
    restoreSettingsFocus =
      options?.restoreFocus ??
      (router.history.location.pathname === "/closed"
        ? true
        : restoreSettingsFocus);
    navigate(next);
  };
  const controls: PlatformControlsHost = Object.freeze({
    sections,
    attachDesktopSettings,
    registerDesktopSettings: (handler) => {
      const detach = attachDesktopSettings(handler);
      return Promise.resolve({
        close: () => {
          detach();
          return Promise.resolve();
        },
      });
    },
    desktopSettings: {
      readGill: async (input) => {
        const request = desktopGillSelectionSchema.parse(input);
        if (!desktopHandler)
          throw new AppError(
            "The desktop is unavailable. Reopen it and try again.",
            { code: "HOST_FAILURE", retryable: true },
          );
        return desktopHandler.readGill(request);
      },
      addGill: async (input) => {
        const request = desktopGillAdditionSchema.parse(input);
        if (!desktopHandler)
          throw new AppError(
            "The desktop is unavailable. Reopen it and try again.",
            { code: "HOST_FAILURE", retryable: true },
          );
        await desktopHandler.addGill(request);
      },
      removeGill: async (input) => {
        const request = desktopGillSelectionSchema.parse(input);
        if (!desktopHandler)
          throw new AppError(
            "The desktop is unavailable. Reopen it and try again.",
            { code: "HOST_FAILURE", retryable: true },
          );
        await desktopHandler.removeGill(request);
      },
    },
    openSettings: (
      next: SettingsLocation,
      options?: Parameters<PlatformControlsHost["openSettings"]>[1],
    ) => {
      requireOffered(next);
      if (settingsApp !== undefined) {
        if (options?.appInitiated) appReopenAllowedAt = Date.now() + 10_000;
        openInApp(next, settingsApp);
        return;
      }
      showHere(next, options);
    },
    restoreSettingsFocus: () => restoreSettingsFocus,
    desktopConsentReadyAt: () => consentReadyAt,
    suggestDesktopSettings: (target: AppAccessTarget) => {
      if (dismissedSuggestions.has(target.surfaceId)) return;
      if (settingsOpen || Date.now() < appReopenAllowedAt)
        throw new AppError(
          "Close Settings and wait before suggesting desktop widgets again.",
          {
            code: "CAPABILITY_DENIED",
            retryable: false,
          },
        );
      retireSuggestion?.();
      let retired = false;
      const id = toast(`${target.title} suggests desktop widgets`, {
        toasterId: "app-connections",
        position: "bottom-right",
        duration: 10_000,
        closeButton: true,
        onDismiss: () => {
          if (!retired) dismissedSuggestions.add(target.surfaceId);
        },
        action: (
          <Button
            variant="secondary"
            size="xs"
            aria-label="Review desktop widgets"
            onClick={() => {
              // A delayed Review must not replace another dialog or bypass its cooldown.
              if (!settingsOpen && Date.now() >= appReopenAllowedAt)
                controls.openSettings(
                  {
                    category: "apps",
                    appKey: target.surfaceId,
                    section: "desktop",
                  },
                  { restoreFocus: false, appInitiated: true },
                );
              retire();
            }}
          >
            Review
          </Button>
        ),
      });
      const retire = () => {
        // Sonner calls onDismiss for programmatic retirement too.
        retired = true;
        toast.dismiss(id);
      };
      retireSuggestion = retire;
    },
    subscribeChanges: (listener: () => void) => {
      changeListeners.add(listener);
      return () => {
        changeListeners.delete(listener);
      };
    },
    requestAppAccess: (target, input) =>
      handler === undefined
        ? Promise.resolve<AppPermissionOutcome>("declined")
        : handler(target, input),
    router,
    navigate,
    settingsClosed: () => {
      settingsOpen = false;
      if (appInitiated) appReopenAllowedAt = Date.now() + 10_000;
      appInitiated = false;
      consentReadyAt = 0;
      for (const listener of settingsCloseListeners) listener();
    },
    subscribeSettingsClosed: (listener: () => void) => {
      settingsCloseListeners.add(listener);
      return () => {
        settingsCloseListeners.delete(listener);
      };
    },
    attach: (next) => {
      handler = next;
      return () => {
        if (handler === next) handler = undefined;
      };
    },
    changed: () => {
      for (const listener of changeListeners) listener();
    },
  });
  return controls;
}

// Settings carry TanStack Form and the permission editors; load them on first
// open so the Team route does not ship them.
const SettingsWindow = lazy(async () => {
  const module = await import("./SettingsWindow.js");
  return { default: module.SettingsWindow };
});

/** Loads Settings on first open, then stays mounted so closing runs normally. */
function DeferredSettingsWindow(props: ComponentProps<typeof SettingsWindow>) {
  const [loaded, setLoaded] = useState(false);
  if (props.location !== null && !loaded) setLoaded(true);
  return loaded ? (
    <Suspense fallback={null}>
      <SettingsWindow {...props} />
    </Suspense>
  ) : null;
}

/** The consent dialog a host's own access policy may ask through. */
export type AppAccessDialog = Readonly<{
  /** Ask the member; resolves with their answer once the dialog settles. */
  ask: (
    request: Omit<AppAccessRequest, "settle">,
  ) => Promise<AppPermissionOutcome>;
  /** Open an App's Settings instead, as the member's "customize" answer. */
  customize: (location: SettingsLocation) => "customize";
}>;

/**
 * Data and implemented actions supplied by the embedding host. Every request
 * runs with the signed-in member's own authority on the host's side; a
 * dashboard App never receives their credentials, forms or results.
 */
export type PlatformControlsData = SettingsSectionPorts &
  Readonly<{
    directory(): Promise<WorkbenchDirectory>;
    /**
     * The host's owner consent flow: it decides what the App may be offered
     * from the owner's stored approvals, asks through `dialog` and saves the
     * grant itself. A dialog answer grants nothing on its own, so a host
     * without this flow declines every request.
     */
    requestAppAccess?(
      target: Parameters<WorkbenchHostControls["requestAppAccess"]>[0],
      input: AppPermissionRequest,
      dialog: AppAccessDialog,
    ): Promise<AppPermissionOutcome>;
  }>;

/** Tourtois owns the same Settings renderer on every embedding host. */
export function PlatformControlsView({
  teamId,
  controls,
  data,
  notices = false,
}: {
  teamId: string;
  controls: PlatformControlsHost;
  data: PlatformControlsData;
  /**
   * Mount the workbench notice toaster that Settings pages report failures
   * to. A host whose page has no Tourtois workbench in this bundle (Hub)
   * sets it; inside the Tourtois shell the workbench already mounts it.
   */
  notices?: boolean;
}) {
  const location = useRouterState({
    router: controls.router,
    select: (state) =>
      settingsLocationSchema
        .nullable()
        .parse(state.matches.at(-1)?.loaderData ?? null),
  });
  const restoreFocus = useSyncExternalStore(
    (changed) => controls.router.subscribe("onResolved", changed),
    controls.restoreSettingsFocus,
    () => true,
  );
  const directory = useQuery({
    queryKey: tourtoisQueryKeys.hostSettings(teamId),
    queryFn: () => data.directory(),
    enabled: location !== null,
  });
  // Every App that asks gets its question: one at a time, in the order asked.
  const [consents, setConsents] = useState<readonly AppAccessRequest[]>([]);
  useEffect(() => {
    const dialog: AppAccessDialog = {
      ask: (request) =>
        new Promise<AppPermissionOutcome>((resolve) => {
          const question: AppAccessRequest = {
            ...request,
            settle: (settled) => {
              setConsents((asked) => asked.filter((item) => item !== question));
              resolve(settled);
            },
          };
          setConsents((asked) => [...asked, question]);
        }),
      customize: (location) => {
        controls.openSettings(location);
        return "customize";
      },
    };
    const refreshAfterGrant = async (
      outcome: Promise<AppPermissionOutcome>,
    ): Promise<AppPermissionOutcome> => {
      const settled = await outcome;
      // The admitted App re-reads its grants and context without a reload.
      if (settled === "granted") controls.changed();
      return settled;
    };
    const attached = controls.attach((target, input) =>
      refreshAfterGrant(
        data.requestAppAccess?.(target, input, dialog) ??
          Promise.resolve("declined"),
      ),
    );
    return attached;
  }, [controls, data]);
  const settings = (
    <>
      <RouterProvider router={controls.router} />
      {notices ? <Toaster id={WORKBENCH_NOTICES} closeButton /> : null}
      <AppAccessConsent request={consents.at(0) ?? null} />
      <DeferredSettingsWindow
        location={location}
        sections={controls.sections}
        onNavigate={(next) => {
          controls.navigate(next);
          // Closing Settings may have changed roles, grants or forks.
          if (next === null) controls.changed();
        }}
        apps={directory.data?.apps ?? []}
        needsUpdate={directory.data?.needsUpdate}
        appCount={
          directory.data === undefined
            ? null
            : directory.data.apps.length +
              (directory.data.needsUpdate?.length ?? 0)
        }
        onAccepted={async () => {
          await directory.refetch({ throwOnError: true });
          controls.changed();
        }}
        desktopSettings={controls.desktopSettings}
        desktopConsentReadyAt={controls.desktopConsentReadyAt()}
        onClosed={controls.settingsClosed}
        restoreFocus={restoreFocus}
        ports={data}
      />
    </>
  );
  return <ShellOverlays>{settings}</ShellOverlays>;
}
