import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import {
  SettingsGroup,
  SettingsLinkRow,
  SettingsPageHead,
  SettingsRow,
} from "./settings-item.js";
import { isOwnerApprovedCapability } from "@fungi.computer/puffball/app";
import { toast } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { AppCallPermissions } from "./AppCallPermissions.js";
import {
  AppDesktopSettings,
  type AppDesktopSettingsApp,
} from "./AppDesktopSettings.js";
import {
  addressKey,
  type AppDirectoryEntry,
  type AppPermissionFacts,
} from "@fungi.computer/nacre/app-directory";
import type { WorkbenchDesktopSettings } from "@fungi.computer/nacre/workbench";
import {
  forwardRef,
  Fragment,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Connections } from "./Connections.js";
import { Keys, type KeyAppOption } from "./Keys.js";
import { AppIcon, DeclaredAppIcon } from "./app-icon.js";
import {
  SettingsNavigation,
  SettingsSectionPicker,
} from "./SettingsNavigation.js";
import { Search } from "lucide-react";
import { Input } from "@fungi.computer/caps/components/input";
import { Status } from "@fungi.computer/caps/components/status";
import { type SettingsSectionPorts } from "./settings-sections.js";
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
        "The browser blocked copying. Select the command and copy it by hand.",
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
          className="tourtois-skipped-app-marker tourtois-settings-row-icon"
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

/** One App as Settings lists it: its identity, its widgets and its access. */
export type SettingsWindowApp = AppDesktopSettingsApp &
  Pick<
    AppDirectoryEntry,
    | "address"
    | "installationId"
    | "appId"
    | "displayName"
    | "icon"
    | "calls"
    | "releaseId"
  > &
  Readonly<{
    roles: readonly string[];
    permission?: AppPermissionFacts | null | undefined;
  }>;

const appName = (app: SettingsWindowApp) => app.displayName ?? app.appId;

/** A person has something to decide: more access, or a newer version. */
const needsReview = (app: SettingsWindowApp) =>
  app.permission?.update?.state === "waiting" ||
  app.permission?.availableUpdate !== undefined;

function accessSummary(app: SettingsWindowApp): string | null {
  const authority = app.permission?.authority;
  if (authority === undefined) return null;
  const grants = authority?.approvedGrants ?? [];
  if (grants.some((grant) => isOwnerApprovedCapability(grant.capability)))
    return "Full access";
  return grants.length === 0
    ? "Nothing allowed"
    : `${String(grants.length)} allowed`;
}

/** The installed Apps, as the App permissions page and an App's index. */
function AppIndex({
  apps,
  label,
  current,
  compact = false,
  onChoose,
}: {
  apps: readonly SettingsWindowApp[];
  label: string;
  current: string | null;
  /** Beside one App's page: names only. */
  compact?: boolean;
  onChoose: (appKey: string) => void;
}) {
  return (
    <DataList density="compact" aria-label={label}>
      {apps.map((app) => {
        const key = addressKey(app.address);
        const summary = accessSummary(app);
        return (
          <SettingsLinkRow
            key={key}
            icon={<AppIcon roles={app.roles} icon={app.icon} />}
            title={appName(app)}
            label={appName(app)}
            current={key === current}
            summary={
              compact ? undefined : needsReview(app) ? (
                <Status size="compact" tone="warning" label="Review" />
              ) : app.availability === "unavailable" ? (
                <Status size="compact" label="Unavailable" />
              ) : summary === null ? undefined : (
                <small>{summary}</small>
              )
            }
            onSelect={() => {
              onChoose(key);
            }}
          />
        );
      })}
    </DataList>
  );
}

/** Every installed App, what it may do, and the ones that cannot open. */
function AppList({
  apps,
  needsUpdate,
  appCount,
  reviews,
  personal,
  removed,
  forking,
  waiting,
  onChoose,
}: {
  apps: readonly SettingsWindowApp[];
  needsUpdate: readonly RejectedApp[];
  appCount: number | null;
  reviews: number;
  /** No permission editor here: the page sets up desktop widgets only. */
  personal: boolean;
  /** The Apps that were removed. */
  removed: ReactNode;
  /** Choosing an App to copy: the list and nothing else. */
  forking: boolean;
  /** Says why there is no list yet, while the host has not named the Apps. */
  waiting?: ReactNode;
  onChoose: (appKey: string) => void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  // Its role finds an App too, whatever its name is.
  const found = apps.filter((app) =>
    [appName(app), ...app.roles].some((name) =>
      name.toLowerCase().includes(wanted),
    ),
  );
  return (
    <section className="tourtois-settings-content" aria-label="Choose an App">
      <SettingsPageHead
        title={forking ? "Choose an App to copy" : "App permissions"}
        action={
          forking || appCount === null || appCount === 0 ? undefined : (
            <Status
              size="compact"
              tone={reviews === 0 ? "success" : "warning"}
              label={
                reviews === 0
                  ? "All current"
                  : `${String(reviews)} ${reviews === 1 ? "update" : "updates"} to review`
              }
            />
          )
        }
        intro={
          forking
            ? undefined
            : personal
              ? "See what each App can do and add its widgets to your desktop."
              : "See what each App can do. Review new access before an update runs."
        }
      />
      {apps.length > 0 ? (
        <>
          <div className="tourtois-settings-search">
            <Search size={14} aria-hidden="true" />
            <Input
              type="search"
              aria-label="Find an App"
              placeholder="Find an App"
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
              }}
            />
            <small>
              {found.length} {found.length === 1 ? "App" : "Apps"}
            </small>
          </div>
          {found.length > 0 ? (
            <div className="tourtois-settings-group">
              <AppIndex
                apps={found}
                label="Apps to review"
                current={null}
                onChoose={onChoose}
              />
            </div>
          ) : (
            <p role="status" className="tourtois-settings-empty">
              No App matches “{search.trim()}”.
            </p>
          )}
        </>
      ) : null}
      {waiting}
      {forking && !waiting && appCount !== null && apps.length === 0 ? (
        <p role="status" className="tourtois-settings-empty">
          No App here can be copied.
        </p>
      ) : null}
      {!forking && needsUpdate.length > 0 ? (
        <SettingsGroup
          title="Needs update"
          note={
            needsUpdate.some((app) => app.reinstallCommand !== undefined) ? (
              <>
                In your terminal, set OYSTER_URL to this Oyster's address and
                OYSTER_OWNER_KEY to your owner sign-in key (saved in{" "}
                <span className="whitespace-nowrap">.oyster-owner</span> for a
                try project).
              </>
            ) : undefined
          }
        >
          <DataList density="compact" aria-label="Apps needing update">
            {needsUpdate.map((app) => (
              <AppUpdateNotice
                key={app.installationId ?? app.appId ?? app.displayName}
                app={app}
              />
            ))}
          </DataList>
        </SettingsGroup>
      ) : null}
      {forking ? null : removed}
      {!forking && appCount === 0 ? (
        <EmptyState
          variant="quiet"
          headingLevel={3}
          title={
            personal ? "No Apps installed yet" : "No Apps in this Team yet"
          }
          description="Apps you install appear here."
        />
      ) : null}
    </section>
  );
}

/** Which App this is and which version runs. */
function AppFacts({ app }: { app: SettingsWindowApp }) {
  const approval = app.permission?.authority?.approval;
  return (
    <SettingsGroup title="App details">
      <DataList density="compact" aria-label="App details">
        <SettingsRow title="App" end={<code>{app.appId}</code>} />
        <SettingsRow
          title="Current version"
          end={
            app.releaseId === null ? (
              "None recorded"
            ) : (
              <code title={app.releaseId}>{app.releaseId}</code>
            )
          }
        />
        {approval ? (
          <SettingsRow
            title="Access last approved"
            end={new Date(approval.at).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          />
        ) : null}
      </DataList>
    </SettingsGroup>
  );
}

/** What the frame around the pages shows of the page that is open. */
export type SettingsHeader = Readonly<{
  /** The App whose settings are open. */
  title: string | undefined;
  /** Names the way back from a page inside a page. */
  back: string | undefined;
}>;

export type SettingsPagesHandle = Readonly<{
  /** Close unless a person still has to decide about unsaved changes. */
  requestClose: (mode?: "automatic") => boolean;
  /** Go back one page; `true` when there was one. */
  goBack: () => boolean;
}>;

export type SettingsPagesProps = Readonly<{
  location: SettingsLocation;
  /** The offered sections, already limited to those the host implements. */
  sections: readonly SettingsLocation["category"][];
  /** Null closes Settings. */
  onNavigate: (location: SettingsLocation | null) => void;
  apps: readonly SettingsWindowApp[];
  /** Rejected identities have no permissions editor or launch authority. */
  needsUpdate?: WorkbenchDirectory["needsUpdate"];
  /** The directory's App count once read; null is not zero. */
  appCount: number | null;
  /** The Apps a fork can be made of; absent until the host has said. */
  forkableAppIds?: readonly string[] | undefined;
  /** Shown to someone choosing an App to fork until the host has said. */
  forkableState?: ReactNode;
  onAccepted: () => Promise<void>;
  desktopSettings: WorkbenchDesktopSettings;
  desktopConsentReadyAt: number;
  onHeader: (header: SettingsHeader) => void;
  /** The sections this host implements. */
  ports: SettingsSectionPorts;
}>;

/**
 * Every Settings page with its sidebar, and no frame of its own. The host
 * supplies each page and performs every change with the signed-in person's own
 * authority; the frame around it shows the title, Back and close.
 */
export const SettingsPages = forwardRef<
  SettingsPagesHandle,
  SettingsPagesProps
>(function SettingsPages(
  {
    location,
    sections,
    onNavigate,
    apps,
    needsUpdate = [],
    appCount,
    forkableAppIds,
    forkableState,
    onAccepted,
    desktopSettings,
    desktopConsentReadyAt,
    onHeader,
    ports,
  },
  ref,
) {
  const {
    connections,
    keys,
    appPermissions: AppPermissions,
    appAdvanced: AppAdvanced,
    removedApps: RemovedApps,
  } = ports;
  const avatar = location.category === "avatar";
  const connectors = location.category === "connectors";
  const computersSection = location.category === "computers";
  const keysSection = location.category === "keys";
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
  const defaults = location.category === "defaults";
  const appSection = location.category === "apps";
  // Load App editors only after an App is chosen, then retain their drafts
  // while moving between pages in this window.
  const [appsLoaded, setAppsLoaded] = useState(false);
  if (appSection && location.appKey !== null && !appsLoaded)
    setAppsLoaded(true);
  const appLocation = location.category === "apps" ? location : null;
  const appKey = appLocation?.appKey ?? null;
  // A host without a Permissions or Advanced port never renders that tab.
  // Route requests for those sections (the window chrome's shield and gear)
  // land here too, so fold them into Desktop instead of a blank content area.
  const desktopOnly = AppPermissions === undefined;
  const forking = appLocation?.section === "fork";
  const advanced =
    AppAdvanced !== undefined &&
    (appLocation?.section === "advanced" || forking);
  // Choosing an App to fork lists none until the host has said which.
  const listed = forking
    ? apps.filter((app) => forkableAppIds?.includes(app.appId) === true)
    : apps;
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
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...guards.current].some((read) => read() !== "clean"))
        event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);
  /** `false` while a person still has to decide about unsaved changes. */
  const requestNavigation = (next: SettingsLocation | null) => {
    if (!canClose()) return false;
    if ([...guards.current].some((read) => read() === "dirty")) {
      discardDestination.current = next;
      setDiscard(true);
      return false;
    }
    onNavigate(next);
    return true;
  };
  const identity = ports.identity;
  const reviews = apps.filter(needsReview).length + needsUpdate.length;
  /** Pages keep their drafts; only leaving a listing form asks first. */
  const visit = (next: SettingsLocation) => {
    if (location.category === "selling" && location.appId !== null)
      requestNavigation(next);
    else onNavigate(next);
  };
  const chooseApp = (key: string) => {
    onNavigate({
      category: "apps",
      appKey: key,
      section: forking ? "fork" : desktopOnly ? "desktop" : "permissions",
    });
  };
  let back: Readonly<{ label: string; go: () => void }> | undefined;
  if (selected !== undefined && appLocation !== null)
    back = {
      label: "Back to Apps",
      go: () => {
        onNavigate({
          category: "apps",
          appKey: null,
          section: forking ? "fork" : "permissions",
        });
      },
    };
  else if (
    location.category === "connectors" &&
    location.target.kind !== "list"
  )
    back = {
      label: "Back to Connections",
      go: () => {
        onNavigate({ category: "connectors", target: { kind: "list" } });
      },
    };
  else if (location.category === "selling" && location.appId !== null)
    back = {
      label: "Back to Selling",
      go: () => {
        requestNavigation({ category: "selling", appId: null });
      },
    };
  const title =
    selected !== undefined && appLocation !== null
      ? appName(selected)
      : undefined;
  const backLabel = back?.label;
  useEffect(() => {
    onHeader({ title, back: backLabel });
  }, [onHeader, title, backLabel]);
  useImperativeHandle(ref, () => ({
    requestClose: (mode) =>
      mode === "automatic"
        ? [...guards.current].every((read) => read() === "clean")
        : requestNavigation(null),
    goBack: () => {
      back?.go();
      return back !== undefined;
    },
  }));
  return (
    <div className="tourtois-settings-window">
      <SettingsSectionPicker
        sections={sections}
        location={location}
        onNavigate={visit}
      />
      <SettingsLeaveContext.Provider value={register}>
        <div tabIndex={-1} className="tourtois-settings-layout">
          <SettingsNavigation
            sections={sections}
            location={location}
            identity={identity}
            reviews={reviews}
            onNavigate={visit}
          />
          {avatar && ports.avatar !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.avatar />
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
          {location.category === "selling" && ports.selling !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.selling appId={location.appId} onNavigate={onNavigate} />
            </div>
          ) : null}
          {computersSection && ports.computers !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.computers />
            </div>
          ) : null}
          {keysSection ? (
            <div
              aria-label="Keys settings"
              className="tourtois-settings-content tourtois-settings-stack"
            >
              {keys !== undefined ? (
                <Keys port={keys} apps={keyableApps} />
              ) : null}
              {ports.keysPage !== undefined ? <ports.keysPage /> : null}
            </div>
          ) : null}
          {location.category === "vault" && ports.vault !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.vault target={location.target} />
            </div>
          ) : null}
          {location.category === "sites" && ports.sites !== undefined ? (
            <ports.sites
              onNavigate={ports.billing === undefined ? undefined : onNavigate}
            />
          ) : null}
          {location.category === "channels" && ports.channels !== undefined ? (
            <ports.channels discordResult={location.discordResult} />
          ) : null}
          {defaults && ports.defaults !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.defaults onAccepted={onAccepted} onNavigate={onNavigate} />
            </div>
          ) : null}
          {location.category === "team" && ports.team !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.team />
            </div>
          ) : null}
          {location.category === "billing" && ports.billing !== undefined ? (
            <div className="tourtois-settings-content">
              <ports.billing returned={location.checkout ?? null} />
            </div>
          ) : null}
          {appSection && appKey === null ? (
            <AppList
              forking={forking}
              waiting={
                forking && forkableAppIds === undefined ? forkableState : null
              }
              apps={listed}
              needsUpdate={needsUpdate}
              appCount={appCount}
              reviews={reviews}
              personal={desktopOnly}
              removed={
                RemovedApps === undefined ? null : (
                  <RemovedApps onAccepted={onAccepted} />
                )
              }
              onChoose={chooseApp}
            />
          ) : null}
          {appsLoaded ? (
            <section
              className="tourtois-settings-content tourtois-settings-app"
              aria-label="App settings"
              hidden={!appSection || appKey === null}
            >
              <aside className="tourtois-settings-app-index">
                <SettingsGroup title="Apps" label="Other Apps">
                  <AppIndex
                    compact
                    apps={listed}
                    label="Installed Apps"
                    current={appKey}
                    onChoose={chooseApp}
                  />
                </SettingsGroup>
              </aside>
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
                <SettingsPageHead
                  title={selected ? appName(selected) : "Apps"}
                  icon={
                    selected ? (
                      <AppIcon roles={selected.roles} icon={selected.icon} />
                    ) : undefined
                  }
                  action={
                    selected ? (
                      <>
                        {!advanced &&
                        AppAdvanced !== undefined &&
                        forkableAppIds?.includes(selected.appId) === true ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => {
                              onNavigate({
                                category: "apps",
                                appKey,
                                section: "advanced",
                              });
                            }}
                          >
                            Make my own copy…
                          </Button>
                        ) : null}
                        <Status
                          size="compact"
                          tone={
                            selected.availability === "available"
                              ? "success"
                              : "neutral"
                          }
                          label={
                            selected.availability === "available"
                              ? "Ready"
                              : "Unavailable"
                          }
                        />
                      </>
                    ) : undefined
                  }
                />
                <TabsList
                  variant="segmented"
                  className="tourtois-settings-app-tabs"
                  hidden={
                    !selected || (desktopOnly && AppAdvanced === undefined)
                  }
                  aria-label="App settings sections"
                >
                  {!desktopOnly ? (
                    <TabsTrigger value="permissions">Permissions</TabsTrigger>
                  ) : null}
                  <TabsTrigger value="desktop">Desktop</TabsTrigger>
                  {AppAdvanced !== undefined ? (
                    <TabsTrigger value="advanced">Advanced</TabsTrigger>
                  ) : null}
                </TabsList>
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
                        {selected ? <AppFacts app={selected} /> : null}
                      </div>
                    </TabsContent>
                  ) : null}
                  <TabsContent
                    value="desktop"
                    forceMount
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    {selected && desktop && desktopOnly ? (
                      <AppCallPermissions calls={selected.calls} apps={apps} />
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
                        toFork={forking}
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
    </div>
  );
});
