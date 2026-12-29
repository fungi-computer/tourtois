import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { Sigil } from "@fungi.computer/sigils";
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
/** A new Team's Launcher: its default Apps and All Apps. */
const defaultLauncherTiles = 8;

/**
 * The canonical default arrangement of a fresh Team: the Launcher beside the
 * Inbox on desktop, stacked on a phone.
 */
export function defaultLayoutSnapshot(phone: boolean): LayoutSnapshot {
  // Two rows of keys on a desktop, three compact ones on a phone.
  const defaultLauncherHeight = phone ? 321 : 304;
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

/** Where one tile sits in its stage: the real grid's columns and gap. */
function tilePlacement(tile: SnapshotTile, columns: number) {
  return {
    left: `calc(${String((tile.col / columns) * 100)}% + ${String((tile.col * gap) / columns)}px)`,
    top: `${String(tile.y)}px`,
    width: `calc(${String((tile.w / columns) * 100)}% - ${String(gap * (1 - tile.w / columns))}px)`,
    height: `${String(tile.height)}px`,
  };
}

/** How tall the stage is: its lowest tile's bottom edge. */
function stageHeight(snapshot: LayoutSnapshot): string {
  const height = Math.max(
    0,
    ...snapshot.tiles.map((tile) => tile.y + tile.height),
  );
  return `${String(height)}px`;
}

/**
 * `snapshot`'s placement as CSS rules under `scope`, for a skeleton rendered
 * with `placement="sheet"`: a static document then carries no style
 * attributes, so its policy can refuse them.
 */
export function skeletonPlacementStyles(
  snapshot: LayoutSnapshot,
  scope: string,
): string {
  const stage = `${scope} [data-desktop-columns="${String(snapshot.columns)}"]`;
  return [
    `${stage}{height:${stageHeight(snapshot)}}`,
    ...snapshot.tiles.map((tile) => {
      const { left, top, width, height } = tilePlacement(
        tile,
        snapshot.columns,
      );
      return `${stage} [data-skeleton-tile="${tile.id}"]{left:${left};top:${top};width:${width};height:${height}}`;
    }),
  ].join("");
}

function SkeletonTile({
  tile,
  placement,
}: {
  tile: SnapshotTile;
  placement: ReturnType<typeof tilePlacement> | undefined;
}) {
  return (
    <div
      className="tourtois-desktop-tile"
      data-skeleton-tile={tile.id}
      style={placement}
    >
      <GillSkeleton kind={tile.kind} count={tile.count} />
    </div>
  );
}

/** One widget's card before its App has answered, in the shape of its kind. */
function GillSkeleton({
  kind,
  count = 0,
}: {
  kind: SnapshotTile["kind"];
  count?: number;
}) {
  return (
    <div
      className="tourtois-gill-skeleton"
      data-headerless={kind === "launcher" ? "" : undefined}
    >
      {kind === "launcher" ? null : (
        <div className="tourtois-gill-skeleton-header">
          <Skeleton className="tourtois-skeleton-title" />
        </div>
      )}
      {kind === "launcher" ? (
        <LauncherTilesSkeleton count={count} />
      ) : kind === "rows" ? (
        <RowsSkeleton />
      ) : (
        <Skeleton className="tourtois-skeleton-fill" />
      )}
    </div>
  );
}

/**
 * The Inbox's card while its App is not here yet, under the heading the real
 * widget takes. The words are plain text: a first launch already announces
 * its wait for Grove.
 */
export function AwaitedInbox({ installed }: { installed: boolean }) {
  return (
    <div className="tourtois-gill-skeleton">
      <div className="tourtois-gill-skeleton-header">
        <span className="tourtois-awaited-title">
          <Sigil name="chat" />
          Grove inbox
        </span>
      </div>
      <p className="tourtois-awaited-words">
        {installed ? "Opening your inbox…" : "Installing Grove…"}
      </p>
      <RowsSkeleton />
    </div>
  );
}

/**
 * Where the desktop's tiles will land, drawn over the desktop while the owner
 * layout read is in flight. It floats above the flow so nothing under it moves
 * when it leaves; `leaving` fades it out over the real tiles. `placement`
 * "sheet" leaves positions to `skeletonPlacementStyles`.
 */
export function DesktopSkeleton({
  snapshot,
  leaving = false,
  placement = "inline",
}: {
  snapshot: LayoutSnapshot;
  leaving?: boolean;
  placement?: "inline" | "sheet";
}) {
  const inline = placement === "inline";
  return (
    <div
      aria-hidden="true"
      className="tourtois-desktop-skeleton"
      data-leaving={leaving ? "" : undefined}
      data-desktop-skeleton
    >
      <div
        className="tourtois-desktop-stage"
        style={inline ? { height: stageHeight(snapshot) } : undefined}
        data-desktop-columns={snapshot.columns}
      >
        {snapshot.tiles.map((tile) => (
          <SkeletonTile
            key={tile.id}
            tile={tile}
            placement={
              inline ? tilePlacement(tile, snapshot.columns) : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}
