import type { WorkWatch } from "./use-quick-chat.js";
import type { DesktopMethods } from "./desktop-api.js";
import { tourtoisQueryKeys } from "./queries.js";
import { TourtoisLayers } from "./layers.js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MaosaicoRoot } from "@fungi.computer/maosaico";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ComputerOption, ComputersUnread } from "./app-launch.js";
import { AppWorkbench } from "./AppWorkbench.js";
import { tileGap } from "./tile-gap.js";
import type { SettingsLocation } from "./settings-routes.js";
import type { ReactNode } from "react";
import type { AppBarItem } from "@fungi.computer/caps/blocks/app-bar";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import type { PlatformControls } from "./platform-controls.js";
import type { TeamAgentFace } from "./top-bar-agent.js";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { DesktopGillTransport } from "./desktop/row-gill.js";
import type { AppOpenInput } from "@fungi.computer/agar/apps";
import { answerWithin } from "@fungi.computer/cairn/deadline";
import { failureNotice } from "@fungi.computer/agar/notices";
import { clearDesktopNotice, reportDesktopNotice } from "./desktop-notices.js";

export type TeamTourtoisProps = Readonly<{
  teamId: string;
  /** Local host views share the shell layers without giving the dashboard their authority. */
  children?: ReactNode;
  teamName?: string;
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
  /** Read the Team's Computers through the host's `computers()` port. */
  computersReader: (signal: AbortSignal) => Promise<readonly ComputerOption[]>;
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

/** Why the Team's Computers are not known, if they are not. */
function computersUnread(
  loading: boolean,
  failed: boolean,
): ComputersUnread | undefined {
  if (failed) return "failed";
  return loading ? "loading" : undefined;
}

function useWorkbenchBounds() {
  const ref = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ height: 0, width: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The first desktop frame must already choose the correct breakpoint.
    // Waiting for ResizeObserver paints a phone layout on a wide desktop.
    setBounds({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(([entry]) => {
      setBounds({
        height: Math.max(0, entry?.contentRect.height ?? 0),
        width: Math.max(0, entry?.contentRect.width ?? 0),
      });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { bounds, ref };
}

export function TeamTourtois({
  children,
  teamId,
  teamName,
  extraLaunchers,
  settingsLaunchers,
  settingsSections,
  systemMenuItems,
  computersReader,
  directoryReader,
  agentsReader,
  workWatch,
  takeAppOpenRequest,
  platform,
  desktopStorage,
  desktopMethods,
  gills,
}: TeamTourtoisProps) {
  const { bounds, ref: paneLayerRef } = useWorkbenchBounds();
  const phone = bounds.width <= 540;
  const [tiled, setTiled] = useState(true);
  const queryClient = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      void queryClient.invalidateQueries({
        queryKey: tourtoisQueryKeys.workbenchComputers(teamId),
      });
    };
    const stopSettings = platform.subscribeChanges(refresh);
    // The host already watches first-Home provisioning for setup. Share its
    // notification instead of adding another polling clock to the desktop.
    const stopSetup = platform.setup?.subscribe(refresh);
    return () => {
      stopSettings();
      stopSetup?.();
    };
  }, [platform, queryClient, teamId]);
  const { data, isError, isLoading, error, refetch } = useQuery({
    queryKey: tourtoisQueryKeys.workbenchComputers(teamId),
    queryFn: ({ signal }) =>
      answerWithin(
        { service: "The Computer list", ms: 20_000, signal },
        computersReader,
      ),
    retry: false,
  });
  useEffect(() => {
    const key = "computer-inventory";
    if (isError)
      reportDesktopNotice(
        failureNotice("Your Computers could not be loaded", error, {
          key,
          actions: [{ id: "retry", label: "Retry" }],
        }),
        () => {
          void refetch();
        },
      );
    else clearDesktopNotice(key);
    return () => {
      clearDesktopNotice(key);
    };
  }, [isError, error, refetch]);
  return (
    <main className="tourtois-shell" data-tourtois-shell>
      <TourtoisLayers>
        <div className="tourtois-workbench">
          <MaosaicoRoot
            bounds={bounds}
            containerRef={paneLayerRef}
            tiling={
              tiled || phone
                ? {
                    mainSize: Math.max(0, Math.min(640, bounds.width)),
                    gap: tileGap,
                  }
                : undefined
            }
          >
            <AppWorkbench
              paneLayerRef={paneLayerRef}
              phone={phone}
              teamId={teamId}
              teamName={teamName ?? teamId}
              initialComputerId={data?.[0]?.computerId ?? null}
              computers={data ?? []}
              computersUnavailable={isLoading || isError}
              computersUnread={computersUnread(isLoading, isError)}
              onLayoutChange={phone ? undefined : setTiled}
              platform={platform}
              desktopStorage={desktopStorage}
              desktopMethods={desktopMethods}
              gills={gills}
              {...(extraLaunchers ? { extraLaunchers } : {})}
              {...(settingsLaunchers ? { settingsLaunchers } : {})}
              settingsSections={settingsSections}
              {...(systemMenuItems ? { systemMenuItems } : {})}
              directoryReader={directoryReader}
              agentsReader={agentsReader}
              {...(workWatch ? { workWatch } : {})}
              {...(takeAppOpenRequest ? { takeAppOpenRequest } : {})}
            />
          </MaosaicoRoot>
        </div>
        {children}
      </TourtoisLayers>
    </main>
  );
}
