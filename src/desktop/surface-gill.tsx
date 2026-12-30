import { tileCovered } from "./tile-cover.js";
import { useEffect, useRef, useState } from "react";
import type { AppGillDesktopSize } from "@fungi.computer/gills";
import { ResultState } from "@fungi.computer/caps/blocks/result-state";
import { Button } from "@fungi.computer/caps/components/button";
import { Card } from "@fungi.computer/caps/components/card";
import type { AppStatusAction, AppStatusItem } from "@fungi.computer/agar";

/** The placed surface tile whose App frame the host mounts. */
export type SurfaceTarget = Readonly<{
  itemId: string;
  surfaceId: string;
  gillId: string;
  /**
   * The chat is collapsed as it mounts, so the frame starts hidden and never
   * counts as seen before the host's first visibility report. Read once, at
   * mount: toggling it later hides the frame, it does not remount it.
   */
  hidden?: boolean | undefined;
}>;
/** How often a tile checks whether a window hides it completely. */
const coverWatchMs = 500;

/** A live App frame in a tile; disposing it releases the frame. */
export type SurfaceHandle = Readonly<{
  dispose: () => void | Promise<void>;
  /** Deliver a use of one of the status items the frame declared. */
  activateStatus?: (action: AppStatusAction) => boolean | Promise<boolean>;
  /** Tell the frame whether it can be seen; a collapsed chat is hidden. */
  setVisibility?: (visibility: "hidden" | "visible") => void | Promise<void>;
  /** Ask the App whether its frame may go, so it can save what was typed. */
  requestLeave?: () => boolean | Promise<boolean>;
}>;
/** What the frame tells the shell beyond use: its status items. */
export type SurfaceEvents = Readonly<{
  onStatusItems?: (items: readonly AppStatusItem[]) => void;
  /** The live frame, or `null` once it is released. */
  onHandle?: (handle: SurfaceHandle | null) => void;
}>;
/**
 * Mount the App's own frame inside `container`, with the same authority as its
 * window. Abort only while the mount is pending; afterwards call `dispose`.
 */
export type SurfaceMount = (
  container: HTMLElement,
  target: SurfaceTarget,
  signal: AbortSignal,
  /**
   * Called when the person uses the App inside the frame. The frame is
   * sandboxed, so its clicks and keys never reach this document; the App's own
   * focus report is the signal to forward.
   */
  onUse: () => void,
  events?: SurfaceEvents,
) => Promise<SurfaceHandle>;

/**
 * A surface Gill: the App renders itself, its own header included, in a plain
 * card, so the host adds no second title bar. While arranging, a shield covers
 * the frame so a drag over it never reaches the App's document.
 */
export function SurfaceGill({
  title,
  appName,
  size,
  target,
  releaseId,
  authorityVersion,
  mount,
  editing,
  events,
  paused = false,
  windowsOver = false,
}: {
  title: string;
  appName: string;
  size: AppGillDesktopSize;
  target: SurfaceTarget;
  /**
   * The App Release the Team's directory names now. An unused or failed widget
   * moves to it at once; a widget the person has used offers an Update row
   * instead, so what they typed or scrolled is never thrown away.
   */
  releaseId: string | null;
  authorityVersion?: number;
  mount: SurfaceMount;
  editing: boolean;
  events?: SurfaceEvents;
  /** The desktop is covered by windows: the tile cannot be seen. */
  paused?: boolean | undefined;
  /**
   * Floating windows are open over the desktop. The tile is watched for a
   * window that hides it completely, which counts as covering it.
   */
  windowsOver?: boolean | undefined;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const latest = useRef(mount);
  latest.current = mount;
  const latestEvents = useRef(events);
  latestEvents.current = events;
  const latestTarget = useRef(target);
  latestTarget.current = target;
  // The live frame, so a covered tile can be told it is hidden.
  const live = useRef<SurfaceHandle | null>(null);
  const [covered, setCovered] = useState(false);
  // A tile the desktop covers or a window hides completely cannot be seen.
  const hiddenTile = paused || covered;
  const latestHidden = useRef(hiddenTile);
  latestHidden.current = hiddenTile;
  useEffect(() => {
    void live.current?.setVisibility?.(hiddenTile ? "hidden" : "visible");
  }, [hiddenTile]);
  // The tile's card, found after every render so a tile that renders late is
  // watched as soon as it exists, not only when windows open or close.
  const [card, setCard] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setCard(
      slot.current?.closest<HTMLElement>(".tourtois-surface-card") ?? null,
    );
  });
  useEffect(() => {
    if (!windowsOver || !card) {
      setCovered(false);
      return;
    }
    const watch = () => {
      setCovered(tileCovered(card));
    };
    watch();
    const timer = setInterval(watch, coverWatchMs);
    return () => {
      clearInterval(timer);
    };
  }, [windowsOver, card]);
  const [failed, setFailed] = useState(false);
  // Why the frame did not open, in the host's own words.
  const [cause, setCause] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { itemId, surfaceId, gillId } = target;
  // The release the live frame was mounted with. A newer one swaps in at once
  // only when that loses nothing: the widget failed, or the person never used
  // it. Otherwise it waits for the person's own Update, as App windows do, for
  // a draft or a half-filled form stays in the frame whatever has focus.
  const selection = JSON.stringify([releaseId, authorityVersion]);
  const [mountedRelease, setMountedRelease] = useState(selection);
  const [touched, setTouched] = useState(false);
  const newer = selection !== mountedRelease;
  useEffect(() => {
    if (newer && (failed || !touched)) setMountedRelease(selection);
  }, [newer, failed, touched, selection]);
  useEffect(() => {
    // A click or key inside the sandboxed frame never reaches this document,
    // but it moves focus into the frame: the window blurs and the frame becomes
    // the active element. Look one task later, once focus has settled.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onBlur = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const node = slot.current;
        if (node?.contains(document.activeElement)) setTouched(true);
      }, 0);
    };
    window.addEventListener("blur", onBlur);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  useEffect(() => {
    const node = slot.current;
    if (!node) return;
    setFailed(false);
    setCause(null);
    setTouched(false);
    const abort = new AbortController();
    let handle: SurfaceHandle | undefined;
    // This mount's reports end with it: a report still in flight from a
    // released frame must not bring its status back.
    let released = false;
    // The frame launched hidden, so its first report from the host must be one.
    const launchedHidden =
      latestTarget.current.hidden === true || latestHidden.current;
    const settleVisibility = async (
      mounted: SurfaceHandle,
      wasHidden: boolean,
    ) => {
      const hiddenNow = () =>
        latestTarget.current.hidden === true || latestHidden.current;
      if (hiddenNow()) await mounted.setVisibility?.("hidden");
      else if (wasHidden) {
        // Shown before the mount finished: tell the frame it was hidden, then
        // shown, so what it holds back while hidden is released. It collapsed or
        // was covered meanwhile? Then it stays hidden: send what is true now.
        await mounted.setVisibility?.("hidden");
        if (!hiddenNow()) await mounted.setVisibility?.("visible");
      }
    };
    latest
      .current(
        node,
        {
          itemId,
          surfaceId,
          gillId,
          hidden: latestTarget.current.hidden === true || latestHidden.current,
        },
        abort.signal,
        () => {
          setTouched(true);
        },
        {
          onStatusItems: (items) => {
            if (!released) latestEvents.current?.onStatusItems?.(items);
          },
        },
      )
      .then(
        (mounted) => {
          handle = mounted;
          if (abort.signal.aborted) void release(mounted);
          else {
            live.current = mounted;
            void settleVisibility(mounted, launchedHidden);
            latestEvents.current?.onHandle?.(mounted);
          }
        },
        (cause: unknown) => {
          if (abort.signal.aborted) return;
          console.error("Surface Gill could not be mounted", cause);
          latestEvents.current?.onHandle?.(null);
          setCause(cause instanceof Error ? cause.message : null);
          setFailed(true);
        },
      );
    return () => {
      released = true;
      live.current = null;
      if (handle) {
        latestEvents.current?.onHandle?.(null);
        void release(handle);
      } else abort.abort();
      handle = undefined;
    };
  }, [itemId, surfaceId, gillId, mountedRelease, attempt]);
  return (
    <Card
      aria-label={`${title}, ${appName}`}
      className="tourtois-surface-card"
      data-gill-size={size}
      role="region"
    >
      <div className="tourtois-surface-body">
        <div ref={slot} className="tourtois-surface-frame" />
        {failed ? (
          <div className="tourtois-surface-failure">
            <ResultState
              tone="failed"
              headingLevel={3}
              title="This widget could not open"
              description={
                cause === null || cause === ""
                  ? `${appName} didn't start in its tile.`
                  : `${appName} didn't start in its tile: ${cause}`
              }
              actions={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAttempt((count) => count + 1);
                  }}
                >
                  Try again
                </Button>
              }
            />
          </div>
        ) : null}
        {newer && !failed ? (
          <div className="tourtois-surface-update" role="status">
            <span>A newer version is ready.</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const frame = live.current;
                void Promise.resolve(frame?.requestLeave?.() ?? true)
                  .catch((cause: unknown) => {
                    console.error("Surface Gill could not be asked", cause);
                    // An App that cannot answer has nothing it can still save.
                    return true;
                  })
                  .then((mayGo) => {
                    if (mayGo && live.current === frame)
                      setMountedRelease(selection);
                  });
              }}
            >
              Update
            </Button>
          </div>
        ) : null}
        {editing ? (
          <div data-surface-shield="" className="tourtois-surface-shield" />
        ) : null}
      </div>
    </Card>
  );
}

async function release(handle: SurfaceHandle): Promise<void> {
  try {
    await handle.dispose();
  } catch (cause) {
    console.error("Surface Gill could not be released", cause);
  }
}
