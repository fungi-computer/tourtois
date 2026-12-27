import type { AppBarItem } from "@fungi.computer/caps/blocks/app-bar";
import { Badge } from "@fungi.computer/caps/components/badge";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  decodeDeclaredGillResponse,
  type GillResponse,
} from "@fungi.computer/gills";
import type { TeamWorkbenchHostHandle } from "@fungi.computer/nacre/workbench";
import type {
  AppDeclaredRowGill,
  AppGillDesktopSize,
} from "@fungi.computer/gills";
type RowV1 = GillResponse["rows"][number];
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { ActionRow } from "@fungi.computer/caps/components/action-row";
import { Button } from "@fungi.computer/caps/components/button";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Status } from "@fungi.computer/caps/components/status";
import { RowsSkeleton } from "./desktop-skeleton.js";
import { useShowAfter } from "@fungi.computer/caps/lib/show-after";
import { FailureLine } from "@fungi.computer/caps/components/failure-line";
import { failureMessage } from "@fungi.computer/agar/errors";
import { GillFrame } from "./gill-frame.js";
import { MediaGill } from "./media-gill.js";

export type DesktopGillTransport = Pick<
  TeamWorkbenchHostHandle,
  "requestGill" | "watchGillChanges" | "readGillMedia"
>;
function detail(row: RowV1): ReactNode {
  return row.tone === "error" && row.detail ? (
    <Badge size="sm" variant="quiet" tone="error">
      {row.detail}
    </Badge>
  ) : (
    row.detail
  );
}
function rowLabel(row: RowV1): ReactNode {
  const tones = {
    attention: "info",
    running: "info",
    error: "error",
    settled: "success",
    muted: "neutral",
  } as const;
  return (
    <span className="flex min-w-0 items-center gap-sm">
      <Status
        glyph="dot"
        size="compact"
        aria-hidden="true"
        className={row.status || row.tone ? "shrink-0" : "invisible shrink-0"}
        tone={row.status?.tone ?? (row.tone ? tones[row.tone] : "neutral")}
      />
      {row.tone === "attention" ? (
        <strong className="min-w-0 truncate font-semibold">{row.title}</strong>
      ) : (
        <span className="min-w-0 truncate font-normal">{row.title}</span>
      )}
    </span>
  );
}
function rowStatus(row: RowV1): ReactNode {
  return row.status ? (
    <span className="whitespace-nowrap text-xs text-(--stipe-fg-muted)">
      {row.status.label}
    </span>
  ) : null;
}
/** Three 32px row bars while the first read is in flight; they fade in only if it is slow. */
function RowsLoading() {
  const shown = useShowAfter(true);
  return (
    <div
      aria-hidden="true"
      className="tourtois-launcher-skeleton-reserve"
      data-hidden={shown ? undefined : ""}
    >
      <RowsSkeleton />
    </div>
  );
}

/**
 * The same object for as long as the value stays equal. The desktop's App
 * directory is re-read often and hands every read fresh copies; a read that
 * restarted on each copy would be dropped before it answered, and the Gill
 * would stay on Loading.
 */
function useEqual<T>(value: T): T {
  const kept = useRef(value);
  if (JSON.stringify(kept.current) !== JSON.stringify(value))
    kept.current = value;
  return kept.current;
}

/** The host admits reads; opening a row navigates inside its App. */
export function RowGill({
  surfaceId,
  appHeader,
  declaration: declared,
  params: placed,
  size,
  paused,
  transport,
  onOpen,
  onConfigure,
  launch,
  editHandle,
  onContentHeight,
}: {
  surfaceId: string;
  appHeader: Readonly<{ name: string; icon: ReactNode }>;
  declaration: AppDeclaredRowGill;
  params?: Readonly<Record<string, string>> | undefined;
  size: AppGillDesktopSize;
  paused: boolean;
  transport: DesktopGillTransport;
  onOpen: (target: NonNullable<GillResponse["rows"][number]["open"]>) => void;
  onConfigure?: (() => void) | undefined;
  launch?: Pick<AppBarItem, "label" | "onSelect"> | undefined;
  onContentHeight?: ((height: number) => void) | undefined;
  editHandle?: ReactNode;
}) {
  const declaration = useEqual(declared);
  const params = useEqual(placed);
  const [response, setResponse] = useState<GillResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pages, setPages] = useState<readonly (string | undefined)[]>([
    undefined,
  ]);
  const after = pages[pages.length - 1];
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (paused) return;
    let closed = false;
    const retired = () => closed;
    let stop: (() => Promise<void>) | undefined;
    let loading: Promise<void> | undefined;
    let dirty = false;
    let permanentlyUnavailable = false;
    const refresh = (): Promise<void> => {
      if (permanentlyUnavailable || retired()) return Promise.resolve();
      dirty = true;
      if (loading) return loading;
      loading = (async () => {
        while (dirty && !retired() && !permanentlyUnavailable) {
          dirty = false;
          const reply = await transport.requestGill({
            surfaceId,
            viewId: declaration.id,
            params,
            after,
          });
          if ("options" in reply)
            throw new Error("Expected Gill rows, received options");
          const next = decodeDeclaredGillResponse(reply, declaration);
          if (retired()) return;
          setResponse(next);
          setError(null);
          if (
            next.state === "error" &&
            next.reason === "exec_isolation_required"
          ) {
            permanentlyUnavailable = true;
            const close = stop;
            stop = undefined;
            await close?.().catch((cause: unknown) => {
              console.error("Desktop Gill observation close failed", {
                surfaceId,
                viewId: declaration.id,
                cause,
              });
            });
          }
        }
      })()
        .catch((cause: unknown) => {
          console.error("Desktop Gill read failed", {
            surfaceId,
            viewId: declaration.id,
            cause,
          });
          if (!retired())
            setError(
              failureMessage("This widget could not be refreshed", cause),
            );
        })
        .finally(() => {
          loading = undefined;
        });
      return loading;
    };
    void (async () => {
      const watch = await transport.watchGillChanges(
        { surfaceId, viewId: declaration.id },
        refresh,
      );
      if (retired()) {
        await watch.close();
        return;
      }
      stop = () => watch.close();
      await refresh();
    })().catch((cause: unknown) => {
      console.error("Desktop Gill observation failed", {
        surfaceId,
        viewId: declaration.id,
        cause,
      });
      if (!retired())
        setError(failureMessage("This widget is unavailable", cause));
    });
    return () => {
      closed = true;
      void stop?.().catch((cause: unknown) => {
        console.error("Desktop Gill observation close failed", {
          surfaceId,
          viewId: declaration.id,
          cause,
        });
      });
    };
  }, [after, declaration, params, paused, retry, surfaceId, transport]);
  const recovery = response?.state === "error" ? response.recovery : undefined;
  const recoveryParam =
    recovery?.kind === "configure"
      ? declaration.params?.find((param) => param.key === recovery.param)
      : undefined;
  const opensApp =
    recovery?.kind === "open" ||
    (recovery === undefined &&
      response?.state === "error" &&
      response.reason === "exec_isolation_required");
  return (
    <GillFrame
      title={response?.title ?? declaration.title}
      appHeader={appHeader}
      size={size}
      onContentHeight={onContentHeight}
      editHandle={editHandle}
    >
      {error ? (
        <FailureLine
          role="alert"
          message={error}
          onRetry={() => {
            setRetry((value) => value + 1);
          }}
        />
      ) : null}
      {!response && !error && !paused ? <RowsLoading /> : null}
      {!error && response?.state === "error" ? (
        <div>
          <FailureLine
            role="alert"
            message={
              response.reason === "exec_isolation_required" && launch
                ? `${response.title} isn't available on this preview. Open ${launch.label}.`
                : response.error
            }
            {...(!recovery && !opensApp
              ? {
                  onRetry: () => {
                    setRetry((value) => value + 1);
                  },
                }
              : {})}
          />
          {recoveryParam && onConfigure ? (
            <Button size="sm" variant="primary" onClick={onConfigure}>
              Choose {recoveryParam.label}
            </Button>
          ) : null}
          {opensApp && launch ? (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                launch.onSelect();
              }}
            >
              Open {launch.label}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!error && response?.state === "empty" ? (
        <EmptyState
          variant="quiet"
          title={response.emptyText ?? "Nothing here yet."}
          description={null}
          actions={
            launch &&
            (response.action?.kind === "open" ||
              response.emptyText === undefined) ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  launch.onSelect();
                }}
              >
                Open {launch.label}
              </Button>
            ) : null
          }
        />
      ) : null}
      {response?.state === "full" &&
      response.rows.some((row) => row.media !== undefined) ? (
        <MediaGill
          label={`${response.title} rows`}
          rows={response.rows}
          source={{
            surfaceId,
            computerId:
              params?.[
                declaration.params?.find((param) => param.kind === "computer")
                  ?.key ?? ""
              ],
            read: transport.readGillMedia,
          }}
          onOpen={onOpen}
        />
      ) : response?.state === "full" ? (
        <DataList aria-label={`${response.title} rows`}>
          {response.rows.map((row) => {
            const Row = row.open ? "li" : DataRow;
            return (
              <Row key={row.id} className="p-0">
                {row.open ? (
                  <ActionRow
                    className="px-sm"
                    density="compact"
                    label={rowLabel(row)}
                    description={detail(row)}
                    trailing={rowStatus(row)}
                    aria-label={`Open: ${row.title}`}
                    onClick={() => {
                      if (row.open) onOpen(row.open);
                    }}
                  />
                ) : (
                  <>
                    <div className="flex min-w-0 items-center justify-between gap-sm">
                      {rowLabel(row)}
                      {row.detail ? (
                        <small className="truncate text-xs text-(--stipe-fg-muted)">
                          {detail(row)}
                        </small>
                      ) : null}
                    </div>
                    {rowStatus(row)}
                  </>
                )}
              </Row>
            );
          })}
        </DataList>
      ) : null}
      {pages.length > 1 ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={paused}
          onClick={() => {
            setPages((current) => current.slice(0, -1));
          }}
        >
          Previous page
        </Button>
      ) : null}
      {response && response.state !== "error" && response.next !== undefined ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={paused}
          onClick={() => {
            setPages((current) => [...current, response.next]);
          }}
        >
          Next page
        </Button>
      ) : null}
    </GillFrame>
  );
}
