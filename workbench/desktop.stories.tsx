import { msw } from "@ladle/react";
import { memberStorageFixture } from "../test/window-session-storage.fixture.js";
import type { AppSetup } from "@fungi.computer/agar";
import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
import type { Story, StoryDefault } from "@ladle/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DropdownMenuItem } from "@fungi.computer/caps/components/dropdown-menu";
import { toast } from "@fungi.computer/caps/components/toaster";
import { TeamTourtois } from "../src/TeamDesktop.js";
import {
  clearDesktopNotice,
  reportDesktopNotice,
  showAppToast,
} from "../src/desktop-notices.js";
import { AppSurfaceHostProvider } from "../src/app-surface.js";
import {
  createPlatformControls,
  PlatformControlsView,
} from "../src/platform-controls.js";
import {
  createDesktopFixture,
  createInkcapComputerChoiceFixture,
} from "./fixtures.js";
import { MaosaicoRoot } from "@fungi.computer/maosaico";
import { AppPane } from "../src/AppPane.js";
import { TourtoisLayers } from "../src/layers.js";
import {
  SurfaceGill as SurfaceGillTile,
  type SurfaceMount,
} from "../src/desktop/surface-gill.js";
import { useAppWindowManager } from "../src/useAppWindowManager.js";
import { attachWindowComputer } from "../src/app-launch.js";
import {
  workbenchComputers,
  workbenchDirectory,
  workbenchPorts,
} from "./host-ports.js";
import "./workbench.css";

export default { title: "Desktop" } satisfies StoryDefault;

function Desktop({
  fixture,
  setup,
  demo = false,
  noticeProof = false,
  versionProof = false,
  openingProof = false,
  clean = false,
  teamName = "Local workbench",
}: {
  fixture: ReturnType<typeof createDesktopFixture>;
  /** The Team's setup status; a first launch opens Grove while it is pending. */
  setup?: WorkbenchSetupPort;
  demo?: boolean;
  noticeProof?: boolean;
  versionProof?: boolean;
  openingProof?: boolean;
  /** Hide the study's home tiles so only the open windows show. */
  clean?: boolean;
  /** The Team name the top bar shows, as a signed-in member sees it. */
  teamName?: string;
}) {
  const [client] = useState(() => {
    fixture.reset();
    return new QueryClient({
      defaultOptions: {
        queries: { retry: false, refetchOnWindowFocus: false },
      },
    });
  });
  const [host] = useState(fixture.host);
  const [destination, setDestination] = useState<string | null>(null);
  // The workbench stands in for Hub: it renders the platform controls on its
  // own (mocked) origin beside the desktop, as Hub does for the dashboard.
  const [controls] = useState(createPlatformControls);
  const platform = useMemo(() => ({ ...controls, setup }), [controls, setup]);
  return (
    <div className="tourtois-study" data-clean={clean ? "" : undefined}>
      {clean ? (
        <style>
          {".tourtois-study[data-clean] .tourtois-desktop-tile { visibility: hidden; } " +
            // The layout's own 8px tile gutter, below the windows.
            ".tourtois-study[data-clean] { box-sizing: border-box; padding-bottom: 8px; }"}
        </style>
      ) : null}
      <QueryClientProvider client={client}>
        <AppSurfaceHostProvider value={host}>
          <TeamTourtois
            teamId="workbench"
            teamName={teamName}
            platform={platform}
            directoryReader={workbenchDirectory}
            computersReader={workbenchComputers}
            desktopStorage={fixture.storage}
            desktopMethods={fixture.methods}
            gills={fixture.gills}
            children={
              <PlatformControlsView
                teamId="workbench"
                controls={controls}
                data={{ directory: workbenchDirectory, ...workbenchPorts }}
              />
            }
            systemMenuItems={
              openingProof ? (
                <DropdownMenuItem
                  onSelect={() => {
                    fixture.activateNewVersion("prints");
                  }}
                >
                  Promote Prints quietly
                </DropdownMenuItem>
              ) : versionProof ? (
                <DropdownMenuItem
                  onSelect={() => {
                    fixture.activateNewVersion();
                    controls.changed();
                  }}
                >
                  Activate new version
                </DropdownMenuItem>
              ) : noticeProof ? (
                <DropdownMenuItem
                  onSelect={() => {
                    toast("App selection changed. Your window stays open.", {
                      toasterId: "workbench-notices",
                      duration: Infinity,
                    });
                  }}
                >
                  Show layer notice
                </DropdownMenuItem>
              ) : demo ? (
                <>
                  <DropdownMenuItem
                    onSelect={() => {
                      setDestination("/teams");
                    }}
                  >
                    Switch Team…
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setDestination("/teams/workbench/members");
                    }}
                  >
                    Members
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setDestination("/account");
                    }}
                  >
                    Account…
                  </DropdownMenuItem>
                </>
              ) : undefined
            }
          />
          {destination ? (
            <output data-demo-destination={destination} hidden />
          ) : null}
        </AppSurfaceHostProvider>
      </QueryClientProvider>
    </div>
  );
}

const workspace = createDesktopFixture();
export const Workspace: Story = () => <Desktop fixture={workspace} />;
Workspace.msw = workspace.handlers;

const privateApp = createDesktopFixture("private-app");
export const PrivateApp: Story = () => <Desktop fixture={privateApp} />;
PrivateApp.msw = privateApp.handlers;

// Docs hero shot: Grove opens its own timeline conversation; the desktop
// shows only its windows. Reproduce it in the default Tiled layout: open Grove, then Prints.
const hero = createDesktopFixture("hero");
// Grove's own persisted layout: Agent rail and conversation list collapsed, so
// Grove opens on just the conversation. The prior value returns on unmount.
const groveLayoutKey = "fungi.grove.layout.v1";
function HeroDesktop() {
  useState(() => {
    globalThis.localStorage.setItem(
      groveLayoutKey,
      JSON.stringify({
        agentRailOpen: false,
        listRailOpen: false,
        listWidth: 320,
      }),
    );
  });
  useEffect(
    () => () => {
      globalThis.localStorage.removeItem(groveLayoutKey);
    },
    [],
  );
  return <Desktop fixture={hero} clean teamName="Fernwood Garden Co." />;
}
export const Hero: Story = () => <HeroDesktop />;
Hero.msw = hero.handlers;

// The actual Inkcap and widget producers, with a local host callback transport.
const computerChoice = createDesktopFixture("computer-choice");
export const ComputerChoice: Story = () => <Desktop fixture={computerChoice} />;
ComputerChoice.msw = computerChoice.handlers;

const versionNotice = createDesktopFixture("computer-choice");
export const NewVersion: Story = () => (
  <Desktop fixture={versionNotice} versionProof />
);
NewVersion.msw = versionNotice.handlers;

/** Controlled host state, not the Team desktop's auto-selected default launch. */
export const UnattachedInkcap: Story = () => {
  const [fixture] = useState(createInkcapComputerChoiceFixture);
  const [error, setError] = useState<string | null>(null);
  const manager = useAppWindowManager(fixture.host, "workbench", {
    onNavigation: () =>
      Promise.reject(new Error("No navigation in this proof")),
    onAppOpen: () => Promise.reject(new Error("No App opening in this proof")),
    onComputerCreated: () => Promise.resolve(),
    onAppRole: () => Promise.resolve(null),
    onSelectionChanged: () => Promise.resolve(false),
    // This proof has one window, which is always the raised one.
    onAppFocus: () => undefined,
  });
  const snapshot = useSyncExternalStore(manager.subscribe, manager.read);
  const [bounds, setBounds] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const phoneLayout = bounds.width <= 540;
  useEffect(() => {
    const resized = () => {
      setBounds({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("resize", resized);
    };
  }, []);
  useEffect(() => {
    void manager.open(fixture.launch).catch((cause: unknown) => {
      setError(String(cause));
    });
  }, [manager, fixture]);
  return (
    <div className="tourtois-study">
      <main className="tourtois-shell">
        <TourtoisLayers>
          <div className="tourtois-workbench">
            <MaosaicoRoot
              bounds={bounds}
              tiling={
                phoneLayout ? { mainSize: bounds.width, gap: 8 } : undefined
              }
            >
              {error ? <p role="alert">{error}</p> : null}
              {snapshot.windows.map((projection, index) => (
                <AppPane
                  phoneLayout={phoneLayout}
                  key={projection.windowId}
                  projection={projection}
                  icon={fixture.icon}
                  manager={manager}
                  index={index}
                  floats={false}
                  onFloats={() => undefined}
                  onError={setError}
                  focusWindow={() => undefined}
                  afterHide={() => undefined}
                  onBack={() => undefined}
                  onForward={() => undefined}
                  onChooseComputer={() => undefined}
                  onScreen={() => undefined}
                  onSelectComputer={(windowId, computerId) => {
                    void attachWindowComputer(
                      manager,
                      windowId,
                      computerId,
                    ).catch((cause: unknown) => {
                      setError(String(cause));
                    });
                  }}
                />
              ))}
            </MaosaicoRoot>
          </div>
        </TourtoisLayers>
      </main>
    </div>
  );
};

// Host-offered navigation only. No membership mutation or hosted Team data.
const demoNavigation = createDesktopFixture();
export const DemoNavigation: Story = () => (
  <Desktop fixture={demoNavigation} demo />
);
DemoNavigation.msw = demoNavigation.handlers;

const empty = createDesktopFixture("empty");
export const NoApps: Story = () => <Desktop fixture={empty} />;
NoApps.msw = empty.handlers;

const unavailable = createDesktopFixture("unavailable");
export const DirectoryUnavailable: Story = () => (
  <Desktop fixture={unavailable} />
);
DirectoryUnavailable.msw = unavailable.handlers;

const slow = createDesktopFixture("slow");
export const Loading: Story = () => <Desktop fixture={slow} />;
Loading.msw = slow.handlers;

const slowLayout = createDesktopFixture("slow-layout");
/** The owner layout read is slow: skeleton tiles stand where the desktop lands. */
export const SlowDesktopRead: Story = () => <Desktop fixture={slowLayout} />;
SlowDesktopRead.msw = slowLayout.handlers;

const refreshFails = createDesktopFixture("desktop-refresh-fails");
/** A desktop whose background refresh a proof can fail, and that raises notices on cue. */
export const NoticesBell: Story = () => {
  useEffect(() => {
    Reflect.set(globalThis, "tourtoisNotices", {
      reportDesktopNotice,
      showAppToast,
      clearDesktopNotice,
    });
  }, []);
  return <Desktop fixture={refreshFails} />;
};
NoticesBell.msw = refreshFails.handlers;

const unreadable = createDesktopFixture("desktop-unreadable");
export const DesktopUnreadable: Story = () => <Desktop fixture={unreadable} />;
DesktopUnreadable.msw = unreadable.handlers;

const broken = createDesktopFixture("mount-error");
export const AppUnavailable: Story = () => <Desktop fixture={broken} />;
AppUnavailable.msw = broken.handlers;

const missingSession = createDesktopFixture("missing-session");
export const MissingSession: Story = () => <Desktop fixture={missingSession} />;
MissingSession.msw = missingSession.handlers;

const fresh = createDesktopFixture("fresh");
export const FreshTeam: Story = () => <Desktop fixture={fresh} />;
FreshTeam.msw = fresh.handlers;

const freshNoModel = createDesktopFixture("fresh-no-model");
/** A new local trial: the real Inbox projection and Grove's missing-model setup. */
export const FirstRunNoModel: Story = () => <Desktop fixture={freshNoModel} />;
FirstRunNoModel.msw = freshNoModel.handlers;

// A new member's first launch: Grove's window opens centred and floating, on
// the setup conversation.
const pendingSetup: WorkbenchSetupPort = {
  read: (): Promise<AppSetup> =>
    Promise.resolve({
      models: "ready",
      media: "unknown",
      git: "unknown",
      terminal: "unknown",
      completion: "pending",
    }),
  subscribe: () => () => undefined,
  open: () => Promise.resolve("unavailable"),
};
const firstLaunch = createDesktopFixture("first-launch");
export const FirstLaunch: Story = () => (
  <Desktop fixture={firstLaunch} setup={pendingSetup} />
);
FirstLaunch.msw = firstLaunch.handlers;

// A hosted (Hub) Team's first launch: every setup fact is unknown and completion
// is `unknown` until the Team's starter Agent is made, moments after the page
// loads, then `pending`. The default desktop (Launcher and Inbox) is already
// there, and no window session was stored.
const hostedSetup: WorkbenchSetupPort = (() => {
  let completion: AppSetup["completion"] = "unknown";
  const listeners = new Set<() => void>();
  let started = false;
  return {
    read: (): Promise<AppSetup> => {
      if (!started) {
        started = true;
        setTimeout(() => {
          completion = "pending";
          for (const listener of listeners) listener();
        }, 1_500);
      }
      return Promise.resolve({
        models: "unknown",
        media: "unknown",
        git: "unknown",
        terminal: "unknown",
        completion,
      });
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: () => Promise.resolve("unavailable"),
  };
})();
const hostedFirstLaunch = createDesktopFixture("first-launch");
export const HostedFirstLaunch: Story = () => (
  <Desktop fixture={hostedFirstLaunch} setup={hostedSetup} />
);
HostedFirstLaunch.msw = hostedFirstLaunch.handlers;

// The same first launch with no model connected: Grove opens no conversation,
// leading to a model key.
const firstLaunchNoModel = createDesktopFixture("first-launch-no-model");
export const FirstLaunchNoModel: Story = () => (
  <Desktop fixture={firstLaunchNoModel} setup={pendingSetup} />
);
FirstLaunchNoModel.msw = firstLaunchNoModel.handlers;

// A desktop after removing every widget: one quiet line, Add widget to return.
const emptyDesktop = createDesktopFixture("empty-desktop");
export const EmptyDashboard: Story = () => <Desktop fixture={emptyDesktop} />;
EmptyDashboard.msw = emptyDesktop.handlers;

const noAgents = createDesktopFixture("no-agents");
export const NoAgentsYet: Story = () => <Desktop fixture={noAgents} />;
NoAgentsYet.msw = noAgents.handlers;

const withGames = createDesktopFixture("games");
export const GamesInstalled: Story = () => <Desktop fixture={withGames} />;
GamesInstalled.msw = withGames.handlers;

// A two-page App reports Back; the focused window's chrome offers it.
const withPages = createDesktopFixture("pages");
export const AppBack: Story = () => <Desktop fixture={withPages} />;
AppBack.msw = withPages.handlers;

// The ordinary desktop fixture exercises all host-owned window controls.
const chrome = createDesktopFixture();
export const TouchChrome: Story = () => <Desktop fixture={chrome} />;
TouchChrome.msw = chrome.handlers;

// A neutral App draws its own surface Gill in a tile through the window mount.
const surfaceGill = createDesktopFixture("surface");
export const SurfaceGill: Story = () => <Desktop fixture={surfaceGill} />;
SurfaceGill.msw = surfaceGill.handlers;

// The same tile when the App's frame cannot start: a styled failure with retry.
const surfaceGillUnavailable = createDesktopFixture("surface-error");
export const SurfaceGillUnavailable: Story = () => (
  <Desktop fixture={surfaceGillUnavailable} />
);
SurfaceGillUnavailable.msw = surfaceGillUnavailable.handlers;

/**
 * A real sandboxed frame with an opaque origin, as an App's frame is: its
 * clicks and keys never reach this page. With `reports`, it also sends the
 * focus report the host forwards to the tile; without, only the browser's own
 * window blur and active element show that it was used.
 */
const mountBoard =
  (reports: boolean): SurfaceMount =>
  (container, _target, _signal, onUse) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-forms");
    frame.dataset.board = "";
    const report = reports
      ? "<script>addEventListener('focusin',()=>parent.postMessage('board-used','*'))</script>"
      : "";
    frame.srcdoc = `<body style='font:14px sans-serif;padding:12px'><b>Seed board</b><p><label>Reply draft <input aria-label='Reply draft'></label></p>${report}`;
    const heard = (event: MessageEvent) => {
      if (event.source === frame.contentWindow && event.data === "board-used")
        onUse();
    };
    window.addEventListener("message", heard);
    container.append(frame);
    return Promise.resolve({
      dispose: () => {
        window.removeEventListener("message", heard);
        frame.remove();
      },
    });
  };

function UpdateBoard({ reports }: { reports: boolean }) {
  const [releaseId, setReleaseId] = useState("rel_board_1");
  const mount = useMemo(() => mountBoard(reports), [reports]);
  return (
    <div style={{ width: 480, height: 360, padding: 16 }}>
      <button
        type="button"
        onClick={() => {
          setReleaseId("rel_board_2");
        }}
      >
        Promote release
      </button>
      <SurfaceGillTile
        title="Board"
        appName="Canvas"
        size="M"
        target={{
          itemId: "item",
          surfaceId: "installation:canvas",
          gillId: "board",
        }}
        releaseId={releaseId}
        editing={false}
        mount={mount}
      />
    </div>
  );
}

/**
 * A widget the person uses inside its real sandboxed frame while a newer
 * release lands: the frame stays as it is and one quiet row offers Update. Here
 * the host learns of the use from the window blur alone.
 */
export const SurfaceGillUpdate: Story = () => <UpdateBoard reports={false} />;

/** The same, where the App also reports its own focus to the host. */
export const SurfaceGillUpdateReported: Story = () => <UpdateBoard reports />;

const needsUpdate = createDesktopFixture("needs-update");
export const AppNeedsUpdate: Story = () => <Desktop fixture={needsUpdate} />;
AppNeedsUpdate.msw = needsUpdate.handlers;

// Real App windows exercise layer order beyond the shell's overlay token ranks.
const layers = createDesktopFixture("layers");
export const LayerStress: Story = () => <Desktop fixture={layers} />;
LayerStress.msw = layers.handlers;

const notices = createDesktopFixture("layer-notices");
/** The ordinary shell status and toast roots above a live local App window. */
export const OverlayNotices: Story = () => (
  <Desktop fixture={notices} noticeProof />
);
OverlayNotices.msw = notices.handlers;

const inboxUnavailable = createDesktopFixture("inbox-error");
export const InboxUnavailable: Story = () => (
  <Desktop fixture={inboxUnavailable} />
);
InboxUnavailable.msw = inboxUnavailable.handlers;

const unpublished = createDesktopFixture("unpublished-app");
export const UnpublishedApp: Story = () => <Desktop fixture={unpublished} />;
UnpublishedApp.msw = unpublished.handlers;

const workflows = createDesktopFixture("trellis");
export const WorkflowsIcon: Story = () => <Desktop fixture={workflows} />;
WorkflowsIcon.msw = workflows.handlers;
const workflowsMissingIcon = createDesktopFixture("workflows-missing-icon");
export const WorkflowsMissingIcon: Story = () => (
  <Desktop fixture={workflowsMissingIcon} />
);
WorkflowsMissingIcon.msw = workflowsMissingIcon.handlers;

const staleOpening = createDesktopFixture("stale-opening");
export const StaleOpening: Story = () => (
  <Desktop fixture={staleOpening} openingProof />
);
StaleOpening.msw = staleOpening.handlers;

// The host's directory exposes metadata for the seven pending defaults; the
// already running desktop lends them no launch or permission authority.
const preparingDefaults = createDesktopFixture("default-apps-preparing");
export const PreparingDefaults: Story = () => (
  <Desktop fixture={preparingDefaults} teamName="New Team" />
);
PreparingDefaults.msw = preparingDefaults.handlers;

// The local two-tab proof supplies one native SQLite member store; opened by
// hand, the story keeps its windows in memory like any other desktop.
function concurrentSessionFixture() {
  const query = new URLSearchParams(window.location.search);
  const origin = query.get("windowStorageOrigin");
  if (origin === null) {
    const fixture = createDesktopFixture("ready");
    return { fixture, handlers: fixture.handlers };
  }
  const address = new URL(origin);
  if (address.protocol !== "http:" || address.hostname !== "127.0.0.1")
    throw new Error("The window-session proof requires a local SQLite Worker");
  const fixture = createDesktopFixture("ready", {
    storage: memberStorageFixture(
      address.origin,
      query.get("windowStorageCase") ?? "concurrent",
    ),
  });
  return {
    fixture,
    handlers: [
      msw.http.all(`${address.origin}/storage/*`, () => msw.passthrough()),
      ...fixture.handlers,
    ],
  };
}
const concurrentSession = concurrentSessionFixture();
export const ConcurrentSession: Story = () => (
  <Desktop fixture={concurrentSession.fixture} clean />
);
ConcurrentSession.msw = concurrentSession.handlers;
