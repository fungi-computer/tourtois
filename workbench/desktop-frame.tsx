import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { DropdownMenuItem } from "@fungi.computer/caps/components/dropdown-menu";
import { toast } from "@fungi.computer/caps/components/toaster";
import { TeamTourtois, type TeamTourtoisProps } from "../src/TeamDesktop.js";
import { tourtoisLaunchers } from "../src/desktop/own-launchers.js";
import { AppSurfaceHostProvider } from "../src/app-surface.js";
import {
  createPlatformControls,
  PlatformControlsView,
} from "../src/platform-controls.js";
import { createDesktopFixture } from "./fixtures.js";
import {
  workbenchAgents,
  workbenchComputers,
  workbenchDirectory,
  workbenchWork,
} from "./host-ports.js";
import "./workbench.css";

export function Desktop({
  fixture,
  computersReader = workbenchComputers,
  setup,
  demo = false,
  noticeProof = false,
  versionProof = false,
  openingProof = false,
  clean = false,
  settingsApp = false,
  teamName = "Local workbench",
}: {
  fixture: ReturnType<typeof createDesktopFixture>;
  computersReader?: TeamTourtoisProps["computersReader"];
  /** The Team's setup status; a first launch opens Grove while it is pending. */
  setup?: WorkbenchSetupPort;
  demo?: boolean;
  noticeProof?: boolean;
  versionProof?: boolean;
  openingProof?: boolean;
  /** Hide the study's home tiles so only the open windows show. */
  clean?: boolean;
  /** Settings are an installed App, as on the Hub. */
  settingsApp?: boolean;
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
  const [controls] = useState(() =>
    createPlatformControls(
      settingsApp
        ? {
            settingsApp: {
              unavailable: (location, cause) => {
                console.error("Settings did not open", location, cause);
              },
            },
          }
        : undefined,
    ),
  );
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
            agentsReader={workbenchAgents}
            workWatch={workbenchWork}
            directoryReader={workbenchDirectory}
            computersReader={computersReader}
            desktopStorage={fixture.storage}
            desktopMethods={fixture.methods}
            gills={fixture.gills}
            {...(settingsApp && { settingsLaunchers: tourtoisLaunchers })}
            children={
              <PlatformControlsView
                teamId="workbench"
                controls={controls}
                data={{ directory: workbenchDirectory }}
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
