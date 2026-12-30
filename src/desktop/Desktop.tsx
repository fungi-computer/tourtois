import type { AppOpenInput } from "@fungi.computer/agar/apps";
import { AppError, failureMessage } from "@fungi.computer/agar/errors";
import { failureNotice } from "@fungi.computer/agar/notices";
import { clearDesktopNotice, recordDesktopNotice } from "../desktop-notices.js";
import { GillParamPicker } from "./gill-param-picker.js";
import type { DesktopGill } from "../desktop-layout.js";
import type {
  DesktopMethods,
  DesktopMutation,
  DesktopSnapshot,
} from "../desktop-api.js";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { arrangeBento, useMaosaicoBento } from "@fungi.computer/maosaico";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { AppBarItem } from "@fungi.computer/caps/blocks/app-bar";
import type { AppGridItem } from "@fungi.computer/caps/blocks/launcher-grid";
import { Alert } from "@fungi.computer/caps/components/alert";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@fungi.computer/caps/components/dialog";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { AppWindow, GripVertical, LayoutGrid, Trash2 } from "lucide-react";
import { shellCommandKeys } from "../shell-commands.js";
import { WORKBENCH_NOTICES } from "../app-toast.js";
import { toast } from "@fungi.computer/caps/components/toaster";
import { Badge } from "@fungi.computer/caps/components/badge";
import { Sigil } from "@fungi.computer/sigils";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import { DeclaredAppIcon } from "../app-icon.js";
import {
  createDesktopLayoutClient,
  type DesktopLayoutClient,
} from "../desktop-client.js";
import {
  availableDesktopLayout,
  awaitsInbox,
  desktopPlacements,
  inboxPlacement,
  desktopBentoIntent,
} from "../desktop-layout.js";
import { ArrangeToolbar } from "./arrange-toolbar.js";
import type { InstallingApp } from "@fungi.computer/nacre/workbench-directory";
import { LauncherGill, LauncherPreferences } from "./launcher-gill.js";
import type { WidgetChoice } from "./widget-picker.js";
import { RowGill, type DesktopGillTransport } from "./row-gill.js";
import { SurfaceGill, type SurfaceMount } from "./surface-gill.js";
import {
  DesktopSkeleton,
  AwaitedInbox,
  defaultLayoutSnapshot,
} from "./desktop-skeleton.js";
import {
  readLayoutSnapshot,
  writeLayoutSnapshot,
  type LayoutSnapshot,
  type SnapshotTile,
} from "./layout-snapshot.js";
import { FADE_MS } from "@fungi.computer/caps/lib/show-after";

export type DesktopProps = {
  phone: boolean;
  apps: WorkbenchDirectory["apps"];
  launcherItems: readonly AppBarItem[];
  needsUpdate: NonNullable<WorkbenchDirectory["needsUpdate"]>;
  /** Open one App's Settings, or the App list for one that can't be named. */
  onAppSettings: (app: WorkbenchDirectory["apps"][number] | null) => void;
  storage: AppStorage;
  methods: DesktopMethods;
  /** The desktop when the host says that none was ever saved, or null. */
  unsaved?: (() => Promise<DesktopSnapshot | null>) | undefined;
  transport: DesktopGillTransport;
  paused: boolean;
  /** Floating windows are open over the desktop, which may hide a tile. */
  windowsOver?: boolean | undefined;
  loading: boolean;
  unavailable: boolean;
  directoryError?: unknown;
  onRetryApps: () => void;
  onAllApps: () => void;
  /** Starter Apps a trial is still setting up, or could not set up. */
  installing?: readonly InstallingApp[] | undefined;
  /** The App that brings the Inbox, or null while no App here does. */
  inboxSurfaceId?: string | null | undefined;
  onRetryInstall?: ((installationId: string) => Promise<void>) | undefined;
  onOpen: (target: AppOpenInput) => void;
  /** Mount an App's own frame in a surface tile; the host owns its authority. */
  mountSurface: SurfaceMount;
  computersForGill?:
    | ((surfaceId: string) => readonly { computerId: string; name: string }[])
    | undefined;
  onOwner?: (owner: DesktopLayoutClient | null) => void;
  /** The Layout menu opens one editor at a time; the Workbench owns that choice. */
  editor: "arrange" | "launcher" | null;
  onEditorChange: (editor: "arrange" | "launcher" | null) => void;
  /** Names the stored tile boxes the next load draws its skeleton from. */
  snapshotScope?: string | undefined;
};
const gap = 16;
const rowHeight = 280;

/** The App owns one canonical four-column layout, never breakpoint storage. */
export function Desktop(props: DesktopProps) {
  const [owner, setOwner] = useState<DesktopLayoutClient | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let retired = false;
    let current: DesktopLayoutClient | undefined;
    setOwner(null);
    void createDesktopLayoutClient({
      storage: props.storage,
      methods: props.methods,
      unsaved: props.unsaved,
    })
      .then((next) => {
        if (retired) {
          next.close();
          return;
        }
        current = next;
        performance.mark("boot:owner-layout");
        setError(null);
        setOwner(next);
        props.onOwner?.(next);
      })
      .catch((cause: unknown) => {
        console.error("Desktop arrangement read failed", cause);
        if (!retired)
          setError(failureMessage("Your desktop could not be loaded", cause));
      });
    return () => {
      retired = true;
      props.onOwner?.(null);
      current?.close();
    };
  }, [props.methods, props.storage, props.unsaved, props.onOwner, retry]);
  // The backend resolves the desktop against its own App catalog. One owner
  // lives across directory polls; only a changed App set re-reads it. The
  // owner can arrive before the directory's first read, which is no change.
  const catalog = JSON.stringify(
    props.apps.map((app) => [
      app.surfaceId,
      app.releaseId,
      app.authorityVersion,
      app.availability,
    ]),
  );
  const readCatalog = useRef<string | null>(null);
  const appsLoading = props.loading;
  useEffect(() => {
    if (owner === null || appsLoading) return;
    if (readCatalog.current !== null && readCatalog.current !== catalog)
      owner.invalidate();
    readCatalog.current = catalog;
  }, [owner, catalog, appsLoading]);
  // Continue the document's skeleton immediately through the owner read;
  // delaying it would expose an empty desktop at the shell handoff.
  const pending = owner === null && error === null;
  const skeletonShown = pending;
  const [skeletonMounted, setSkeletonMounted] = useState(false);
  useEffect(() => {
    if (skeletonShown) {
      setSkeletonMounted(true);
      return;
    }
    if (!skeletonMounted) return;
    const timer = window.setTimeout(() => {
      setSkeletonMounted(false);
    }, FADE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [skeletonMounted, skeletonShown]);
  const columns = props.phone ? 1 : 4;
  const stored = useMemo(
    () =>
      props.snapshotScope === undefined
        ? null
        : readLayoutSnapshot(props.snapshotScope),
    [props.snapshotScope],
  );
  const known = stored?.columns === columns ? stored : null;
  const skeleton = useMemo(
    () => known ?? defaultLayoutSnapshot(props.phone),
    [known, props.phone],
  );
  return (
    <div className="tourtois-desktop" data-desktop-bento>
      {!error && (skeletonShown || skeletonMounted) ? (
        <DesktopSkeleton snapshot={skeleton} leaving={!skeletonShown} />
      ) : null}
      {error ? (
        <Alert
          tone="error"
          description={error}
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRetry((value) => value + 1);
              }}
            >
              Retry
            </Button>
          }
        />
      ) : null}
      {owner ? <ArrangedDesktop {...props} owner={owner} seed={known} /> : null}
    </div>
  );
}

/** One plain line per refusal; the raw code goes to the console only. */
function refusalMessage(code: string): string {
  switch (code) {
    case "conflict":
      return "The desktop changed elsewhere. Try your change again.";
    case "too_large":
      return "This desktop arrangement is too large to save. Remove some widgets or Launcher preferences and try again.";
    case "quota_exceeded":
      return "The App's storage quota is full. Free some storage before saving again.";
    default:
      return "Couldn't save that change. Try again.";
  }
}

/** The key of the desktop's refresh notice: one row, updated and resolved in place. */
const REFRESH_NOTICE = "desktop-refresh";

function ArrangedDesktop({
  owner,
  seed,
  ...props
}: DesktopProps & {
  owner: DesktopLayoutClient;
  /** The last drawn boxes: the first frame already has their heights. */
  seed: LayoutSnapshot | null;
}) {
  const snapshot = useSyncExternalStore(owner.subscribe, owner.get, owner.get);
  const refreshFailure = snapshot.refreshFailure;
  // The desktop on screen still works and the client reads again by itself, so
  // a failed re-read waits in the bell, with its cause and Retry, until one
  // works. A toast would lie over the Launcher on a phone.
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (refreshFailure === null) {
      told.current = null;
      clearDesktopNotice(REFRESH_NOTICE);
      return;
    }
    const notice = failureNotice(
      "Your desktop didn't refresh",
      refreshFailure instanceof AppError
        ? refreshFailure
        : (refreshFailure.cause ?? refreshFailure),
      { key: REFRESH_NOTICE, actions: [{ id: "retry", label: "Retry" }] },
    );
    // Each automatic retry that fails the same way is no news: it must not
    // light the bell again after the person has read it.
    const words = notice.cause ?? notice.title;
    if (told.current === words) return;
    told.current = words;
    recordDesktopNotice({ ...notice, key: REFRESH_NOTICE }, (actionId) => {
      if (actionId === "retry") owner.invalidate();
    });
  }, [refreshFailure, owner]);
  const catalog = snapshot.widgets;
  const visibleItems = availableDesktopLayout(snapshot.layout, catalog).items;
  const { editor, onEditorChange } = props;
  const editing = editor === "arrange";
  const [configuration, setConfiguration] = useState<{
    gill: DesktopGill;
    itemId?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The first frame the arranged desktop is on screen.
    const frame = requestAnimationFrame(() => {
      performance.mark("boot:desktop-painted");
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);
  const [width, setWidth] = useState(0);
  const [contentHeights, setContentHeights] = useState<
    ReadonlyMap<string, number>
  >(() => new Map(seed?.tiles.map((tile) => [tile.id, tile.natural]) ?? []));
  // Measure before the first paint: a first frame laid out at width 0 grows
  // the cards into place and shifts everything under them.
  useLayoutEffect(() => {
    const node = stage.current;
    if (!node) return;
    // A hidden stage has no geometry. Keep the last real measurement
    // while hidden so hiding the desktop never unmounts live gills.
    if (node.clientWidth > 0) setWidth(node.clientWidth);
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0)
        setWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  const columns = props.phone ? 1 : 4;
  useEffect(() => {
    setContentHeights((previous) => {
      const current = new Map(
        [...previous].filter(([id]) =>
          snapshot.layout.items.some((item) => item.id === id),
        ),
      );
      return current.size === previous.size ? previous : current;
    });
  }, [snapshot.layout.items]);
  // A lone surface widget, such as a dashboard, fills the height below the app
  // bar. Presentation only: the stored size and cell stay the canonical
  // four-column ones.
  const [fill, setFill] = useState(0);
  const fillsDesktop =
    visibleItems.length === 1 &&
    catalog.some(
      (gill) =>
        gill.kind === "surface" &&
        gill.surfaceId === visibleItems[0]?.surfaceId &&
        gill.gillId === visibleItems[0].gillId,
    );
  useEffect(() => {
    const node = stage.current;
    const scroller = node?.closest<HTMLElement>(".tourtois-desktop");
    if (!fillsDesktop || !node || !scroller) {
      setFill(0);
      return undefined;
    }
    const measure = () => {
      const top =
        node.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;
      const below = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      setFill(Math.max(0, Math.floor(scroller.clientHeight - top - below)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => {
      observer.disconnect();
    };
  }, [fillsDesktop]);
  // The Inbox arrives seconds after the Launcher on a new Team. Its cell is
  // kept from the first frame, so nothing moves when it fills in.
  const inboxAwaited = awaitsInbox({
    layout: { ...snapshot.layout, items: [...visibleItems] },
    catalog,
    saved: snapshot.source !== "none",
    inboxSurfaceId: props.inboxSurfaceId ?? null,
    settingUp:
      props.installing?.some((app) => app.state === "installing") === true,
  });
  const arranged = inboxAwaited
    ? desktopPlacements(snapshot.layout).map((cell) =>
        cell.id === "launcher" ? { ...cell, col: 0 } : cell,
      )
    : desktopPlacements(snapshot.layout);
  const projected = arranged
    .filter((cell) => visibleItems.some((item) => item.id === cell.id))
    .map((cell) => {
      const item = snapshot.layout.items.find((item) => item.id === cell.id);
      const kind = catalog.find(
        (gill) =>
          gill.surfaceId === item?.surfaceId && gill.gillId === item.gillId,
      )?.kind;
      // Launcher M needs two icon rows on phones. This is presentation only:
      // canonical sizes/cells still come from the four-column storage owner.
      return props.phone && item?.size === "M" && kind === "launcher"
        ? { ...cell, h: 2 }
        : cell;
    });
  const placements = arrangeBento(
    inboxAwaited ? [...projected, inboxPlacement] : projected,
    columns,
  );
  // Each failure is reported once, as a toast; nothing renders above the stage.
  const reportFailure = (message: string) => {
    setSaved(false);
    toast.error(message, { toasterId: WORKBENCH_NOTICES });
  };
  const save = async (
    method: DesktopMutation,
    input: Record<string, WhistleJsonValue>,
    scope: "member" | "team" = "member",
  ) => {
    setSaving(true);
    try {
      const result = await owner.mutate(method, {
        scope,
        basedOn:
          scope === "team" ? snapshot.teamRevision : snapshot.memberRevision,
        ...input,
      });
      if (result.kind !== "accepted")
        console.error("Desktop change refused", result.code);
      if (result.kind === "accepted") {
        setSaved(true);
        return true;
      }
      reportFailure(result.message ?? refusalMessage(result.code));
      return false;
    } catch (cause) {
      console.error("Desktop arrangement update failed", cause);
      reportFailure(
        failureMessage("Your desktop change could not be confirmed", cause),
      );
      return false;
    } finally {
      setSaving(false);
    }
  };
  const rowHeights = Array.from(
    {
      length: Math.max(0, ...placements.map((item) => item.row + item.h)),
    },
    (_, row) =>
      Math.max(
        0,
        ...placements
          .filter((item) => item.row <= row && row < item.row + item.h)
          .map((item) => {
            const declaration = snapshot.layout.items.find(
              (entry) => entry.id === item.id,
            );
            const canonical = item.h * rowHeight + (item.h - 1) * gap;
            const natural = contentHeights.get(item.id) ?? canonical;
            const isLauncher =
              declaration !== undefined &&
              catalog.some(
                (gill) =>
                  gill.kind === "launcher" &&
                  gill.surfaceId === declaration.surfaceId &&
                  gill.gillId === declaration.gillId,
              );
            // Launchers grow to show their Apps; row Gills stay bounded and
            // scroll once populated. Both fit their content when it is short.
            const height = isLauncher
              ? natural
              : fillsDesktop
                ? Math.max(canonical, fill)
                : Math.min(natural, canonical);
            return Math.max(0, height - (item.h - 1) * gap) / item.h;
          }),
      ),
  );
  const binding = useMaosaicoBento({
    placements,
    columns,
    width,
    rowHeight,
    rowHeights,
    gap,
    enabled: editing && !saving,
    onChange: (ops) => {
      // Maosaico emits one completed drag or keyboard intent per change.
      const op = ops[0];
      const intent = op
        ? desktopBentoIntent(snapshot.layout, placements, op)
        : null;
      if (intent?.kind === "move")
        void save("layout.move", { id: intent.id, to: intent.to });
      else if (intent?.kind === "resize")
        void save("layout.resize", { id: intent.id, size: intent.size });
    },
  });
  const frames = [...binding.frames.values()];
  const height = Math.max(0, ...frames.map((frame) => frame.y + frame.height));
  const inboxFrame = binding.frames.get(inboxPlacement.id);
  // Phones and arranging fit each card to its content. Otherwise cards that
  // share a row reach the tallest neighbour's bottom, so Inbox matches Launcher.
  const evenRows = !props.phone;
  const evenRowHeight = (id: string) => {
    const frame = binding.frames.get(id);
    const cell = placements.find((entry) => entry.id === id);
    if (!frame || !cell) return 0;
    const bottom = Math.max(
      frame.y + frame.height,
      ...placements
        .filter(
          (other) =>
            other.row < cell.row + cell.h && cell.row < other.row + other.h,
        )
        .map((other) => {
          const otherFrame = binding.frames.get(other.id);
          return otherFrame ? otherFrame.y + otherFrame.height : 0;
        }),
    );
    return bottom - frame.y;
  };
  const tileHeight = (id: string) => {
    const frame = binding.frames.get(id);
    if (!frame) return 0;
    return evenRows
      ? evenRowHeight(id)
      : Math.min(contentHeights.get(id) ?? frame.height, frame.height);
  };
  // Remember where each tile landed, so the next load can draw its skeleton
  // at the same boxes.
  const hiddenLaunchers = snapshot.layout.launcher.hidden.length;
  const launcherCount = Math.max(
    0,
    props.launcherItems.length - hiddenLaunchers,
  );
  const remembered = (() => {
    // Half a desktop is not the one to draw next time.
    if (inboxAwaited) return null;
    const tiles: SnapshotTile[] = [];
    for (const item of visibleItems) {
      const frame = binding.frames.get(item.id);
      const gill = catalog.find(
        (entry) =>
          entry.surfaceId === item.surfaceId && entry.gillId === item.gillId,
      );
      const natural = contentHeights.get(item.id);
      if (!frame || !gill || natural === undefined) return null;
      const placement = placements.find((cell) => cell.id === item.id);
      if (!placement) return null;
      const declaration = props.apps
        .find((entry) => entry.surfaceId === item.surfaceId)
        ?.gills.find((entry) => entry.id === item.gillId);
      tiles.push({
        id: item.id,
        kind:
          gill.kind === "launcher"
            ? "launcher"
            : declaration?.view === "rows"
              ? "rows"
              : "surface",
        col: placement.col,
        w: placement.w,
        y: Math.round(frame.y),
        height: Math.max(1, Math.round(tileHeight(item.id))),
        natural: Math.max(1, Math.round(natural)),
        count: gill.kind === "launcher" ? launcherCount + 1 : 0,
      });
    }
    return tiles.length > 0 ? { columns, tiles } : null;
  })();
  const rememberedKey = remembered === null ? null : JSON.stringify(remembered);
  const latest = useRef(remembered);
  latest.current = remembered;
  const { snapshotScope, loading: appsLoading } = props;
  useEffect(() => {
    const current = latest.current;
    if (
      current === null ||
      snapshotScope === undefined ||
      appsLoading ||
      editing
    )
      return;
    writeLayoutSnapshot(snapshotScope, { version: 1, ...current });
  }, [rememberedKey, snapshotScope, appsLoading, editing]);
  const warnings: readonly AppGridItem[] = [
    ...props.apps
      .filter(
        (app) =>
          app.availability !== "available" ||
          app.releaseId === null ||
          app.surface === null,
      )
      .map((app) => ({
        id: `unavailable:${app.surfaceId}`,
        label: app.displayName ?? "App",
        icon: <DeclaredAppIcon icon={app.icon} />,
        muted: true,
        status: (
          <Badge role="status" tone="warning" variant="quiet" size="sm">
            Unavailable
          </Badge>
        ),
        onSelect: () => {
          props.onAppSettings(app);
        },
      })),
    ...props.needsUpdate.map((app, index) => ({
      id: `needs-update:${app.installationId ?? app.appId ?? String(index)}`,
      label: app.displayName,
      icon: <Sigil name="installApps" />,
      status: (
        <Badge role="status" tone="warning" variant="quiet" size="sm">
          Outdated
        </Badge>
      ),
      // Its Settings page says how to update it.
      onSelect: () => {
        props.onAppSettings(null);
      },
    })),
  ];
  const choices: readonly WidgetChoice[] = catalog.map((gill) => {
    const app = props.apps.find((entry) => entry.surfaceId === gill.surfaceId);
    return {
      gill,
      placed: visibleItems.some(
        (item) =>
          item.surfaceId === gill.surfaceId && item.gillId === gill.gillId,
      ),
      appName: app?.displayName ?? "Desktop",
      icon: app ? (
        <DeclaredAppIcon icon={app.icon} />
      ) : (
        <Sigil name="allApps" />
      ),
    };
  });
  const addWidget = (gill: DesktopGill) => {
    const size = gill.sizes[0];
    if (!size) return;
    if ((gill.params?.length ?? 0) > 0) setConfiguration({ gill });
    else
      void save("layout.place", {
        surfaceId: gill.surfaceId,
        gillId: gill.gillId,
        size,
      });
  };
  const finishEditing = () => {
    if (saved)
      toast("Desktop saved", {
        id: "desktop-saved",
        toasterId: WORKBENCH_NOTICES,
      });
    setSaved(false);
    onEditorChange(null);
  };
  const longPress = useRef<number | undefined>(undefined);
  return (
    <>
      {editor === "launcher" ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !saving) finishEditing();
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit launcher</DialogTitle>
            </DialogHeader>
            <LauncherPreferences
              items={props.launcherItems}
              preferences={snapshot.layout.launcher}
              disabled={saving}
              onPreference={(id, state) => {
                void save("layout.launcher", { appId: id, state });
              }}
            />
            <DialogFooter>
              <Button
                size="sm"
                variant="ghost"
                loading={saving}
                onClick={finishEditing}
                loadingLabel="Saving…"
              >
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
      {editing ? (
        <ArrangeToolbar
          phone={props.phone}
          status={saving ? "saving" : saved ? "saved" : "idle"}
          canWriteTeam={snapshot.canWriteTeam}
          choices={choices}
          saving={saving}
          onChoose={addWidget}
          onReset={async () => {
            if (!(await save("layout.reset", {})))
              throw new Error("The layout was not reset");
          }}
          onSaveTeam={() => {
            void save("layout.set", { layout: snapshot.layout }, "team");
          }}
          onDone={finishEditing}
        />
      ) : null}
      {configuration ? (
        <GillParamPicker
          key={
            configuration.itemId ??
            `${configuration.gill.surfaceId}:${configuration.gill.gillId}`
          }
          gill={configuration.gill}
          initialParams={
            snapshot.layout.items.find(
              (item) => item.id === configuration.itemId,
            )?.params
          }
          computers={
            props.computersForGill?.(configuration.gill.surfaceId) ?? []
          }
          transport={props.transport}
          editing={configuration.itemId !== undefined}
          onClose={() => {
            setConfiguration(null);
          }}
          onSave={(params) => {
            if (configuration.itemId !== undefined)
              return save("layout.set", {
                layout: {
                  ...snapshot.layout,
                  items: snapshot.layout.items.map((item) =>
                    item.id === configuration.itemId
                      ? { ...item, params }
                      : item,
                  ),
                },
              });
            const size = configuration.gill.sizes[0];
            return size
              ? save("layout.place", {
                  surfaceId: configuration.gill.surfaceId,
                  gillId: configuration.gill.gillId,
                  size,
                  params,
                })
              : Promise.resolve(false);
          }}
        />
      ) : null}
      {snapshot.notice ? (
        <Alert tone="info" description={snapshot.notice} />
      ) : null}
      {visibleItems.length === 0 ? (
        <div className="tourtois-desktop-empty">
          <EmptyState
            variant="list"
            title="No widgets on this desktop"
            description="Widgets show what your Apps and Agents are doing."
            actionList={[
              {
                label: "Add a widget",
                icon: <LayoutGrid />,
                onSelect: () => {
                  onEditorChange("arrange");
                },
              },
              {
                label: "Open an App",
                icon: <AppWindow />,
                shortcut: shellCommandKeys("open-app"),
                onSelect: props.onAllApps,
              },
            ]}
          />
        </div>
      ) : null}
      <div
        ref={stage}
        className="tourtois-desktop-stage"
        style={{ height }}
        data-desktop-columns={columns}
        data-preview={binding.preview}
        data-arranging={editing ? "" : undefined}
      >
        {visibleItems.map((item) => {
          const frame = binding.frames.get(item.id);
          const gill = catalog.find(
            (gill) =>
              gill.surfaceId === item.surfaceId && gill.gillId === item.gillId,
          );
          // Tiles mount once the stage has its width, so their first
          // measure is at the real size.
          if (width === 0 || !frame || !gill) return null;
          const controls = editing ? (
            <div className="tourtois-arrange-controls">
              <IconButton
                size="responsive"
                aria-label={`Move ${gill.title}`}
                title={`Move ${gill.title}`}
                icon={<GripVertical />}
                {...binding.bind(item.id, "move")}
              />
              <div
                className="join tourtois-gill-sizes"
                role="group"
                aria-label={`Size of ${gill.title}`}
              >
                {gill.sizes.map((size) => (
                  <IconButton
                    key={size}
                    className="join-item"
                    size="sm"
                    icon={size}
                    aria-label={`Size ${size === "S" ? "small" : size === "M" ? "medium" : "large"}`}
                    title={`${gill.title}: ${size}`}
                    variant={size === item.size ? "secondary" : "ghost"}
                    aria-pressed={size === item.size}
                    disabled={saving}
                    onClick={() => {
                      void save("layout.resize", { id: item.id, size });
                    }}
                  />
                ))}
              </div>
              <IconButton
                size="responsive"
                aria-label={`Remove ${gill.title}`}
                title={`Remove ${gill.title}`}
                icon={<Trash2 />}
                disabled={saving}
                onClick={() => {
                  void save("layout.remove", { id: item.id });
                }}
              />
            </div>
          ) : undefined;
          const onContentHeight = (height: number) => {
            setContentHeights((previous) =>
              previous.get(item.id) === height
                ? previous
                : new Map(previous).set(item.id, height),
            );
          };
          const app = props.apps.find(
            (app) => app.surfaceId === item.surfaceId,
          );
          const declaration = app?.gills.find(
            (declaration) => declaration.id === item.gillId,
          );
          return (
            <div
              key={item.id}
              data-desktop-gill={item.id}
              className="tourtois-desktop-tile"
              style={{
                left: frame.x,
                top: frame.y,
                width: frame.width,
                height: tileHeight(item.id),
              }}
              onPointerDown={(event) => {
                // A long press is another way to enter Arrange on touch.
                if (editing || event.pointerType !== "touch") return;
                window.clearTimeout(longPress.current);
                longPress.current = window.setTimeout(() => {
                  onEditorChange("arrange");
                }, 600);
              }}
              onPointerUp={() => {
                window.clearTimeout(longPress.current);
              }}
              onPointerMove={() => {
                window.clearTimeout(longPress.current);
              }}
              onPointerCancel={() => {
                window.clearTimeout(longPress.current);
              }}
            >
              <div
                className="tourtois-desktop-tile-body"
                ref={(node) => {
                  if (node) node.inert = editing;
                }}
              >
                {gill.kind === "launcher" ? (
                  <LauncherGill
                    items={props.launcherItems}
                    size={item.size}
                    onAllApps={props.onAllApps}
                    installing={props.installing ?? []}
                    onRetryInstall={props.onRetryInstall}
                    loading={props.loading}
                    loadingCount={
                      seed?.tiles.find((tile) => tile.id === item.id)?.count
                    }
                    unavailable={props.unavailable}
                    directoryError={props.directoryError}
                    onRetry={props.onRetryApps}
                    warnings={warnings}
                    preferences={snapshot.layout.launcher}
                    onEditLauncher={() => {
                      onEditorChange("launcher");
                    }}
                    editHandle={
                      editing ? <span aria-hidden="true" /> : undefined
                    }
                    onContentHeight={onContentHeight}
                  />
                ) : declaration?.view === "rows" && app ? (
                  <RowGill
                    key={JSON.stringify(item.params ?? {})}
                    surfaceId={item.surfaceId}
                    appHeader={{
                      name: app.displayName ?? "App",
                      icon: <DeclaredAppIcon icon={app.icon} />,
                    }}
                    declaration={declaration}
                    params={item.params}
                    size={item.size}
                    paused={props.paused}
                    transport={props.transport}
                    onOpen={(target) => {
                      props.onOpen({
                        appId: app.appId,
                        intent: { kind: "navigate", params: target.params },
                      });
                    }}
                    onConfigure={() => {
                      setConfiguration({ gill, itemId: item.id });
                    }}
                    launch={props.launcherItems.find(
                      (app) => app.id === `app:${item.surfaceId}`,
                    )}
                    editHandle={
                      editing ? <span aria-hidden="true" /> : undefined
                    }
                    onContentHeight={onContentHeight}
                  />
                ) : declaration?.view === "surface" && app ? (
                  <SurfaceGill
                    title={declaration.title}
                    appName={app.displayName ?? "App"}
                    size={item.size}
                    target={{
                      itemId: item.id,
                      surfaceId: item.surfaceId,
                      gillId: item.gillId,
                    }}
                    releaseId={app.releaseId}
                    authorityVersion={app.authorityVersion}
                    mount={props.mountSurface}
                    editing={editing}
                    paused={props.paused}
                    windowsOver={props.windowsOver === true}
                  />
                ) : null}
              </div>
              {controls}
            </div>
          );
        })}
        {inboxAwaited && width > 0 && inboxFrame ? (
          <div
            className="tourtois-desktop-tile"
            data-desktop-awaited={inboxPlacement.id}
            style={{
              left: inboxFrame.x,
              top: inboxFrame.y,
              width: inboxFrame.width,
              height: tileHeight(inboxPlacement.id),
            }}
          >
            <AwaitedInbox installed={props.inboxSurfaceId != null} />
          </div>
        ) : null}
      </div>
    </>
  );
}
