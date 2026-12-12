import { useLayoutEffect, useRef, useState } from "react";
import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import type { LayoutSnapshot, SnapshotTile } from "./layout-snapshot.js";

/** The Launcher's icon tiles; the real grid draws the same boxes. */
export function LauncherTilesSkeleton({ count }: { count: number }) {
  return (
    <ul
      aria-hidden="true"
      className="caps-app-grid tourtois-launcher-grid"
      data-size="lg"
    >
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          <div className="caps-app-grid-item">
            <span className="caps-app-grid-icon">
              <Skeleton className="tourtois-skeleton-fill" />
            </span>
            <span className="caps-app-grid-label">
              <Skeleton className="tourtois-skeleton-label" />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Inbox-style rows, one 32px bar each. */
export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div aria-hidden="true" className="tourtois-rows-skeleton">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="tourtois-row-skeleton">
          <Skeleton className="tourtois-skeleton-fill" />
        </div>
      ))}
    </div>
  );
}

const gap = 16;
const rowHeight = 280;
const defaultLauncherTiles = 5;

/**
 * The canonical default arrangement of a fresh Team: the Launcher beside the
 * Inbox on desktop, stacked on a phone.
 */
export function defaultLayoutSnapshot(phone: boolean): LayoutSnapshot {
  // The phone Launcher uses two compact rows. Match the slow desktop read story.
  const defaultLauncherHeight = phone ? 296 : 426;
  if (phone)
    return {
      version: 1,
      columns: 1,
      tiles: [
        {
          id: "launcher",
          kind: "launcher",
          col: 0,
          w: 1,
          y: 0,
          height: defaultLauncherHeight,
          natural: defaultLauncherHeight,
          count: defaultLauncherTiles,
        },
        {
          id: "inbox",
          kind: "rows",
          col: 0,
          w: 1,
          y: defaultLauncherHeight + gap,
          height: rowHeight,
          natural: rowHeight,
          count: 0,
        },
      ],
    };
  return {
    version: 1,
    columns: 4,
    tiles: [
      {
        id: "launcher",
        kind: "launcher",
        col: 0,
        w: 2,
        y: 0,
        height: defaultLauncherHeight,
        natural: defaultLauncherHeight,
        count: defaultLauncherTiles,
      },
      {
        id: "inbox",
        kind: "rows",
        col: 2,
        w: 2,
        y: 0,
        height: defaultLauncherHeight,
        natural: defaultLauncherHeight,
        count: 0,
      },
    ],
  };
}

function SkeletonTile({
  tile,
  left,
  width,
}: {
  tile: SnapshotTile;
  left: number;
  width: number;
}) {
  return (
    <div
      className="tourtois-desktop-tile"
      data-skeleton-tile={tile.id}
      style={{ left, top: tile.y, width, height: tile.height }}
    >
      <div className="tourtois-gill-skeleton">
        <div className="tourtois-gill-skeleton-header">
          <Skeleton className="tourtois-skeleton-title" />
        </div>
        {tile.kind === "launcher" ? (
          <LauncherTilesSkeleton count={tile.count} />
        ) : tile.kind === "rows" ? (
          <RowsSkeleton />
        ) : (
          <Skeleton className="tourtois-skeleton-fill" />
        )}
      </div>
    </div>
  );
}

/**
 * Where the desktop's tiles will land, drawn over the desktop while the owner
 * layout read is in flight. It floats above the flow so nothing under it moves
 * when it leaves; `leaving` fades it out over the real tiles.
 */
export function DesktopSkeleton({
  snapshot,
  leaving = false,
}: {
  snapshot: LayoutSnapshot;
  leaving?: boolean;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = stage.current;
    if (!node) return undefined;
    setWidth(node.clientWidth);
    const observer = new ResizeObserver(() => {
      setWidth(node.clientWidth);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  const column = (width - gap * (snapshot.columns - 1)) / snapshot.columns;
  const height = Math.max(
    0,
    ...snapshot.tiles.map((tile) => tile.y + tile.height),
  );
  return (
    <div
      aria-hidden="true"
      className="tourtois-desktop-skeleton"
      data-leaving={leaving ? "" : undefined}
      data-desktop-skeleton
    >
      <div
        ref={stage}
        className="tourtois-desktop-stage"
        style={{ height }}
        data-desktop-columns={snapshot.columns}
      >
        {width > 0
          ? snapshot.tiles.map((tile) => (
              <SkeletonTile
                key={tile.id}
                tile={tile}
                left={tile.col * (column + gap)}
                width={tile.w * column + (tile.w - 1) * gap}
              />
            ))
          : null}
      </div>
    </div>
  );
}
