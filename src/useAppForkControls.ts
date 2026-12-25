import { useRef, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  createAppForkAction,
  appForkRequestIds,
  type AppForkPort,
  type AppForkReceipt,
} from "@fungi.computer/agar/apps/fork";
import type { AppOpenInput } from "@fungi.computer/agar/apps";
import { failureMessage } from "@fungi.computer/agar/errors";
import { toast } from "@fungi.computer/caps/components/toaster";
import type { AppDirectoryApp } from "./app-launch.js";
import { WORKBENCH_STANDING } from "./app-toast.js";

const nothingForkable: ReadonlySet<string> = new Set();

const forkableAppsQuery = (
  installed: readonly string[],
  port: () => AppForkPort | undefined,
) =>
  queryOptions({
    queryKey: ["tourtois", "forkable-apps", installed],
    queryFn: async (): Promise<ReadonlySet<string>> => {
      try {
        return new Set(await port()?.forkable());
      } catch (cause) {
        console.error("Could not read which Apps can be forked", cause);
        throw cause;
      }
    },
  });

/**
 * Fork from the desktop. `forkOf` answers only for Apps whose maker shares the
 * source with this member, so a menu shows Fork where it works and nothing
 * elsewhere. The host is asked again whenever the installed Apps change.
 */
export function useAppForkControls(options: {
  port: AppForkPort | undefined;
  directory: readonly AppDirectoryApp[];
  open: (input: AppOpenInput) => Promise<void>;
  close: () => void;
}) {
  const { port, directory } = options;
  const latest = useRef(options);
  latest.current = options;
  const forkActions = useRef(new Map<string, () => Promise<AppForkReceipt>>());
  const [forking, setForking] = useState<ReadonlySet<string>>(new Set());
  const installed = [...new Set(directory.map((app) => app.appId))].sort();
  const forkable = useQuery({
    ...forkableAppsQuery(installed, () => latest.current.port),
    enabled: port !== undefined && installed.length > 0,
    // A newly installed App must not take Fork away from the others meanwhile.
    placeholderData: (previous) => previous,
  });
  const allowed = forkable.data ?? nothingForkable;

  const start = (app: AppDirectoryApp) => {
    latest.current.close();
    const name = app.displayName ?? "this App";
    let action = forkActions.current.get(app.appId);
    if (!action) {
      action = createAppForkAction({
        appId: app.appId,
        name: app.displayName ?? "App",
        requestId: () => appForkRequestIds.request.generate(),
        fork: (input) => {
          const current = latest.current.port;
          if (!current)
            throw new Error("This host has no App source service connected.");
          return current.fork(input);
        },
        open: (input) => latest.current.open(input),
      });
      forkActions.current.set(app.appId, action);
    }
    setForking((current) => new Set([...current, app.appId]));
    const noticeId = `fork:${app.appId}`;
    toast.loading(`Making your Team's copy of ${name}…`, {
      id: noticeId,
      toasterId: WORKBENCH_STANDING,
    });
    void action()
      .then(() => {
        toast.dismiss(noticeId);
      })
      .catch((cause: unknown) => {
        console.error("App fork failed", cause);
        toast.error(failureMessage(`${name} could not be forked`, cause), {
          id: noticeId,
          toasterId: WORKBENCH_STANDING,
          closeButton: true,
        });
      })
      .finally(() => {
        setForking(
          (current) => new Set([...current].filter((id) => id !== app.appId)),
        );
      });
  };

  /** This App's Fork choice, or nothing when it cannot be forked here. */
  const forkOf = (surfaceId: string | undefined) => {
    const app = directory.find((entry) => entry.surfaceId === surfaceId);
    if (!port || !app || !allowed.has(app.appId)) return undefined;
    return {
      pending: forking.has(app.appId),
      start: () => {
        start(app);
      },
    };
  };
  return { forkOf };
}

export type AppForkChoice = NonNullable<
  ReturnType<ReturnType<typeof useAppForkControls>["forkOf"]>
>;
