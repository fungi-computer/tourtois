import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Film, Image as ImageIcon, ImageOff, Music, Play } from "lucide-react";
import { ActionRow } from "@fungi.computer/caps/components/action-row";
import { Skeleton } from "@fungi.computer/caps/components/skeleton";
import { failureCause } from "@fungi.computer/agar/errors";
import type { GillResponse } from "@fungi.computer/gills";
import { playLength } from "@fungi.computer/gills/presentation";
import type { TeamWorkbenchHostHandle } from "@fungi.computer/nacre/workbench";

type Media = NonNullable<GillResponse["rows"][number]["media"]>;

// A full page of tiles must not ask one Computer for everything at once.
const readLimit = 3;
let reading = 0;
const waiting: (() => void)[] = [];
async function inTurn<T>(read: () => Promise<T>): Promise<T> {
  if (reading >= readLimit)
    await new Promise<void>((resolve) => waiting.push(resolve));
  else reading += 1;
  try {
    return await read();
  } finally {
    // Hand the slot to the next reader, or free it.
    const next = waiting.shift();
    if (next) next();
    else reading -= 1;
  }
}

/** Whether the element has ever been near the visible part of its scroller. */
function useSeen() {
  const element = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = element.current;
    if (!node || seen) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: "96px" },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [seen]);
  return { element, seen };
}

export type GillPictureSource = Readonly<{
  surfaceId: string;
  computerId: string | undefined;
  read: TeamWorkbenchHostHandle["readGillMedia"];
}>;

/** The square face of an image or video row: an image's small picture, else its
 * glyph. A picture that could not be read keeps a picture-off glyph that names
 * the cause. A video is never downloaded to draw a tile. */
function Picture({
  media,
  source,
  report,
  rowId,
  note,
  reasonId,
}: {
  media: Media;
  source: GillPictureSource;
  report: (cause: unknown) => void;
  rowId: string;
  /** Tells the widget why this row's picture is missing, or that it is not. */
  note: (rowId: string, why: string | null) => void;
  /** The id of the reason, when there is one, so the tile can be described. */
  reasonId: string;
}) {
  const { element, seen } = useSeen();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const reason = why === null ? null : `Couldn't read this picture: ${why}.`;
  const video = media.format === "fungi:video";
  const { path } = media;
  const { surfaceId, computerId, read } = source;
  const readable =
    !video &&
    path !== undefined &&
    computerId !== undefined &&
    read !== undefined;
  useEffect(() => {
    if (!seen || !readable) return;
    const abort = new AbortController();
    let made: string | undefined;
    const dropped = () => abort.signal.aborted;
    setFailed(false);
    void inTurn(async () => {
      if (dropped()) return;
      const blob = await read({ surfaceId, computerId, path }, abort.signal);
      if (dropped()) return;
      // Gone, too large or not an image: the glyph stands in for it.
      if (blob === null) {
        setFailed(true);
        return;
      }
      made = URL.createObjectURL(blob);
      setUrl(made);
    }).catch((cause: unknown) => {
      if (dropped()) return;
      // A picture is decoration: the widget says why, with no notice.
      const stated = failureCause(cause);
      setFailed(true);
      setWhy(stated);
      note(rowId, stated);
      report(cause);
    });
    return () => {
      abort.abort();
      if (made !== undefined) URL.revokeObjectURL(made);
      setUrl(null);
      setWhy(null);
      note(rowId, null);
    };
  }, [seen, readable, read, surfaceId, computerId, path, report, rowId, note]);
  const Glyph = video ? Film : ImageIcon;
  return (
    <span
      ref={element}
      className="tourtois-media-face"
      title={reason ?? undefined}
    >
      {url !== null && !failed ? (
        <img
          src={url}
          alt=""
          decoding="async"
          onError={() => {
            setFailed(true);
          }}
        />
      ) : readable && !failed ? (
        <Skeleton className="tourtois-skeleton-fill" />
      ) : reason !== null ? (
        <ImageOff id={reasonId} role="img" aria-label={reason} />
      ) : (
        <Glyph aria-hidden="true" />
      )}
      {video ? (
        <span className="tourtois-media-play">
          <Play aria-hidden="true" />
        </span>
      ) : null}
    </span>
  );
}

/** A widget whose rows have pictures: square tiles, with audio as short rows. */
export function MediaGill({
  label,
  rows,
  source,
  onOpen,
}: {
  label: string;
  rows: GillResponse["rows"];
  source: GillPictureSource;
  onOpen: (target: NonNullable<GillResponse["rows"][number]["open"]>) => void;
}) {
  const reasons = useId();
  // One line in the log for the widget, however many of its tiles fail.
  const reported = useRef(false);
  const { surfaceId } = source;
  const report = useCallback(
    (cause: unknown) => {
      if (reported.current) return;
      reported.current = true;
      console.error("Desktop Gill picture read failed", { surfaceId, cause });
    },
    [surfaceId],
  );
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const note = useCallback((rowId: string, why: string | null) => {
    setFailures((current) => {
      if ((current.get(rowId) ?? null) === why) return current;
      const next = new Map(current);
      if (why === null) next.delete(rowId);
      else next.set(rowId, why);
      return next;
    });
  }, []);
  // The widget says each cause once, however many pictures share it.
  const causes = new Map<string, number>();
  for (const why of failures.values())
    causes.set(why, (causes.get(why) ?? 0) + 1);
  const grid = (
    <ul className="tourtois-media-grid" aria-label={label}>
      {rows.map((row) => {
        const open = () => {
          if (row.open) onOpen(row.open);
        };
        const audio = row.media?.format === "fungi:audio";
        const length = row.media?.durationSeconds;
        const aside = [
          audio && length !== undefined ? playLength(length) : row.detail,
          row.status?.label,
        ]
          .filter(Boolean)
          .join(" · ");
        return row.media === undefined || audio ? (
          <li key={row.id} className="tourtois-media-line">
            <ActionRow
              className="px-sm"
              density="compact"
              label={
                <span className="flex min-w-0 items-center gap-sm">
                  {audio ? (
                    <Music aria-hidden="true" className="size-4 shrink-0" />
                  ) : null}
                  <span className="min-w-0 truncate">{row.title}</span>
                </span>
              }
              trailing={
                <span className="whitespace-nowrap text-xs text-(--stipe-fg-muted)">
                  {aside}
                </span>
              }
              aria-label={`Open: ${row.title}`}
              title={row.detail}
              disabled={!row.open}
              onClick={open}
            />
          </li>
        ) : (
          <li key={row.id}>
            <button
              type="button"
              className="tourtois-media-tile"
              aria-label={`Open: ${row.title}`}
              aria-describedby={`${reasons}-${row.id}`}
              title={row.title}
              disabled={!row.open}
              onClick={open}
            >
              <Picture
                media={row.media}
                source={source}
                report={report}
                rowId={row.id}
                note={note}
                reasonId={`${reasons}-${row.id}`}
              />
              <span className="tourtois-media-title">{row.title}</span>
              <span className="tourtois-media-detail">
                {[row.detail, row.status?.label].filter(Boolean).join(" · ")}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      {[...causes].map(([why, count]) => (
        <p key={why} className="tourtois-media-failure">
          {`Couldn't read ${String(count)} ${count === 1 ? "picture" : "pictures"}: ${why}.`}
        </p>
      ))}
      {grid}
    </>
  );
}
