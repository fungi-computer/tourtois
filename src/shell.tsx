import { keepAboveKeyboard } from "./above-keyboard.js";
import { tourtoisQueryKeys } from "./queries.js";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createQueryClient } from "@fungi.computer/agar/query";
import type {
  MountShell,
  ShellMountInput,
} from "@fungi.computer/nacre/shell-module";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "@fungi.computer/caps/components/dropdown-menu";
import type { WorkbenchPlatformDestination } from "@fungi.computer/nacre/workbench";
import { tourtoisLaunchers } from "./desktop/own-launchers.js";
import { Sigil } from "@fungi.computer/sigils";
import {
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { TeamTourtois } from "./TeamDesktop.js";
import { AppSurfaceHostProvider } from "./app-surface.js";
import { accountAvatarQuery, MemberAvatarSource } from "./member-avatar.js";
import { followTeamName } from "./team-name.js";
import { TeamCreditSource } from "./team-credit-meter.js";
import { createTourtoisShell, readWorkbenchComputers } from "./shell-host.js";
import { showShellFailure } from "./app-toast.js";

function CanonicalStatus({ message }: { message: string }): React.JSX.Element {
  return (
    <main className="tourtois-shell tourtois-team-desktop" data-tourtois-shell>
      <p className="tourtois-directory-status" role="status">
        {message}
      </p>
    </main>
  );
}

/** Tourtois's own settings page for the Team's role defaults. */
const settingsLaunchers = tourtoisLaunchers.map((launcher) => ({
  ...launcher,
  icon: <Sigil name="settings" />,
}));

/** Read the host's Team and offered destinations before mounting the desktop. */
function ConnectedTourtois({
  shell,
}: {
  shell: ShellMountInput;
}): React.JSX.Element {
  const directory = useQuery({
    queryKey: tourtoisQueryKeys.workbench(),
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const workbench = createTourtoisShell(shell.workbench);
      const [team, destinations, groups, sections] = await Promise.all([
        workbench.team(),
        workbench.platformDestinations(),
        workbench.platformDestinationGroups(),
        workbench.settingsSections(),
      ]);
      signal.throwIfAborted();
      performance.mark("boot:tourtois-directory");
      return {
        team,
        destinations,
        groups,
        sections,
        workbench,
      };
    },
  });
  const connection = directory.data;
  const client = useQueryClient();
  const workbench = connection?.workbench;
  const platform = workbench?.platform;
  // Avatar edits happen in host-rendered Settings; re-read the saved avatar.
  useEffect(
    () =>
      platform?.subscribeChanges(() => {
        void client.invalidateQueries({ queryKey: accountAvatarQuery });
      }),
    [client, platform],
  );
  useEffect(
    () => (workbench ? followTeamName(client, workbench) : undefined),
    [client, workbench],
  );
  if (directory.isError)
    return <CanonicalStatus message="This Team dashboard is unavailable." />;
  if (!connection)
    return (
      <main
        className="tourtois-shell tourtois-team-desktop"
        data-connecting
        data-tourtois-shell
      />
    );
  /** One of the host's own pages, as a row of the Team menu. */
  const hostPage = ({ id, label }: WorkbenchPlatformDestination) => (
    <DropdownMenuItem
      key={id}
      onSelect={() => {
        void connection.workbench
          .openPlatformDestination(id)
          .catch((cause: unknown) => {
            showShellFailure(`${label} did not open`, cause);
            return undefined;
          });
      }}
    >
      {label}
    </DropdownMenuItem>
  );
  return (
    <AppSurfaceHostProvider value={connection.workbench.host}>
      <MemberAvatarSource read={() => connection.workbench.memberAvatar()}>
        <TeamCreditSource
          teamId={connection.team.teamId}
          read={connection.workbench.teamCredit}
          watch={connection.workbench.watchTeamCredit}
          openBilling={() => {
            connection.workbench.platform.openSettings({ category: "billing" });
          }}
        >
          <TeamTourtois
            key={connection.team.teamId}
            teamId={connection.team.teamId}
            teamName={connection.team.name}
            computersReader={(signal) =>
              readWorkbenchComputers(connection.workbench, signal)
            }
            directoryReader={() => connection.workbench.directory()}
            agentsReader={() => connection.workbench.agents()}
            workWatch={connection.workbench.watchAgentWork}
            takeAppOpenRequest={() => connection.workbench.takeAppOpenRequest()}
            platform={connection.workbench.platform}
            desktopStorage={shell.storage}
            desktopMethods={shell.methods}
            gills={connection.workbench}
            settingsSections={connection.sections ?? undefined}
            settingsLaunchers={settingsLaunchers.filter(
              (launcher) =>
                connection.sections === null ||
                connection.sections.includes(launcher.location.category),
            )}
            systemMenuItems={
              <>
                {connection.destinations.map(hostPage)}
                {connection.groups.map(({ label, destinations }) => (
                  <DropdownMenuGroup key={label}>
                    <DropdownMenuLabel>{label}</DropdownMenuLabel>
                    {destinations.map(hostPage)}
                  </DropdownMenuGroup>
                ))}
              </>
            }
          />
        </TeamCreditSource>
      </MemberAvatarSource>
    </AppSurfaceHostProvider>
  );
}

/**
 * Tourtois's shell module contract: render Tourtois as the host's trusted
 * shell in this top-level document.
 */
export const mountShell: MountShell = (root, shell) => {
  const queryClient = createQueryClient();
  // The Release bundles its own React runtime. Keep its useId values distinct
  // from the embedding host's labels, controls and portalled overlays.
  const reactRoot = createRoot(root, { identifierPrefix: "tourtois-shell-" });
  reactRoot.render(
    <QueryClientProvider client={queryClient}>
      <ConnectedTourtois shell={shell} />
    </QueryClientProvider>,
  );
  const stopFollowing = keepAboveKeyboard(root);
  return Promise.resolve(() => {
    stopFollowing();
    reactRoot.unmount();
    queryClient.clear();
  });
};
