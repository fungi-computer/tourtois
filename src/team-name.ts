import type { QueryClient } from "@tanstack/react-query";
import { tourtoisQueryKeys } from "./queries.js";
import type { TeamIdentity, TourtoisShell } from "./shell-host.js";

/** Read the Team's name again after a change in Settings; the desktop stays as it is. */
export const followTeamName = (
  client: QueryClient,
  workbench: Pick<TourtoisShell, "team"> &
    Readonly<{ platform: Pick<TourtoisShell["platform"], "subscribeChanges"> }>,
): (() => void) =>
  workbench.platform.subscribeChanges(() => {
    void workbench.team().then(
      (team) => {
        client.setQueryData<Readonly<{ team: TeamIdentity }>>(
          tourtoisQueryKeys.workbench(),
          (open) => open && { ...open, team },
        );
      },
      (cause: unknown) => {
        console.error("The Team's name could not be read again", cause);
      },
    );
  });
