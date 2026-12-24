import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
export type { SitesPort } from "./Sites.js";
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
import { MemberAvatarSource } from "./member-avatar.js";
import type { SettingsSectionPorts } from "./settings-sections.js";
export type {
  SettingsSectionPorts,
  TeamAdministrationPort,
} from "./settings-sections.js";
export {
  connectionAddedSchema,
  connectionToolsSchema,
  connectionsViewSchema,
  type ConnectionAccess,
  type ConnectionDraft,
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
} from "./vault-contract.js";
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
 * System Settings (App permissions, forks, default Apps, Team Git, sprite)
 * and one-click App access consent. The host renders them with the Team
 * owner's own authority; the dashboard only opens them and hears that the
 * Team's Apps changed.
 */
export type PlatformControls = Readonly<{
  /** Team setup facts; pending defaults chat to floating and open. Finished preserves member choice. */
  setup?: WorkbenchSetupPort | undefined;
  openSettings: (location: SettingsLocation) => void;
  /** Ask a trial Oyster to retry one starter App that failed to install. */
  retryInstall?: ((installationId: string) => Promise<void>) | undefined;
  registerDesktopSettings: (
    handler: WorkbenchDesktopSettings,
  ) => Promise<WorkbenchDesktopRegistration>;
  /** Observe Team App changes these controls made, to refresh a directory. */
  subscribeChanges: (listener: () => void) => () => void;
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

const overlayLayers = ["popover", "dialog", "toast", "tooltip"] as const;

/** The shell's own layer roots, or the body where no shell is mounted. */
function shellOverlays(): OverlayContainers {
  const find = (name: string) =>
    document.querySelector<HTMLElement>(`[data-maosaico-layer="${name}"]`) ??
    document.body;
  return {
    // Settings are dialogs: their menus and pickers must paint above them.
    popover: find("dialog"),
    dialog: find("dialog"),
    toast: find("toast"),
    tooltip: find("tooltip"),
  };
}

/**
 * Settings mount in their own React root, outside the shell's layers. Give
 * their dialogs the shell's dialog layer so toasts and other overlays paint in
 * the shell's order instead of under a window in the body.
 */
function ShellOverlays({ children }: { children: ReactNode }) {
  const [containers, setContainers] = useState(shellOverlays);
  useEffect(() => {
    const sync = () => {
      const next = shellOverlays();
      setContainers((current) =>
        overlayLayers.every((name) => current[name] === next[name])
          ? current
          : next,
      );
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, []);
  return <OverlayRoot containers={containers}>{children}</OverlayRoot>;
}

/** One host's platform controls; render them with `PlatformControlsView`. */
export function createPlatformControls(
  options?: Readonly<{
    sections: readonly SettingsLocation["category"][];
  }>,
): PlatformControlsHost {
  const sections = options?.sections.slice();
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
  const attachDesktopSettings = (handler: WorkbenchDesktopSettings) => {
    desktopHandler = handler;
    return () => {
      if (desktopHandler === handler) desktopHandler = undefined;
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
const SystemSettings = lazy(async () => {
  const module = await import("./SystemSettings.js");
  return { default: module.SystemSettings };
});

/** Loads settings on first open, then stays mounted so closing runs normally. */
function DeferredSystemSettings(props: ComponentProps<typeof SystemSettings>) {
  const [loaded, setLoaded] = useState(false);
  if (props.location !== null && !loaded) setLoaded(true);
  return loaded ? (
    <Suspense fallback={null}>
      <SystemSettings {...props} />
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
  const [settingsHeaderBottom, setSettingsHeaderBottom] = useState<
    number | null
  >(null);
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
      {notices ? (
        settingsHeaderBottom !== null && location !== null ? (
          <Toaster
            id={WORKBENCH_NOTICES}
            closeButton
            offset={{ top: settingsHeaderBottom + 8, left: 16, right: 16 }}
            mobileOffset={{
              top: settingsHeaderBottom + 8,
              left: 16,
              right: 16,
            }}
          />
        ) : (
          <Toaster id={WORKBENCH_NOTICES} closeButton />
        )
      ) : null}
      <AppAccessConsent request={consents.at(0) ?? null} />
      <DeferredSystemSettings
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
        onHeaderBottomChange={notices ? setSettingsHeaderBottom : undefined}
        restoreFocus={restoreFocus}
        ports={data}
      />
    </>
  );
  return (
    <ShellOverlays>
      {data.avatar === undefined ? (
        settings
      ) : (
        <MemberAvatarSource read={data.avatar.read}>
          {settings}
        </MemberAvatarSource>
      )}
    </ShellOverlays>
  );
}
