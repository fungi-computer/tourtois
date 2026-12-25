import { Button } from "@fungi.computer/caps/components/button";
import { DataList } from "@fungi.computer/caps/components/data-list";
import { useId } from "react";
import { AppIcon } from "./app-icon.js";
import { SettingsGroup, SettingsRow } from "./settings-item.js";

/** The end of an App's own page: the way to remove it. */
export function AppRemoval({
  name,
  busy,
  needed,
  onRemove,
}: Readonly<{
  name: string;
  busy: boolean;
  /** Why this App can't be removed; null when it can. */
  needed: string | null;
  onRemove: () => void;
}>) {
  const reason = useId();
  const stays = needed !== null;
  return (
    <SettingsGroup
      title="Remove App"
      {...(stays && { note: <span id={reason}>{needed}</span> })}
    >
      <DataList density="compact" aria-label="Remove App">
        <SettingsRow
          title={`Remove ${name}`}
          detail={stays ? undefined : "It stops, and its data stays."}
          end={
            <Button
              size="xs"
              variant="destructive"
              disabled={busy || stays}
              aria-label={`Remove ${name}`}
              aria-describedby={stays ? reason : undefined}
              onClick={onRemove}
            >
              Remove
            </Button>
          }
        />
      </DataList>
    </SettingsGroup>
  );
}

/** One App that was removed and can come back. */
export type RemovedAppRow = Readonly<{
  appKey: string;
  name: string;
  icon: string | null;
  /** Its monthly payment has not been stopped yet. */
  stoppingPayment: boolean;
}>;

/** The Apps that were removed; nothing at all while there are none. */
export function RemovedApps({
  apps,
  busy,
  onAddBack,
}: Readonly<{
  apps: readonly RemovedAppRow[];
  busy: boolean;
  onAddBack: (app: RemovedAppRow) => void;
}>) {
  if (apps.length === 0) return null;
  return (
    <SettingsGroup title="Removed">
      <DataList density="compact" aria-label="Removed Apps">
        {apps.map((app) => (
          <SettingsRow
            key={app.appKey}
            icon={<AppIcon roles={[]} icon={app.icon} />}
            title={app.name}
            detail={
              app.stoppingPayment
                ? "Its monthly payment is still being stopped."
                : undefined
            }
            end={
              <Button
                size="xs"
                variant="outline"
                disabled={busy}
                aria-label={`Add ${app.name} back`}
                onClick={() => {
                  onAddBack(app);
                }}
              >
                Add back
              </Button>
            }
          />
        ))}
      </DataList>
    </SettingsGroup>
  );
}
