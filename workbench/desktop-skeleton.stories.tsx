import type { StoryDefault } from "@ladle/react";
import {
  DesktopSkeleton,
  defaultLayoutSnapshot,
} from "../src/desktop/desktop-skeleton.js";
import type { LayoutSnapshot } from "../src/desktop/layout-snapshot.js";
import { LauncherGill } from "../src/desktop/launcher-gill.js";
import "./workbench.css";

export default { title: "Desktop/Loading" } satisfies StoryDefault;

/** The boxes a returning member's last desktop left behind. */
const remembered: LayoutSnapshot = {
  version: 1,
  columns: 4,
  tiles: [
    {
      id: "launcher",
      kind: "launcher",
      col: 0,
      w: 2,
      y: 0,
      height: 392,
      natural: 392,
      count: 7,
    },
    {
      id: "inbox",
      kind: "rows",
      col: 2,
      w: 2,
      y: 0,
      height: 392,
      natural: 280,
      count: 0,
    },
  ],
};

function Desktop({ snapshot }: { snapshot: LayoutSnapshot }) {
  return (
    <div className="tourtois-desktop" style={{ height: 640 }}>
      <DesktopSkeleton snapshot={snapshot} />
    </div>
  );
}

/** The owner read is in flight and this browser has the last desktop's boxes. */
export function F4Snapshot() {
  return <Desktop snapshot={remembered} />;
}
/** A fresh Team or browser: the canonical Launcher beside the Inbox. */
export function F4Default() {
  return <Desktop snapshot={defaultLayoutSnapshot(false)} />;
}
/** The Apps read is in flight; the Launcher card is real, its tiles are not. */
export function LauncherLoading() {
  return (
    <div style={{ width: 608 }}>
      <LauncherGill
        preferences={{ pinned: [], hidden: [] }}
        onEditLauncher={() => undefined}
        items={[]}
        loading
        onAllApps={() => undefined}
      />
    </div>
  );
}
