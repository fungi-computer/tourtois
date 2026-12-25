// What this Oyster host knows about its own setup, published to every App.
import type { AppSetup, SetupNeed, SetupOutcome } from "@fungi.computer/agar";
import type { WorkbenchSetupPort } from "@fungi.computer/nacre/workbench";
import { z } from "zod";
import type { SettingsLocation } from "./settings-routes.js";

const state = z.enum(["ready", "missing", "unknown"]);
/** The owner-direct `/api/setup` reply, decoded before any App sees it. */
export const oysterSetupSchema = z.strictObject({
  completion: z.enum(["pending", "unknown"]),
  models: state,
  media: state,
  git: state,
  terminal: z.enum(["ready", "exec-only", "missing", "unknown"]),
  terminalReason: z.string().optional(),
});

/** Where each need is fixed in this host's Settings. */
export function settingsForNeed(need: SetupNeed): SettingsLocation {
  // Model keys and image setup share a page; runtimes are in Computers.
  return need === "model"
    ? { category: "vault", target: "model" }
    : need === "media"
      ? { category: "vault", target: "media" }
      : { category: "computers" };
}

export type OysterSetupDeps = Readonly<{
  /** The host facts, already decoded with `oysterSetupSchema`. */
  readFacts(): Promise<AppSetup>;
  openSettings(location: SettingsLocation): void;
}>;

/**
 * The setup port: facts read live, plus the Settings page for each need. The
 * page around it says when Settings changed something, so nothing here does.
 */
export function createOysterSetupPort(
  deps: OysterSetupDeps,
): WorkbenchSetupPort {
  return {
    read: () => deps.readFacts(),
    subscribe: () => () => undefined,
    open: (need): Promise<SetupOutcome> => {
      deps.openSettings(settingsForNeed(need));
      return Promise.resolve("opened");
    },
  };
}
