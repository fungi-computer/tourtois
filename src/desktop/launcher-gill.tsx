import { useState } from "react";
import { AppGrid } from "@fungi.computer/caps/blocks/launcher-grid";
import type { AppGridItem } from "@fungi.computer/caps/blocks/launcher-grid";
import type { AppBarItem } from "@fungi.computer/caps/blocks/app-bar";
import { Button } from "@fungi.computer/caps/components/button";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { Select } from "@fungi.computer/caps/components/select";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Sigil } from "@fungi.computer/sigils";
import type { AppGillDesktopSize } from "@fungi.computer/gills";
import type { InstallingApp } from "@fungi.computer/nacre/workbench-directory";
import { SetupNotice } from "@fungi.computer/caps/blocks/setup-notice";
import { FailureLine } from "@fungi.computer/caps/components/failure-line";
import { failureMessage } from "@fungi.computer/agar/errors";
import { Badge } from "@fungi.computer/caps/components/badge";
import { Loader } from "@fungi.computer/caps/components/loader";
import { starterItem } from "./starter-item.js";
import { GillFrame } from "./gill-frame.js";
import { LauncherTilesSkeleton } from "./desktop-skeleton.js";
import { useShowAfter } from "@fungi.computer/caps/lib/show-after";

/**
 * Icon tiles at their real size while the Apps read is in flight. The room is
 * kept from the first frame; the tiles fade in only if the read is slow.
 */
function LauncherLoading({ count }: { count: number }) {
  const shown = useShowAfter(true);
  return (
    <div
      aria-hidden="true"
      className="tourtois-launcher-skeleton-reserve"
      data-hidden={shown ? undefined : ""}
    >
      <LauncherTilesSkeleton count={count} />
    </div>
  );
}

/** Trusted shell Gill. Defaults to the same complete launchable set/order as the AppBar. */
export function LauncherGill({
  items,
  size = "M",
  onAllApps,
  loading = false,
  unavailable = false,
  directoryError,
  onRetry,
  warnings = [],
  preferences,
  onEditLauncher,
  onContentHeight,
  editHandle,
  installing = [],
  onRetryInstall,
  loadingCount = 6,
}: {
  items: readonly AppBarItem[];
  size?: AppGillDesktopSize;
  onAllApps: () => void;
  loading?: boolean;
  unavailable?: boolean;
  /** Why the directory read failed. */
  directoryError?: unknown;
  onRetry?: () => void;
  warnings?: readonly AppGridItem[];
  preferences: Readonly<{
    pinned: readonly string[];
    hidden: readonly string[];
  }>;
  onEditLauncher: () => void;
  onContentHeight?: ((height: number) => void) | undefined;
  editHandle?: React.ReactNode;
  /** Starter Apps a trial is still setting up, or could not set up. */
  installing?: readonly InstallingApp[];
  /** Ask the trial to try one failed App again. */
  onRetryInstall?: ((installationId: string) => Promise<void>) | undefined;
  /** Icon tiles to draw while the Apps read is in flight. */
  loadingCount?: number | undefined;
}) {
  const shown = items.filter(
    (item) => preferenceFor(preferences, item.id) !== "Hidden",
  );
  const ordered = [
    ...shown.filter((item) => preferenceFor(preferences, item.id) === "Pinned"),
    ...shown.filter((item) => preferenceFor(preferences, item.id) !== "Pinned"),
  ];
  const needsRuntime = new Set(
    installing.flatMap((entry) => {
      const found =
        entry.state === "needs-runtime"
          ? starterItem(items, entry.installationId)
          : undefined;
      return found ? [found.id] : [];
    }),
  );
  const tiles: AppGridItem[] = ordered.map((item) => {
    const tile: AppGridItem = {
      id: item.id,
      label: item.label,
      icon: item.icon,
      actions: item.actions,
      onSelect: item.onSelect,
    };
    return needsRuntime.has(item.id)
      ? {
          ...tile,
          muted: true,
          status: (
            <Badge
              tone="warning"
              variant="quiet"
              size="sm"
              className="whitespace-nowrap"
              title={`${item.label} needs a Computer runtime this trial doesn't have`}
            >
              Unavailable
            </Badge>
          ),
        }
      : tile;
  });
  const pendingTiles: AppGridItem[] = installing
    .filter((entry) => entry.state === "installing")
    .map((entry) => ({
      id: `installing:${entry.installationId}`,
      label: entry.displayName,
      icon: <Loader decorative variant="square" size="fill" />,
      muted: true,
      disabled: true,
      status: (
        <Badge
          tone="neutral"
          variant="quiet"
          size="sm"
          className="tourtois-launcher-installing whitespace-nowrap"
          title={`Getting ${entry.displayName} ready…`}
        >
          Installing
        </Badge>
      ),
      onSelect: () => undefined,
    }));
  const ready = !loading && !unavailable;
  return (
    <GillFrame
      title="Apps"
      headerless
      size={size}
      onContentHeight={onContentHeight}
      editHandle={editHandle}
    >
      {loading ? (
        <>
          <LauncherLoading count={loadingCount} />
        </>
      ) : null}
      {unavailable ? (
        <FailureLine
          role="alert"
          message={failureMessage(
            "Your Apps could not be loaded",
            directoryError,
          )}
          {...(onRetry ? { onRetry } : {})}
        />
      ) : null}
      {ready ? (
        <>
          {items.length === 0 && installing.length === 0 ? (
            <EmptyState
              variant="quiet"
              title="No Apps available"
              description="Open All Apps to find what you can use."
              actions={
                <Button size="sm" variant="ghost" onClick={onAllApps}>
                  Open All Apps
                </Button>
              }
            />
          ) : null}
          {items.length > 0 && shown.length === 0 ? (
            <EmptyState
              variant="quiet"
              title="Choose the Apps you want here"
              description="Your Apps are hidden from the launcher."
              actions={
                <Button size="sm" variant="ghost" onClick={onEditLauncher}>
                  Show Apps
                </Button>
              }
            />
          ) : null}
          {items.length > 0 ||
          pendingTiles.length > 0 ||
          warnings.length > 0 ? (
            <AppGrid
              className="tourtois-launcher-grid"
              aria-label="Apps"
              items={[
                ...tiles,
                ...pendingTiles,
                ...warnings,
                {
                  id: "all-apps",
                  label: "All Apps",
                  icon: <Sigil name="allApps" />,
                  onSelect: onAllApps,
                },
              ]}
              size="lg"
            />
          ) : null}
          <div className="tourtois-install-notes">
            {installing.map((entry) =>
              entry.state === "installing" ? null : (
                <InstallNote
                  key={entry.installationId}
                  entry={entry}
                  onRetry={onRetryInstall}
                  onOpen={starterItem(items, entry.installationId)?.onSelect}
                />
              ),
            )}
          </div>
        </>
      ) : null}
    </GillFrame>
  );
}

/** A starter App the trial could not set up, or that needs what the trial lacks. */
function InstallNote({
  entry,
  onRetry,
  onOpen,
}: {
  entry: InstallingApp;
  onRetry: ((installationId: string) => Promise<void>) | undefined;
  onOpen: (() => void) | undefined;
}) {
  const [asked, setAsked] = useState(false);
  if (entry.state === "needs-runtime")
    return onOpen ? (
      <SetupNotice
        variant="inline"
        need={`${entry.displayName} needs a Computer`}
        cause={
          entry.reason?.message ??
          `${entry.displayName} is installed, but it needs a Computer runtime this trial doesn't have.`
        }
        fix={{ label: `Open ${entry.displayName}`, onSelect: onOpen }}
      />
    ) : null;
  return (
    <FailureLine
      message={`${entry.displayName} couldn't be installed${
        entry.reason ? `: ${entry.reason.message}` : "."
      }`}
      retryLabel={asked ? "Retrying…" : "Retry"}
      {...(onRetry && !asked
        ? {
            onRetry: () => {
              setAsked(true);
              void onRetry(entry.installationId).catch((cause: unknown) => {
                console.error("Retry was not accepted", cause);
                setAsked(false);
              });
            },
          }
        : {})}
    />
  );
}

function preferenceFor(
  preferences: Readonly<{
    pinned: readonly string[];
    hidden: readonly string[];
  }>,
  id: string,
): "Hidden" | "Pinned" | "Shown" {
  return preferences.hidden.includes(id)
    ? "Hidden"
    : preferences.pinned.includes(id)
      ? "Pinned"
      : "Shown";
}

/** The existing launcher preferences, controlled by the desktop's layout owner. */
export function LauncherPreferences({
  items,
  preferences,
  onPreference,
  disabled,
}: {
  items: readonly AppBarItem[];
  preferences: Readonly<{
    pinned: readonly string[];
    hidden: readonly string[];
  }>;
  onPreference: (id: string, state: "Pinned" | "Shown" | "Hidden") => void;
  disabled: boolean;
}) {
  if (items.length === 0)
    return (
      <EmptyState
        variant="quiet"
        title="No Apps available"
        description="Your Apps will appear here when they are ready."
      />
    );
  return (
    <DataList
      aria-label="Launcher preferences"
      className="tourtois-launcher-preferences"
    >
      {items.map((item) => (
        <DataRow key={item.id} className="p-0">
          <div className="tourtois-launcher-preference">
            <span
              aria-hidden="true"
              className="tourtois-launcher-preference-icon"
            >
              {item.icon ?? <Sigil name="installApps" />}
            </span>
            <div className="tourtois-launcher-preference-identity">
              <span className="truncate">{item.label}</span>
            </div>
            <Select
              aria-label={`Launcher state for ${item.label}`}
              value={preferenceFor(preferences, item.id)}
              disabled={disabled}
              className="select-sm"
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (
                  value !== "Pinned" &&
                  value !== "Shown" &&
                  value !== "Hidden"
                )
                  return;
                onPreference(item.id, value);
              }}
            >
              <option value="Shown">Shown</option>
              <option value="Pinned">Pinned</option>
              <option value="Hidden">Hidden</option>
            </Select>
          </div>
        </DataRow>
      ))}
    </DataList>
  );
}
