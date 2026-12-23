import type { StoryDefault } from "@ladle/react";
import { useState } from "react";
import { Button } from "@fungi.computer/caps/components/button";
import { Sigil } from "@fungi.computer/sigils";
import type { AppGillDesktopSize } from "@fungi.computer/gills";
import {
  LauncherGill,
  LauncherPreferences,
} from "../src/desktop/launcher-gill.js";

export default { title: "Desktop/Launcher" } satisfies StoryDefault;
function Launcher({ size }: { size: AppGillDesktopSize }) {
  const [preferences, setPreferences] = useState<{
    pinned: string[];
    hidden: string[];
  }>({ pinned: [], hidden: [] });
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const items = ["Inkcap", "Grove", "Prints", "Shed"].map((label) => ({
    id: label,
    label,
    icon: <Sigil name="installApps" />,
    onSelect: () => {
      setSelected(label);
    },
  }));
  return (
    <>
      <LauncherGill
        preferences={preferences}
        onEditLauncher={() => {
          setEditing(true);
        }}
        items={items}
        size={size}
        onAllApps={() => {
          setSelected("All Apps dial");
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setEditing(!editing);
        }}
      >
        {editing ? "Done" : "Edit launcher"}
      </Button>
      {editing ? (
        <LauncherPreferences
          items={items}
          preferences={preferences}
          disabled={false}
          onPreference={(id, state) => {
            setPreferences((current) => ({
              pinned: [
                ...current.pinned.filter((value) => value !== id),
                ...(state === "Pinned" ? [id] : []),
              ],
              hidden: [
                ...current.hidden.filter((value) => value !== id),
                ...(state === "Hidden" ? [id] : []),
              ],
            }));
          }}
        />
      ) : null}
      {selected ? <p role="status">Host requested: {selected}</p> : null}
    </>
  );
}
export function Small() {
  return <Launcher size="S" />;
}
export function Medium() {
  return <Launcher size="M" />;
}
export function Large() {
  return <Launcher size="L" />;
}
export function Loading() {
  return (
    <LauncherGill
      preferences={{ pinned: [], hidden: [] }}
      onEditLauncher={() => undefined}
      items={[]}
      loading
      loadingCount={5}
      onAllApps={() => undefined}
    />
  );
}
export function Unavailable() {
  return (
    <LauncherGill
      preferences={{ pinned: [], hidden: [] }}
      onEditLauncher={() => undefined}
      items={[]}
      unavailable
      onRetry={() => undefined}
      onAllApps={() => undefined}
    />
  );
}
export function Empty() {
  return (
    <LauncherGill
      preferences={{ pinned: [], hidden: [] }}
      onEditLauncher={() => undefined}
      items={[]}
      onAllApps={() => undefined}
    />
  );
}

/** Pending starter App tiles, held here to inspect loading feedback. */
export function PreparingApps() {
  return (
    <div className="h-[36rem] max-w-3xl">
      <LauncherGill
        preferences={{ pinned: [], hidden: [] }}
        onEditLauncher={() => undefined}
        items={[
          {
            id: "hello",
            label: "Hello",
            icon: <Sigil name="installApps" />,
            onSelect: () => undefined,
          },
        ]}
        installing={[
          {
            installationId: "grove",
            displayName: "Grove",
            state: "installing",
          },
        ]}
        onAllApps={() => undefined}
      />
    </div>
  );
}
