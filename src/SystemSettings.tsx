import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { SettingsSectionHead } from "./settings-item.js";
import { toast } from "@fungi.computer/caps/components/toaster";
import { failureMessage } from "@fungi.computer/agar/errors";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { Sites } from "./Sites.js";
import { AppCallPermissions } from "./AppCallPermissions.js";
import { SectionHeading } from "@fungi.computer/caps/blocks/section-heading";
import {
  AppDesktopSettings,
  type AppDesktopSettingsApp,
} from "./AppDesktopSettings.js";
import {
  addressKey,
  type AppDirectoryEntry,
} from "@fungi.computer/nacre/app-directory";
import type { WorkbenchDesktopSettings } from "@fungi.computer/nacre/workbench";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Connections } from "./Connections.js";
import { Keys, type KeyAppOption } from "./Keys.js";
import { Vault } from "./Vault.js";
import { AppIcon, DeclaredAppIcon } from "./app-icon.js";
import { AvatarSettings } from "./member-avatar.js";
import { SettingsNavigation } from "./SettingsNavigation.js";
import { SettingsHome } from "./SettingsHome.js";
import {
  offeredSettings,
  type SettingsSectionPorts,
} from "./settings-sections.js";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import {
  SettingsLeaveContext,
  type SettingsLeaveGuard,
} from "./settings-leave-guard.js";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@fungi.computer/caps/components/tabs";
import {
  WindowFrame,
  WindowHeader,
  WindowActions,
  type WindowHeaderProps,
} from "@fungi.computer/caps/components/window";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@fungi.computer/caps/components/dialog";

import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import type { SettingsLocation } from "./settings-routes.js";

type RejectedApp = NonNullable<WorkbenchDirectory["needsUpdate"]>[number];

const releaseFailureNotices = {
  invalid_release: "This version can't be opened by your Oyster.",
  artifact_missing: "Some files for this version are missing.",
  digest_mismatch: "This version's saved files are damaged.",
  asset_missing: "Some of this App's files are missing.",
} satisfies Record<NonNullable<RejectedApp["cause"]>, string>;

function AppUpdateNotice({ app }: { app: RejectedApp }) {
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timeout = globalThis.setTimeout(() => {
      setCopied(false);
    }, 2000);
    return () => {
      globalThis.clearTimeout(timeout);
    };
  }, [copied]);
  const copy = async () => {
    if (app.reinstallCommand === undefined) return;
    setCopied(false);
    setCopying(true);
    try {
      await navigator.clipboard.writeText(app.reinstallCommand);
      setCopied(true);
    } catch (cause) {
      console.error("App reinstall command copy failed", cause);
      toast.error(
        failureMessage(
          "The browser could not copy the reinstall command",
          cause,
        ),
        { toasterId: WORKBENCH_NOTICES },
      );
    } finally {
      setCopying(false);
    }
  };
  return (
    <>
      <DataRow
        data-skipped-app={app.installationId ?? app.appId}
        className="tourtois-skipped-app h-8 min-h-0"
      >
        <span
          className="tourtois-skipped-app-marker tourtois-settings-app-icon"
          aria-hidden="true"
        >
          <DeclaredAppIcon icon={app.icon} />
        </span>
        <span
          className="tourtois-skipped-app-name truncate"
          title={app.displayName}
        >
          {app.displayName}
        </span>
        <span className="tourtois-skipped-app-cause truncate">
          {app.cause === undefined
            ? "The App record needs updating"
            : releaseFailureNotices[app.cause]}
        </span>
      </DataRow>
      {app.reinstallHint === undefined ? null : (
        <DataRow className="tourtois-app-reinstall-hint h-8 min-h-0">
          <span>{app.reinstallHint}</span>
        </DataRow>
      )}
      {app.reinstallCommand === undefined ? null : (
        <DataRow
          data-app-reinstall={app.installationId ?? app.appId}
          className="tourtois-app-reinstall"
        >
          <code
            tabIndex={0}
            aria-label={`Reinstall command for ${app.displayName}`}
          >
            {app.reinstallCommand.split(" ").map((word, index) => (
              <Fragment key={index}>
                {index === 0 ? null : " "}
                <span className="tourtois-app-reinstall-word">{word}</span>
              </Fragment>
            ))}
          </code>
          <Button
            variant="ghost"
            size="sm"
            loading={copying}
            aria-label={`Copy reinstall command for ${app.displayName}`}
            onClick={() => void copy()}
          >
            {copied ? "Copied" : "Copy"}
          </Button>
        </DataRow>
      )}
    </>
  );
}

/** One system-settings surface. The menu only requests opening it. */
export function SystemSettings({
  location: requestedLocation,
  sections: ceiling,
  onNavigate,
  apps,
  needsUpdate = [],
  appCount,
  onAccepted,
  desktopSettings,
  desktopConsentReadyAt,
  onClosed,
  onHeaderBottomChange,
  restoreFocus,
  ports,
}: {
  location: SettingsLocation | null;
  /** The host's navigation ceiling; a section also needs its port. */
  sections?: readonly SettingsLocation["category"][] | undefined;
  onNavigate: (location: SettingsLocation | null) => void;
  apps: readonly (AppDesktopSettingsApp &
    Pick<
      AppDirectoryEntry,
      "address" | "installationId" | "appId" | "displayName" | "icon" | "calls"
    > &
    Readonly<{ roles: readonly string[] }>)[];
  /** Rejected identities have no permissions editor or launch authority. */
  needsUpdate?: WorkbenchDirectory["needsUpdate"];
  /** The directory's App count once read; null is not zero. */
  appCount: number | null;
  onAccepted: () => Promise<void>;
  desktopSettings: WorkbenchDesktopSettings;
  desktopConsentReadyAt: number;
  onClosed: () => void;
  /** Keep hosted notices below this floating window's actual header. */
  onHeaderBottomChange?: ((bottom: number | null) => void) | undefined;
  restoreFocus: boolean;
  /** The sections this host implements. */
  ports: SettingsSectionPorts;
}) {
  const sections = useMemo(
    () => offeredSettings(ceiling, ports),
    [ceiling, ports],
  );
  const location =
    requestedLocation !== null && sections.includes(requestedLocation.category)
      ? requestedLocation
      : null;
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const open = location !== null;
  useEffect(() => {
    if (!dialog || !open || !onHeaderBottomChange) return;
    const header = dialog.querySelector(".caps-window-header");
    if (!header) return;
    const measure = () => {
      onHeaderBottomChange(Math.ceil(header.getBoundingClientRect().bottom));
    };
    const observer = observerHost.ResizeObserver
      ? new observerHost.ResizeObserver(measure)
      : undefined;
    observer?.observe(dialog);
    observer?.observe(header);
    window.addEventListener("resize", measure);
    dialog.addEventListener("transitionend", measure);
    dialog.addEventListener("animationend", measure);
    measure();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      dialog.removeEventListener("transitionend", measure);
      dialog.removeEventListener("animationend", measure);
      onHeaderBottomChange(null);
    };
  }, [dialog, open, onHeaderBottomChange]);
  const {
    connections,
    keys,
    appPermissions: AppPermissions,
    appAdvanced: AppAdvanced,
  } = ports;
  const avatar = location?.category === "avatar";
  const connectors = location?.category === "connectors";
  const computersSection = location?.category === "computers";
  const keysSection = location?.category === "keys";
  const keysTarget = location?.category === "keys" ? location.target : "all";
  const keyContent = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const content = keyContent.current;
    if (keysTarget !== "media" || content === null) return;
    content.scrollTop = 0;
    content.querySelector<HTMLAnchorElement>("a")?.focus();
  }, [keysTarget]);
  const keyableApps: readonly KeyAppOption[] = useMemo(
    () =>
      apps.flatMap((app) =>
        app.installationId === null
          ? []
          : [
              {
                installationId: app.installationId,
                displayName: app.displayName ?? app.appId,
              },
            ],
      ),
    [apps],
  );
  const defaults = location?.category === "defaults";
  const home = location?.category === "home";
  const appSection = location?.category === "apps";
  // Load App editors only after an App is chosen, then retain their drafts
  // while moving between categories in this dialog.
  const [appsLoaded, setAppsLoaded] = useState(false);
  if (appSection && location.appKey !== null && !appsLoaded)
    setAppsLoaded(true);
  const appLocation = location?.category === "apps" ? location : null;
  const appKey = appLocation?.appKey ?? null;
  // A host without a Permissions or Advanced port never renders that tab.
  // Route requests for those sections (the window chrome's shield and gear)
  // land here too, so fold them into Desktop instead of a blank content area.
  const desktopOnly = AppPermissions === undefined;
  const advanced =
    AppAdvanced !== undefined && appLocation?.section === "advanced";
  const desktop =
    appLocation !== null &&
    !advanced &&
    (desktopOnly || appLocation.section !== "permissions");
  const selected = apps.find((app) => addressKey(app.address) === appKey);
  const guards = useRef(new Set<SettingsLeaveGuard>());
  const register = useCallback((guard: SettingsLeaveGuard) => {
    guards.current.add(guard);
    return () => {
      guards.current.delete(guard);
    };
  }, []);
  const [discard, setDiscard] = useState(false);
  const discardDestination = useRef<SettingsLocation | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const canClose = () => {
    const states = [...guards.current].map((read) => read());
    if (states.includes("pending") || states.includes("uncertain")) {
      setLeaveError(
        states.includes("pending")
          ? "Wait for the current request to finish before closing."
          : "Retry the uncertain request before closing so its request identity is preserved.",
      );
      return false;
    }
    setLeaveError(null);
    return true;
  };
  useEffect(() => {
    if (!location) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...guards.current].some((read) => read() !== "clean"))
        event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [location]);
  const requestNavigation = (next: SettingsLocation | null) => {
    if (!canClose()) return;
    if ([...guards.current].some((read) => read() === "dirty")) {
      discardDestination.current = next;
      setDiscard(true);
      return;
    }
    onNavigate(next);
  };
  const close = () => {
    requestNavigation(null);
  };
  const headerProps: WindowHeaderProps = {
    title: "System Settings",
    actions: <WindowActions title="System Settings" onClose={close} />,
  };
  if (location?.category === "selling" && location.appId !== null)
    headerProps.back = {
      label: "Back to Selling",
      onBack: () => {
        requestNavigation({ category: "selling", appId: null });
      },
    };
  return (
    <Dialog
      open={location !== null}
      onOpenChangeComplete={(open) => {
        if (!open) {
          setAppsLoaded(false);
          onClosed();
        }
      }}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        ref={setDialog}
        finalFocus={restoreFocus}
        initialFocus={
          keysTarget === "media"
            ? () => keyContent.current?.querySelector<HTMLElement>("a") ?? true
            : true
        }
        render={<WindowFrame floating />}
        keepMounted={false}
        className="tourtois-system-settings"
      >
        <DialogTitle className="sr-only">System Settings</DialogTitle>
        <DialogDescription className="sr-only">
          {desktopOnly
            ? "Your desktop and App settings."
            : "Your avatar, Channels, Connectors, App access and App settings."}
        </DialogDescription>
        <WindowHeader {...headerProps} />
        <SettingsLeaveContext.Provider value={register}>
          <div className="tourtois-settings-layout">
            <SettingsNavigation
              sections={sections}
              desktopOnly={desktopOnly}
              location={location}
              apps={apps}
              onNavigate={(next) => {
                if (location?.category === "selling" && location.appId !== null)
                  requestNavigation(next);
                else onNavigate(next);
              }}
            />
            {home ? (
              <SettingsHome
                sections={sections}
                desktopOnly={desktopOnly}
                team={ports.team}
                summary={{
                  appCount,
                  defaultAppCount: ports.summary?.defaultAppCount ?? null,
                  computerCount: ports.summary?.computerCount ?? null,
                }}
                onNavigate={onNavigate}
              />
            ) : null}
            {avatar && ports.avatar !== undefined ? (
              <div className="tourtois-settings-content">
                <AvatarSettings save={ports.avatar.save} />
              </div>
            ) : null}
            {connectors && connections !== undefined ? (
              location.target.kind === "list" ? (
                <Connections
                  port={connections}
                  target={location.target}
                  onNavigate={onNavigate}
                />
              ) : connections.hostSections ? (
                <connections.hostSections
                  target={location.target}
                  onNavigate={onNavigate}
                />
              ) : null
            ) : null}
            {location?.category === "selling" && ports.selling !== undefined ? (
              <ports.selling appId={location.appId} onNavigate={onNavigate} />
            ) : null}
            {computersSection && ports.computers !== undefined ? (
              <div className="tourtois-settings-content">
                <ports.computers />
              </div>
            ) : null}
            {keysSection ? (
              <div
                ref={keyContent}
                aria-label={
                  keysTarget === "media" ? "Image setup" : "Keys settings"
                }
                className="tourtois-settings-content tourtois-settings-stack"
              >
                {keysTarget === "all" && keys !== undefined ? (
                  <Keys port={keys} apps={keyableApps} />
                ) : null}
                {ports.imageModels !== undefined ? <ports.imageModels /> : null}
              </div>
            ) : null}
            {location?.category === "vault" && ports.vault !== undefined ? (
              <div className="tourtois-settings-content">
                <Vault port={ports.vault} focus={location.target === "model"} />
              </div>
            ) : null}
            {location?.category === "sites" && ports.sites !== undefined ? (
              <Sites key={ports.sites.scope} port={ports.sites} />
            ) : null}
            {location?.category === "channels" &&
            ports.channels !== undefined ? (
              <ports.channels />
            ) : null}
            {defaults && ports.defaults !== undefined ? (
              <div className="tourtois-settings-content">
                <ports.defaults onAccepted={onAccepted} />
              </div>
            ) : null}
            {appSection && appKey === null ? (
              <section
                className="tourtois-settings-content"
                aria-label="Choose an App"
              >
                <SectionHeading className="tourtois-settings-app-heading">
                  App permissions
                </SectionHeading>
                <DataList density="compact" aria-label="Apps to review">
                  {apps.map((app) => (
                    <DataRow
                      key={addressKey(app.address)}
                      className="h-8 min-h-0 p-0"
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="tourtois-settings-app-button h-full min-h-0 w-full justify-start gap-2"
                        onClick={() => {
                          onNavigate({
                            category: "apps",
                            appKey: addressKey(app.address),
                            section: desktopOnly ? "desktop" : "permissions",
                          });
                        }}
                      >
                        <span
                          className="tourtois-settings-app-icon size-4 shrink-0"
                          aria-hidden="true"
                        >
                          <AppIcon roles={app.roles} icon={app.icon} />
                        </span>
                        <span className="truncate">
                          {app.displayName ?? app.appId}
                        </span>
                      </Button>
                    </DataRow>
                  ))}
                </DataList>
                {needsUpdate.length > 0 ? (
                  <>
                    <SettingsSectionHead title="Needs update" />
                    {needsUpdate.some(
                      (app) => app.reinstallCommand !== undefined,
                    ) ? (
                      <p className="tourtois-app-reinstall-help">
                        In your terminal, set OYSTER_URL to this Oyster's
                        address and OYSTER_OWNER_KEY to your owner sign-in key
                        (saved in{" "}
                        <span className="whitespace-nowrap">.oyster-owner</span>{" "}
                        for a try project).
                      </p>
                    ) : null}
                    <DataList
                      density="compact"
                      aria-label="Apps needing update"
                    >
                      {needsUpdate.map((app) => (
                        <AppUpdateNotice
                          key={
                            app.installationId ?? app.appId ?? app.displayName
                          }
                          app={app}
                        />
                      ))}
                    </DataList>
                  </>
                ) : null}
                {appCount === 0 ? (
                  <EmptyState
                    variant="quiet"
                    headingLevel={3}
                    title={
                      desktopOnly
                        ? "No Apps installed yet"
                        : "No Apps in this Team yet"
                    }
                    description="Apps you install appear here."
                  />
                ) : null}
              </section>
            ) : null}
            {appsLoaded ? (
              <section
                className="tourtois-settings-content"
                aria-label="App settings"
                hidden={!appSection || appKey === null}
              >
                <Tabs
                  className="flex min-h-0 flex-1 flex-col"
                  value={
                    advanced ? "advanced" : desktop ? "desktop" : "permissions"
                  }
                  onValueChange={(section) => {
                    if (
                      section === "permissions" ||
                      section === "desktop" ||
                      section === "advanced"
                    )
                      onNavigate({ category: "apps", appKey, section });
                  }}
                >
                  <div className="tourtois-settings-app-header">
                    <SectionHeading className="tourtois-settings-app-heading">
                      {selected ? (
                        <AppIcon roles={selected.roles} icon={selected.icon} />
                      ) : null}
                      {selected
                        ? (selected.displayName ?? selected.appId)
                        : "Apps"}
                    </SectionHeading>
                    <TabsList
                      variant="segmented"
                      className="tourtois-settings-tabs-end w-auto"
                      hidden={
                        !selected || (desktopOnly && AppAdvanced === undefined)
                      }
                      aria-label="App settings sections"
                    >
                      {!desktopOnly ? (
                        <TabsTrigger value="permissions">
                          Permissions
                        </TabsTrigger>
                      ) : null}
                      <TabsTrigger value="desktop">Desktop</TabsTrigger>
                      {AppAdvanced !== undefined ? (
                        <TabsTrigger value="advanced">Advanced</TabsTrigger>
                      ) : null}
                    </TabsList>
                  </div>
                  <div className="tourtois-settings-app-content">
                    {!selected ? (
                      <p>
                        Choose an app to manage its permissions and advanced
                        settings.
                      </p>
                    ) : null}
                    {/* Host editors retain their drafts across tab changes. */}
                    {AppPermissions !== undefined ? (
                      <TabsContent
                        value="permissions"
                        forceMount
                        className="flex min-h-0 flex-1 flex-col"
                      >
                        <div
                          className="tourtois-settings-permissions"
                          hidden={!selected}
                        >
                          <AppPermissions
                            selectedKey={appKey}
                            onAccepted={onAccepted}
                          />
                        </div>
                      </TabsContent>
                    ) : null}
                    <TabsContent
                      value="desktop"
                      forceMount
                      className="flex min-h-0 flex-1 flex-col"
                    >
                      {selected && desktop && desktopOnly ? (
                        <AppCallPermissions
                          calls={selected.calls}
                          apps={apps}
                        />
                      ) : null}
                      {selected && desktop ? (
                        <AppDesktopSettings
                          key={selected.surfaceId}
                          app={selected}
                          desktop={desktopSettings}
                          consentReadyAt={desktopConsentReadyAt}
                        />
                      ) : null}
                    </TabsContent>
                    {AppAdvanced !== undefined ? (
                      <TabsContent
                        value="advanced"
                        forceMount
                        className="flex min-h-0 flex-1 flex-col"
                      >
                        <AppAdvanced
                          selectedKey={appKey}
                          visible={advanced}
                          onNavigate={onNavigate}
                          onAccepted={onAccepted}
                        />
                      </TabsContent>
                    ) : null}
                  </div>
                </Tabs>
              </section>
            ) : null}
          </div>
        </SettingsLeaveContext.Provider>
        {leaveError ? (
          <div className="tourtois-settings-discard" role="alert">
            {leaveError}
          </div>
        ) : null}
        {discard ? (
          <div className="tourtois-settings-discard" role="alert">
            <p>Discard unsaved changes?</p>
            <div className="tourtois-settings-actions">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDiscard(false);
                }}
              >
                Keep editing
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (!canClose()) return;
                  setDiscard(false);
                  onNavigate(discardDestination.current);
                }}
              >
                Discard changes
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const observerHost: Partial<Pick<typeof globalThis, "ResizeObserver">> =
  globalThis;
