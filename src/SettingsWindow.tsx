import { useMemo, useRef, useState } from "react";
import { Settings2 } from "lucide-react";
import {
  WindowActions,
  WindowFrame,
  WindowHeader,
  type WindowHeaderProps,
} from "@fungi.computer/caps/components/window";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import {
  SettingsPages,
  type SettingsHeader,
  type SettingsPagesHandle,
  type SettingsPagesProps,
} from "./SettingsPages.js";
import type { SettingsLocation } from "./settings-routes.js";
import { offeredSettings } from "./settings-sections.js";

const noHeader: SettingsHeader = { title: undefined, back: undefined };

/** The Settings pages in a dialog, for a host without a Settings App. */
export function SettingsWindow({
  location: requestedLocation,
  sections: ceiling,
  onClosed,
  restoreFocus,
  ports,
  ...pages
}: Omit<SettingsPagesProps, "location" | "sections" | "onHeader"> & {
  location: SettingsLocation | null;
  /** The host's navigation ceiling; a section also needs its port. */
  sections?: readonly SettingsLocation["category"][] | undefined;
  onClosed: () => void;
  restoreFocus: boolean;
}) {
  const sections = useMemo(
    () => offeredSettings(ceiling, ports),
    [ceiling, ports],
  );
  const location =
    requestedLocation !== null && sections.includes(requestedLocation.category)
      ? requestedLocation
      : null;
  const [header, setHeader] = useState(noHeader);
  const handle = useRef<SettingsPagesHandle>(null);
  const surface = useRef<HTMLDivElement>(null);
  // The closing dialog keeps its last page until it is gone.
  const [shown, setShown] = useState(location);
  if (location !== null && location !== shown) setShown(location);
  const props: WindowHeaderProps = {
    title: "Settings",
    icon: <Settings2 size={16} />,
    actions: (
      <WindowActions
        title="Settings"
        onClose={() => handle.current?.requestClose()}
      />
    ),
  };
  if (header.title !== undefined) props.subtitle = header.title;
  if (header.back !== undefined)
    props.back = {
      label: header.back,
      onBack: () => handle.current?.goBack(),
    };
  return (
    <Dialog
      open={location !== null}
      onOpenChangeComplete={(open) => {
        if (open) return;
        setShown(null);
        onClosed();
      }}
      onOpenChange={(open) => {
        if (!open) handle.current?.requestClose();
      }}
    >
      <DialogContent
        finalFocus={restoreFocus}
        // Focus opens on the pages, not on a control, so no ring shows unasked.
        initialFocus={() =>
          surface.current?.querySelector<HTMLElement>(
            ".tourtois-settings-layout",
          ) ?? true
        }
        render={<WindowFrame floating active />}
        keepMounted={false}
        className="tourtois-settings-dialog"
      >
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">
          What your Apps, Computers and desktop may do.
        </DialogDescription>
        <WindowHeader {...props} />
        <div ref={surface} className="tourtois-settings-surface">
          {shown === null ? null : (
            <SettingsPages
              {...pages}
              ref={handle}
              location={shown}
              sections={sections}
              ports={ports}
              onHeader={setHeader}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
