import { failureMessage } from "@fungi.computer/agar/errors";
import { Button } from "@fungi.computer/caps/components/button";
import { toast } from "@fungi.computer/caps/components/toaster";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import type { ReactNode } from "react";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import type { SettingsAppHost } from "./platform-controls.js";
import type { SettingsLocation } from "./settings-routes.js";

const installationId = "settings";
const checkEveryMs = 2_000;
/** A retry is taken a few seconds after it is asked; until then it still reads as failed. */
const retryTakenWithinMs = 30_000;

const settingsEntry = ({ installing }: WorkbenchDirectory) =>
  installing?.find((app) => app.installationId === installationId);
const isInstalled = ({ roles }: WorkbenchDirectory) =>
  (roles.settings?.surfaceId ?? null) !== null;

/** The host's own page for one App's permissions; it works without any App. */
function permissionsPage(location: SettingsLocation): string | null {
  const key = location.category === "apps" ? location.appKey : null;
  return key?.startsWith("installation:")
    ? `/api/installations/${encodeURIComponent(key.slice("installation:".length))}/grants`
    : null;
}

const notice = {
  id: "oyster-settings-app",
  toasterId: WORKBENCH_NOTICES,
  closeButton: true,
  duration: Infinity,
};

/**
 * What an Oyster says when its Settings App can't open. `oyster try` installs
 * it while the desktop is already up, so wait for that and then open the page
 * that was asked for, or say why it failed and offer it again. A deployed
 * Oyster gets the command that installs it.
 */
export function createSettingsAppSetup({
  directory,
  retryInstall,
  open,
}: Readonly<{
  directory: () => Promise<WorkbenchDirectory>;
  retryInstall: (installationId: string) => Promise<void>;
  open: (location: SettingsLocation) => void;
}>): SettingsAppHost & Readonly<{ dispose: () => void }> {
  /** The page to open once Settings is there; null when nobody waits. */
  let wanted: SettingsLocation | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Opening was tried again right after it turned out to be installed. */
  let reopened = false;
  const stop = () => {
    wanted = null;
    clearTimeout(timer);
  };
  const repair = (location: SettingsLocation): ReactNode => {
    const href = permissionsPage(location);
    return href === null ? undefined : (
      <Button variant="secondary" size="xs" asChild>
        <a href={href} target="_blank" rel="noreferrer">
          App permissions
        </a>
      </Button>
    );
  };
  const failed = (location: SettingsLocation, reason: string) => {
    toast.error(`Settings couldn't be installed: ${reason}`, {
      ...notice,
      description:
        "Or stop Oyster with Ctrl-C and run the same `oyster try` command again.",
      action: (
        <Button
          variant="secondary"
          size="xs"
          onClick={() => {
            retryInstall(installationId).then(
              () => {
                wait(location, Date.now() + retryTakenWithinMs);
              },
              (cause: unknown) => {
                failed(location, failureMessage("try again", cause));
              },
            );
          }}
        >
          Try again
        </Button>
      ),
    });
  };
  const notInstalled = (location: SettingsLocation) => {
    toast.error("Settings isn't ready on this Oyster.", {
      ...notice,
      description: `To install or repair it, run: OYSTER_URL=${window.location.origin} npx @fungi.computer/oyster install-apps --only terrarium`,
      action: repair(location),
    });
  };
  const wait = (location: SettingsLocation, failedCountsFrom = 0) => {
    stop();
    wanted = location;
    toast.loading("Settings is still being set up", {
      ...notice,
      description: "It opens by itself when it's ready.",
      action: undefined,
      onDismiss: stop,
    });
    let started = false;
    let missing = 0;
    const check = async () => {
      let entry: ReturnType<typeof settingsEntry>;
      let ready = false;
      try {
        const read = await directory();
        entry = settingsEntry(read);
        ready = entry === undefined && isInstalled(read);
        missing = entry === undefined && !ready ? missing + 1 : 0;
      } catch (cause) {
        // The next read tries again; Oyster itself says when it is gone.
        console.error("The Settings App could not be checked", cause);
      }
      if (wanted !== location) return;
      started ||= entry?.state === "installing";
      if (ready) {
        stop();
        toast.dismiss(notice.id);
        open(location);
        return;
      }
      // Once can be the moment between two states; twice, nobody installs it.
      if (missing > 1) {
        stop();
        notInstalled(location);
        return;
      }
      if (
        entry?.state === "failed" &&
        (started || Date.now() >= failedCountsFrom)
      ) {
        stop();
        failed(location, entry.reason?.message ?? "the build failed.");
        return;
      }
      timer = setTimeout(() => void check(), checkEveryMs);
    };
    void check();
  };
  const explain = async (location: SettingsLocation) => {
    const read = await directory();
    const entry = settingsEntry(read);
    if (entry?.state === "installing") {
      wait(location);
      return;
    }
    if (entry?.state === "failed") {
      failed(location, entry.reason?.message ?? "the build failed.");
      return;
    }
    // It went in since the desktop last looked: open it, but only once.
    if (entry === undefined && isInstalled(read) && !reopened) {
      reopened = true;
      open(location);
      return;
    }
    reopened = false;
    notInstalled(location);
  };
  const broken = (location: SettingsLocation, cause: unknown) => {
    toast.error(failureMessage("Settings could not be opened", cause), {
      ...notice,
      description: undefined,
      action: repair(location),
    });
  };
  return {
    unavailable: (location, cause) => {
      stop();
      if (cause !== undefined) {
        broken(location, cause);
        return;
      }
      explain(location).catch((reason: unknown) => {
        broken(location, reason);
      });
    },
    dispose: stop,
  };
}
