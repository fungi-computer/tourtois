import { useEffect, useRef } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { tourtoisQueryKeys } from "./queries.js";

import {
  workbenchDirectorySchema,
  type WorkbenchDirectory,
} from "@fungi.computer/nacre/workbench-directory";

const noRoles: WorkbenchDirectory["roles"] = {};

/** A new Team's Apps arrive seconds apart: how often to look while they do. */
const setupPollMs = 1_000;
/** A setup still going after this long is stuck or slow: stop looking so often. */
const setupPollForMs = 60_000;
const slowSetupPollMs = 3_000;
/** When each directory read first saw the setup that is still going. */
const setupSince = new WeakMap<object, number>();

/** Whether starter Apps are still getting ready, so the list will change. */
const settingUp = (directory: WorkbenchDirectory | undefined): boolean =>
  directory?.installing?.some((entry) => entry.state === "installing") === true;

/** The one App directory read the whole shell shares. */
export function appDirectoryQueryOptions(
  teamId: string,
  directoryReader: () => Promise<WorkbenchDirectory>,
) {
  return queryOptions({
    queryKey: tourtoisQueryKeys.appDirectory(teamId),
    queryFn: async () =>
      workbenchDirectorySchema.parse(await directoryReader()),
    retry: false,
    // The host's selection read can finish before Tourtois mounts. Keep the
    // result fresh for that handoff; explicit mutations still invalidate it.
    staleTime: 5_000,
    // Quiet open Apps need release availability too, not just after a request
    // is refused. Every directory read costs the host a Registry read, and
    // explicit mutations already invalidate this query, so the poll is a slow
    // backstop. React Query pauses it while the page is hidden, and coming
    // back into view reads once.
    // While starter Apps are getting ready the list changes, so poll quickly,
    // and quickest for the first minute of it.
    refetchInterval: (current) => {
      if (!settingUp(current.state.data)) {
        setupSince.delete(current);
        return 60_000;
      }
      const since = setupSince.get(current) ?? Date.now();
      setupSince.set(current, since);
      return Date.now() - since < setupPollForMs
        ? setupPollMs
        : slowSetupPollMs;
    },
    refetchOnWindowFocus: true,
  });
}

/** Shell composition keeps an unread directory distinct from an empty one. */
export function useAppDirectory(
  teamId: string,
  directoryReader: () => Promise<WorkbenchDirectory>,
) {
  const query = useQuery(appDirectoryQueryOptions(teamId, directoryReader));
  const { data, refetch } = query;
  const waiting = useRef<(() => void)[]>([]);
  const rendered = useRef(data);
  useEffect(() => {
    rendered.current = data;
    if (data === undefined) return;
    for (const resume of waiting.current.splice(0)) resume();
  }, [data]);
  return {
    query,
    settingUp: settingUp(data),
    /**
     * Resolves once a render holds the directory, or while Apps are still
     * getting ready the next one, not merely its answer: the roles and
     * Computers a launch needs come from that render. `false` when the shown
     * directory is final, after one more look: an App can have been installed
     * since the last. A failed read rejects.
     */
    nextDirectory: async (): Promise<boolean> => {
      const shown = new Promise<void>((resume) => {
        waiting.current.push(resume);
      });
      if (data === undefined || !settingUp(data)) {
        const read = await refetch({
          throwOnError: true,
          cancelRefetch: false,
        });
        // The same directory renders nothing new.
        if (read.data !== undefined && read.data === rendered.current)
          return data === undefined;
      }
      await shown;
      return true;
    },
    apps: query.data?.apps,
    needsUpdate: query.data?.needsUpdate ?? [],
    notUpdated: query.data?.notUpdated,
    roles: query.data?.roles ?? noRoles,
  };
}
