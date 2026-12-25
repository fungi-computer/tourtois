import {
  appForkReceiptSchema,
  forkableAppsSchema,
  type AppForkPort,
} from "@fungi.computer/agar/apps/fork";
import { Option, Schema } from "effect";
import * as z from "zod";
import { teamComputerDirectorySchema } from "@fungi.computer/nacre/workbench";
import {
  workbenchDirectorySchema,
  type WorkbenchDirectory,
} from "@fungi.computer/nacre/workbench-directory";

async function hostJson<T>(response: Response, schema: z.ZodType<T>) {
  if (!response.ok) {
    // Name the host's stated cause, as Hub's own requests do.
    const stated = Schema.decodeUnknownOption(
      Schema.fromJsonString(Schema.Struct({ error: Schema.NonEmptyString })),
    )(await response.text());
    throw new Error(
      Option.isSome(stated)
        ? stated.value.error
        : `HTTP ${String(response.status)}`,
    );
  }
  return schema.parse(await response.json());
}

/** The workbench host's directory port over its mocked Team routes. */
export const workbenchDirectory = async (): Promise<WorkbenchDirectory> =>
  hostJson(await fetch("/api/teams/workbench/apps"), workbenchDirectorySchema);

/** The workbench host's `computers()` port over its mocked Team routes. */
export const workbenchComputers = async (signal: AbortSignal) =>
  (
    await hostJson(
      await fetch("/api/teams/workbench/computers?limit=100&offset=0", {
        signal,
      }),
      teamComputerDirectorySchema,
    )
  ).computers;

/** The review host's member fork port, using the same Hub request shape. */
export const workbenchForks: AppForkPort = {
  forkable: async () =>
    (
      await hostJson(
        await fetch("/api/teams/workbench/apps/forkable"),
        forkableAppsSchema,
      )
    ).appIds,
  fork: async (input) =>
    hostJson(
      await fetch("/api/teams/workbench/apps/forks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": input.requestId,
          Origin: window.location.origin,
        },
        body: JSON.stringify({ platformAppId: input.platformAppId }),
      }),
      appForkReceiptSchema,
    ),
};
