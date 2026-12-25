import { SettingsSectionHead } from "./settings-item.js";
import { useEffect, useRef, useState } from "react";
import type { WorkbenchDesktopSettings } from "@fungi.computer/nacre/workbench";
import { Button } from "@fungi.computer/caps/components/button";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { toast } from "@fungi.computer/caps/components/toaster";
import { Select } from "@fungi.computer/caps/components/select";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { SettingsItem } from "./settings-item.js";
import { failureMessage } from "@fungi.computer/agar/errors";
import type {
  AppDirectoryEntry,
  AppDirectoryGill,
} from "@fungi.computer/nacre/app-directory";

export type AppDesktopSettingsApp = Pick<
  AppDirectoryEntry,
  "surfaceId" | "availability"
> &
  Readonly<{ gills: readonly AppDirectoryGill[] }>;
const sizeLabels = { S: "Small", M: "Medium", L: "Large" };

/** What a person must choose before this widget can be placed, if anything. */
function requiredChoice(gill: AppDirectoryGill): string | undefined {
  if (gill.view === "surface") return undefined;
  return gill.params?.find((param) => param.required)?.label;
}

/** Whether the widget is on the member's desktop, in one line. */
function GillState({
  saved,
  unavailable,
  choice,
}: {
  saved: Awaited<ReturnType<WorkbenchDesktopSettings["readGill"]>> | null;
  unavailable: boolean;
  choice: string | undefined;
}) {
  if (saved === null)
    return (
      <p>
        {unavailable ? "Your desktop is unavailable." : "Reading your desktop…"}
      </p>
    );
  if (saved.length > 0)
    return (
      <p>
        <span role="status">
          On your desktop · {saved.map((value) => sizeLabels[value]).join(", ")}
        </span>
      </p>
    );
  return (
    <p>
      {choice === undefined
        ? "Not on your desktop yet."
        : `Choose its ${choice} on your desktop: Layout, then Add widget.`}
    </p>
  );
}

function GillOption({
  app,
  gill,
  desktop,
  consentReadyAt,
}: {
  app: AppDesktopSettingsApp;
  gill: AppDesktopSettingsApp["gills"][number];
  desktop: WorkbenchDesktopSettings;
  consentReadyAt: number;
}) {
  const sizes = gill.desktop?.sizes ?? [];
  const [size, setSize] = useState(sizes[0] ?? "S");
  const [saved, setSaved] = useState<Awaited<
    ReturnType<WorkbenchDesktopSettings["readGill"]>
  > | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [consentReady, setConsentReady] = useState(
    Date.now() >= consentReadyAt,
  );
  useEffect(() => {
    setConsentReady(Date.now() >= consentReadyAt);
    const timer = window.setTimeout(
      () => {
        setConsentReady(true);
      },
      Math.max(0, consentReadyAt - Date.now()),
    );
    return () => {
      window.clearTimeout(timer);
    };
  }, [consentReadyAt]);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let retired = false;
    setSaved(null);
    setUnavailable(false);
    void Promise.resolve()
      .then(() =>
        desktop.readGill({ surfaceId: app.surfaceId, gillId: gill.id }),
      )
      .then((value) => {
        if (!retired) setSaved(value);
      })
      .catch((cause: unknown) => {
        console.error("Desktop Gill saved state could not be read", {
          surfaceId: app.surfaceId,
          gillId: gill.id,
          cause,
        });
        if (!retired) {
          setUnavailable(true);
          toast.error(failureMessage("Your desktop could not be read", cause), {
            toasterId: WORKBENCH_NOTICES,
          });
        }
        return { kind: "failed", cause };
      });
    return () => {
      retired = true;
    };
  }, [app.surfaceId, gill.id, desktop]);
  const onDesktop = !!saved?.length;
  // The desktop asks for these; adding it here could only be refused.
  const choice = requiredChoice(gill);
  const change = async () => {
    if (busy.current || saved === null || Date.now() < consentReadyAt)
      return { kind: "busy" };
    busy.current = true;
    setPending(true);
    setUnavailable(false);
    const selection = { surfaceId: app.surfaceId, gillId: gill.id };
    try {
      if (onDesktop) await desktop.removeGill(selection);
      else await desktop.addGill({ ...selection, size });
      setSaved(await desktop.readGill(selection));
      return { kind: "confirmed" };
    } catch (cause) {
      console.error("Desktop Gill member change failed", {
        ...selection,
        cause,
      });
      setUnavailable(true);
      toast.error(failureMessage("The widget could not be changed", cause), {
        toasterId: WORKBENCH_NOTICES,
      });
      // A refusal may mean another tab changed the saved layout. Never keep an optimistic membership flag.
      setSaved(null);
      return { kind: "failed", cause };
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return (
    <DataRow>
      <SettingsItem
        title={gill.title}
        detail={
          <GillState saved={saved} unavailable={unavailable} choice={choice} />
        }
        actions={
          !onDesktop && choice !== undefined ? undefined : (
            <>
              {!onDesktop ? (
                <div className="tourtois-gill-size">
                  <Select
                    aria-label={`Size for ${gill.title}`}
                    value={size}
                    disabled={pending || saved === null || !consentReady}
                    onChange={(event) => {
                      const next = sizes.find(
                        (value) => value === event.currentTarget.value,
                      );
                      if (next) setSize(next);
                    }}
                  >
                    {sizes.map((value) => (
                      <option key={value} value={value}>
                        {sizeLabels[value]}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                loading={pending}
                disabled={pending || saved === null || !consentReady}
                onClick={(event) => {
                  if (event.detail > 1) return;
                  void change();
                }}
              >
                {onDesktop ? "Remove from desktop" : "Add to desktop"}
              </Button>
            </>
          )
        }
      />
    </DataRow>
  );
}

/** Suggestions only: the member chooses, then the admitted dashboard arranges. */
export function AppDesktopSettings({
  app,
  desktop,
  consentReadyAt = 0,
}: {
  app: AppDesktopSettingsApp;
  desktop: WorkbenchDesktopSettings;
  consentReadyAt?: number;
}) {
  const gills =
    app.availability === "available"
      ? app.gills.filter((gill) => gill.desktop)
      : [];
  return (
    <section className="tourtois-settings-stack" aria-label="Desktop widgets">
      <header className="grid gap-xs">
        <SettingsSectionHead title="Desktop widgets" />
        {gills.length ? (
          <p className="tourtois-settings-lede">
            Add this App’s widgets to your personal desktop. Your Team default
            stays unchanged.
          </p>
        ) : null}
      </header>
      {gills.length ? (
        <DataList density="compact" aria-label="Available desktop widgets">
          {gills.map((gill) => (
            <GillOption
              key={gill.id}
              app={app}
              gill={gill}
              desktop={desktop}
              consentReadyAt={consentReadyAt}
            />
          ))}
        </DataList>
      ) : (
        <p className="tourtois-settings-empty">
          {app.availability === "available"
            ? "This App offers no desktop widgets."
            : "This App is unavailable. Its widgets cannot be added."}
        </p>
      )}
    </section>
  );
}
