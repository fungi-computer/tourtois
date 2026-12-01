import type { AppOpenInput } from "@fungi.computer/agar/apps";
import { failureMessage } from "@fungi.computer/agar/errors";
import { GillParamPicker } from "./gill-param-picker.js";
import type { DesktopGill } from "../desktop-layout.js";
import type { DesktopMethods, DesktopMutation } from "../desktop-api.js";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { arrangeBento, useMaosaicoBento } from "@fungi.computer/maosaico";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { AppBarItem } from "@fungi.computer/caps/blocks/app-bar";
import type { AppGridItem } from "@fungi.computer/caps/blocks/launcher-grid";
import { Alert } from "@fungi.computer/caps/components/alert";
import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { BootCurtain } from "@fungi.computer/parakeet/agent-head";
import { Button } from "@fungi.computer/caps/components/button";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { GripVertical, Trash2 } from "lucide-react";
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
  desktopPlacements,
  desktopBentoIntent,
} from "../desktop-layout.js";
import { ArrangeToolbar } from "./arrange-toolbar.js";
import type { InstallingApp } from "@fungi.computer/nacre/workbench-directory";
import { LauncherGill } from "./launcher-gill.js";
import type { WidgetChoice } from "./widget-picker.js";
import type { AgentRecord } from "../agent-record.js";
import type { ChatPlacement } from "../window-session.js";
import { chatPresentation } from "./chat-presentation.js";
import { FloatingChatHost } from "./floating-chat-host.js";
import { RowGill, type DesktopGillTransport } from "./row-gill.js";
import { SurfaceGill, type SurfaceMount } from "./surface-gill.js";

export type DesktopProps = {
  phone: boolean;
  apps: WorkbenchDirectory["apps"];
  launcherItems: readonly AppBarItem[];
  needsUpdate: NonNullable<WorkbenchDirectory["needsUpdate"]>;
  onAppSettings: (app: WorkbenchDirectory["apps"][number]) => void;
  storage: AppStorage;
  methods: DesktopMethods;
  transport: DesktopGillTransport;
  paused: boolean;
  /** Floating windows are open over the desktop, which may hide a tile. */
  windowsOver?: boolean | undefined;
  loading: boolean;
  unavailable: boolean;
  onRetryApps: () => void;
  onAllApps: () => void;
  /** Starter Apps a trial is still setting up, or could not set up. */
  installing?: readonly InstallingApp[] | undefined;
  onRetryInstall?: ((installationId: string) => Promise<void>) | undefined;
  onOpen: (target: AppOpenInput) => void;
  /** Mount an App's own frame in a surface tile; the host owns its authority. */
  mountSurface: SurfaceMount;
  computersForGill?:
    | ((surfaceId: string) => readonly { computerId: string; name: string }[])
    | undefined;
  onOwner?: (owner: DesktopLayoutClient | null) => void;
  /**
   * Where the chat lives when it is the whole desktop (what an unarranged
   * desktop shows by default): floating above the windows, or pinned as a tile.
   */
  chatPlacement?: ChatPlacement | undefined;
  onChatPlacementChange?: ((placement: ChatPlacement) => void) | undefined;
  /** This host floats the chat above the windows. Without it the chat stays a tile. */
  floats?: boolean | undefined;
  /** The top bar's end slot, where the floating chat's button sits. */
  chatBar?: HTMLElement | null | undefined;
  /**
   * Where the open chat panel is drawn: the end of the top bar, after its
   * right-hand controls, so Tab reaches the panel after them and before the windows.
   */
  chatPanel?: HTMLElement | null | undefined;
  /** One Agent from the host's directory, for the floating chat's Sprite and name. */
  readAgent?: ((agentId: string) => Promise<AgentRecord | null>) | undefined;
  /** The surface that holds the inbox role; only its chat floats. */
  inboxSurfaceId?: string | null | undefined;
  /** Whether the floating chat's panel is open, kept with the member's windows. */
  chatOpen?: boolean | undefined;
  onChatOpenChange?: ((open: boolean) => void) | undefined;
  /** Whether the floating chat is on the desktop, so the shell can draw its slot. */
  onFloatingChat?: ((floating: boolean) => void) | undefined;
  /** Arrange mode is a Layout-menu command, so the Workbench owns it. */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
};
const noop = () => undefined;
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
    })
      .then((next) => {
        if (retired) {
          next.close();
          return;
        }
        current = next;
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
  }, [props.methods, props.storage, props.onOwner, retry]);
  // The backend resolves the desktop against its own App catalog. One owner
  // lives across directory polls; only a changed App set re-reads it.
  const catalog = JSON.stringify(
    props.apps.map((app) => [app.surfaceId, app.releaseId, app.availability]),
  );
  const readCatalog = useRef<string | null>(null);
  useEffect(() => {
    if (owner === null) return;
    if (readCatalog.current !== null && readCatalog.current !== catalog)
      owner.invalidate();
    readCatalog.current = catalog;
  }, [owner, catalog]);
  return (
    <div className="tourtois-desktop" data-desktop-bento>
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
      {!owner && !error ? <BootCurtain message="Opening your desktop" /> : null}
      {owner ? <ArrangedDesktop {...props} owner={owner} /> : null}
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

function ArrangedDesktop({
  owner,
  ...props
}: DesktopProps & {
  owner: DesktopLayoutClient;
}) {
  const snapshot = useSyncExternalStore(owner.subscribe, owner.get, owner.get);
  const catalog = snapshot.widgets;
  const visibleItems = availableDesktopLayout(snapshot.layout, catalog).items;
  const { editing, onEditingChange } = props;
  const [configuration, setConfiguration] = useState<{
    gill: DesktopGill;
    itemId?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [contentHeights, setContentHeights] = useState<
    ReadonlyMap<string, number>
  >(new Map());
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(entry?.contentRect.width ?? 0);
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
  // The inbox App's chat floats above the windows whatever else is on the
  // desktop, unless pinned or arranging; on a phone it is always the bottom
  // sheet. Until its placement is known it is drawn as neither.
  const chat = visibleItems.find(
    (item) =>
      item.surfaceId === props.inboxSurfaceId &&
      catalog.some(
        (gill) =>
          gill.kind === "surface" &&
          gill.surfaceId === item.surfaceId &&
          gill.gillId === item.gillId,
      ),
  );
  const presentation = chatPresentation({
    item: chat,
    editing,
    phone: props.phone,
    inboxSurfaceId: props.inboxSurfaceId,
    placement: props.chatPlacement,
    floats: props.floats,
  });
  const floatingItem = presentation.floating ? chat : undefined;
  const reportFloatingChat = props.onFloatingChat;
  const hasFloatingChat = floatingItem !== undefined;
  useEffect(() => {
    reportFloatingChat?.(hasFloatingChat);
    return () => {
      reportFloatingChat?.(false);
    };
  }, [reportFloatingChat, hasFloatingChat]);
  // A floating chat, or one still waiting for its placement, is not a tile.
  const stageItems =
    chat !== undefined && (presentation.floating || presentation.pending)
      ? visibleItems.filter((item) => item !== chat)
      : visibleItems;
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
  const projected = desktopPlacements(snapshot.layout)
    .filter((cell) => stageItems.some((item) => item.id === cell.id))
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
  const placements = arrangeBento(projected, columns);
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
      reportFailure(refusalMessage(result.code));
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
            Unavailable · Settings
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
      disabled: true,
      status: (
        <Badge role="status" tone="warning" variant="quiet" size="sm">
          Needs update
        </Badge>
      ),
      onSelect: () => undefined,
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
  const finishArranging = () => {
    if (saved)
      toast("Desktop saved", {
        id: "desktop-saved",
        toasterId: WORKBENCH_NOTICES,
      });
    setSaved(false);
    onEditingChange(false);
  };
  const longPress = useRef<number | undefined>(undefined);
  return (
    <>
      {snapshot.refreshFailure ? (
        <Alert tone="warning" description={snapshot.refreshFailure.message} />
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
          onDone={finishArranging}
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
      {visibleItems.length === 0 && floatingItem === undefined ? (
        <div className="tourtois-desktop-empty">
          <EmptyState
            variant="hint"
            title="Your dashboard is empty"
            description="Add a widget from Layout."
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
        {stageItems.map((item) => {
          const frame = binding.frames.get(item.id);
          const gill = catalog.find(
            (gill) =>
              gill.surfaceId === item.surfaceId && gill.gillId === item.gillId,
          );
          if (!frame || !gill) return null;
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
                height: evenRows
                  ? evenRowHeight(item.id)
                  : Math.min(
                      contentHeights.get(item.id) ?? frame.height,
                      frame.height,
                    ),
              }}
              onPointerDown={(event) => {
                // Touch has no menu to reach Arrange from: a long press enters it.
                if (editing || event.pointerType !== "touch") return;
                window.clearTimeout(longPress.current);
                longPress.current = window.setTimeout(() => {
                  onEditingChange(true);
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
                    unavailable={props.unavailable}
                    onRetry={props.onRetryApps}
                    warnings={warnings}
                    preferences={snapshot.layout.launcher}
                    onPreference={(id, state) => {
                      void save("layout.launcher", { appId: id, state });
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
      </div>
      {floatingItem === undefined ? null : (
        <FloatingChatHost
          item={floatingItem}
          catalog={catalog}
          apps={props.apps}
          mount={props.mountSurface}
          bar={props.chatBar ?? null}
          panel={props.chatPanel ?? null}
          open={props.chatOpen ?? true}
          onOpenChange={props.onChatOpenChange ?? noop}
          readAgent={props.readAgent}
          phone={props.phone}
          onPin={() => {
            props.onChatPlacementChange?.("pinned");
          }}
        />
      )}
    </>
  );
}
