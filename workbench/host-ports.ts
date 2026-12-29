import type { WorkWatch } from "../src/use-quick-chat.js";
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

/** The Team's Agents, as Grove's workbench preview knows the first two. */
export const workbenchAgents = () =>
  Promise.resolve([
    {
      agentId: "gardener",
      name: "Gardener",
      avatar: {
        v: 1,
        character: "cat",
        appearance: { body: "#9bd47a", stripes: "#e6f8d8" },
        expression: "normal",
        renderStyle: "plain",
      },
    },
    {
      agentId: "librarian",
      name: "Librarian",
      avatar: {
        v: 1,
        character: "burger",
        appearance: { topBun: "#9b8cf0", bottomBun: "#ebe6ff" },
        expression: "normal",
        renderStyle: "plain",
      },
    },
  ] as const);

/**
 * The Hub's session events as a proof sends them, apart from any open App:
 * `globalThis.teamWork(sessions)` is what the Team's inbox would report.
 */
export const workbenchWork: WorkWatch = (listener) => {
  Reflect.set(globalThis, "teamWork", listener);
  return () => {
    Reflect.deleteProperty(globalThis, "teamWork");
  };
};
