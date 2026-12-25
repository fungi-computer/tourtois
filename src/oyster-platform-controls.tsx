// What a standalone Oyster adds to its desktop, loaded from the chosen shell
// Release: App access consent, setup facts, and the way to the Settings App.
// A host with its own controls (the Hub) never calls this entrypoint.
import "@fungi.computer/parakeet/styles.css";
// The built file reads the same sheet: dist/ and src/ are shipped side by side.
import "../src/shell.css";
import { AppError, readHostRefusal } from "@fungi.computer/agar";
import { createQueryClient } from "@fungi.computer/agar/query";
import type { MountPlatformControls } from "@fungi.computer/nacre/shell-module";
import { workbenchDirectorySchema } from "@fungi.computer/nacre/workbench-directory";
import { QueryClientProvider } from "@tanstack/react-query";
import * as S from "effect/Schema";
import { createRoot } from "react-dom/client";
import { createOysterSetupPort, oysterSetupSchema } from "./oyster-setup.js";
import {
  createPlatformControls,
  PlatformControlsView,
  type PlatformControlsData,
} from "./platform-controls.js";
import { createSettingsAppSetup } from "./settings-app-setup.js";
import { settingsLocationSchema } from "./settings-routes.js";

async function json(path: string) {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw await readHostRefusal(response, "Oyster");
  return S.decodeUnknownSync(S.Json)(await response.json());
}

const directory = async () =>
  workbenchDirectorySchema.parse(await json("/api/workbench/directory"));

async function retryInstall(installationId: string) {
  const response = await fetch(
    `/api/trial/starters/${encodeURIComponent(installationId)}/retry`,
    { method: "POST", credentials: "same-origin" },
  );
  if (!response.ok)
    throw new AppError("The retry was not accepted", {
      code: "HOST_FAILURE",
      retryable: true,
    });
}

export const mountPlatformControls: MountPlatformControls = (root, input) => {
  const requestAppAccess: NonNullable<
    PlatformControlsData["requestAppAccess"]
  > = (target, request, dialog) =>
    input.requestAppAccess(target, request, {
      ask: dialog.ask,
      customize: (installationId) =>
        dialog.customize({
          category: "apps",
          appKey:
            installationId === null ? null : `installation:${installationId}`,
          section: "permissions",
        }),
    });
  const settingsApp = createSettingsAppSetup({
    directory,
    retryInstall,
    open: (location) => {
      controls.openSettings(location);
    },
  });
  const controls = createPlatformControls({
    sections: ["apps", "connectors", "computers", "vault", "keys", "channels"],
    settingsApp,
  });
  const setup = createOysterSetupPort({
    readFacts: async () => oysterSetupSchema.parse(await json("/api/setup")),
    openSettings: (location) => {
      controls.openSettings(location, { restoreFocus: false });
    },
  });
  const client = createQueryClient();
  const settings = createRoot(root);
  settings.render(
    <QueryClientProvider client={client}>
      <PlatformControlsView
        teamId={input.teamId}
        controls={controls}
        data={{ directory, requestAppAccess }}
      />
    </QueryClientProvider>,
  );
  return Promise.resolve({
    controls: {
      sections: controls.sections,
      subscribeSettingsClosed: controls.subscribeSettingsClosed,
      subscribeChanges: controls.subscribeChanges,
      attachDesktopSettings: controls.attachDesktopSettings,
      requestAppAccess: controls.requestAppAccess,
      setup,
      parseSettings: (value) =>
        S.decodeUnknownSync(S.Json)(settingsLocationSchema.parse(value)),
      retryInstall,
      openSettings: (value, options) => {
        controls.openSettings(settingsLocationSchema.parse(value), options);
      },
    },
    suggestDesktopSettings: (surfaceId) => {
      controls.suggestDesktopSettings({ surfaceId, title: surfaceId });
    },
    dispose: () => {
      settingsApp.dispose();
      settings.unmount();
      client.clear();
    },
  });
};
