import { cascade, type WindowPlacement } from "./window-session.js";
import { failureMessage } from "@fungi.computer/agar/errors";
import type { ReactNode } from "react";
import { OpeningRow } from "./opening-row.js";
import { ResultState } from "@fungi.computer/caps/blocks/result-state";
import { Button } from "@fungi.computer/caps/components/button";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  AppStatusControl,
  AppStatusBar,
  AppStatusItem,
  StatusBarChip,
  StatusBarPicker,
} from "@fungi.computer/caps/blocks/app-status-bar";
import { Sigil } from "@fungi.computer/sigils";
import {
  WindowActions,
  WindowMenuItems,
  WindowBody,
  WindowFrame,
  WindowHeader,
} from "@fungi.computer/caps/components/window";
import { Ellipsis, ShieldCheck } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import {
  MaosaicoRank,
  useLayer,
  useMaosaicoItem,
  useMaosaicoLayout,
} from "@fungi.computer/maosaico";
import {
  type AppNavigationActivation,
  type AppNavigationState,
  type AppStatusAction,
  type AppStatusItem as AppStatusItemData,
} from "@fungi.computer/agar";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from "react";
import {
  AppCommandMessage,
  AppCommandRows,
  useAppCommands,
} from "./app-menus.js";
import { useAppSurfaceHost } from "./app-surface.js";
import { AppIcon } from "./app-icon.js";
import { windowFailureCopy } from "./window-failure.js";
import { useWindowMotion } from "./use-window-motion.js";
import {
  WindowResizeHandles,
  canResizeByHand,
  resizeGrip,
  isWindowHidden,
  titleTip,
  keyboardResize,
} from "./window-resize-handles.js";
import { FloatToggle } from "./desktop/float-toggle.js";
import { backHint, forwardHint } from "./shell-commands.js";
import {
  createAppWindowManager,
  windowIsOpening,
  type AppWindowProjection,
  type AppLaunchDescriptor,
} from "./app-windows.js";
import { useDismissOverlays } from "./layers.js";
import { launchComputerId, type AppDirectoryApp } from "./app-launch.js";

const hasWindowViews = (navigation: AppNavigationState | null | undefined) =>
  navigation?.views !== undefined;

/** Whether a header command says that what it opens in the App is open. */
const opensSomething = (navigation: AppNavigationState | null | undefined) =>
  [...(navigation?.primary ?? []), ...(navigation?.menu ?? [])].some(
    ({ expanded }) => expanded === true,
  );

/**
 * The App's own path, commands and state, when it publishes them; an App
 * that publishes none keeps the title and subtitle in its header.
 */
function useHeaderContent(
  navigation: AppNavigationState | null,
  popover: HTMLElement | null,
  activate: (activation: AppNavigationActivation) => void,
  phone: boolean,
): Partial<ComponentProps<typeof WindowHeader>> {
  const items = navigation?.views;
  const views = useMemo(
    () =>
      items?.map((item) => ({
        ...item,
        icon:
          item.icon === undefined ? undefined : (
            <Sigil name={item.icon} size={14} />
          ),
      })),
    [items],
  );
  if (navigation === null) return {};
  const content: Partial<ComponentProps<typeof WindowHeader>> = {
    // Long App paths conventionally start with the App and Item, then view
    // and version. Keep the Item and current place; the menu retains the rest.
    crumbs:
      phone && navigation.crumbs !== undefined && navigation.crumbs.length > 3
        ? [...navigation.crumbs.slice(1, 2), ...navigation.crumbs.slice(-1)]
        : (navigation.crumbs ?? []),
    popover,
    onView: (viewId) => {
      activate({ kind: "view", viewId });
    },
    onCrumb: (crumbId, siblingId) => {
      activate(
        siblingId === undefined
          ? { kind: "crumb", crumbId }
          : { kind: "crumb", crumbId, siblingId },
      );
    },
    onAction: (actionId) => {
      activate({ kind: "action", actionId });
    },
  };
  if (views !== undefined) content.views = views;
  if (navigation.view !== undefined) content.view = navigation.view;
  if (navigation.primary !== undefined)
    content.primary =
      phone && !hasWindowViews(navigation)
        ? navigation.primary.slice(0, 1).map((command) => {
            const labelled = { ...command };
            delete labelled.icon;
            return labelled;
          })
        : navigation.primary;
  if ((!phone || hasWindowViews(navigation)) && navigation.menu !== undefined)
    content.menu = navigation.menu;
  if (navigation.status !== undefined) content.status = navigation.status;
  return content;
}

/** Below this a bar cannot hold every readout beside a pending update. */
const narrowBarWidth = 480;

function useNarrowBar(windowWidth: number | undefined) {
  const phone = usePhone();
  return phone || (windowWidth !== undefined && windowWidth < narrowBarWidth);
}

/**
 * Right from the first frame: a title bar that learned it was on a phone one
 * effect later had already mounted, then removed, its desktop keys.
 */
function useMedia(query: string) {
  return useSyncExternalStore(
    useCallback(
      (changed: () => void) => {
        const media = window.matchMedia(query);
        media.addEventListener("change", changed);
        return () => {
          media.removeEventListener("change", changed);
        };
      },
      [query],
    ),
    () => window.matchMedia(query).matches,
  );
}

/** The shell's phone breakpoint also selects its compact command presentation. */
const usePhone = () => useMedia("(max-width: 640px)");

/**
 * Whether a window's title bar folds its keys into one menu: on a phone, and
 * in a narrow tile on a tablet or a phone on its side, where seven touch-sized
 * keys push the window's own Close off the screen.
 */
function useCompactHeader(windowWidth: number) {
  const phone = usePhone();
  const touch = useMedia("(pointer: coarse)");
  return phone || (touch && windowWidth < narrowBarWidth);
}

/** The focused window's App-level settings; its Computer lives in its status bar. */
export function FocusedWindowControls({
  app,
  onOpenPermissions,
  projection,
}: {
  app: AppDirectoryApp | undefined;
  onOpenPermissions: () => void;
  projection: AppWindowProjection;
}) {
  const phone = usePhone();
  const popover = useLayer("popover");
  const commands = useAppCommands(useAppSurfaceHost());
  if (!app) return null;
  // A phone's bar has room for one key: the App's own commands join its
  // permissions in one menu, so nothing pushes the bell off the screen.
  return (
    <div
      className="tourtois-focused-controls"
      role="group"
      aria-label={`${projection.launch.title} settings`}
    >
      {phone ? (
        <>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger
              render={
                <IconButton
                  size="responsive"
                  icon={<Ellipsis />}
                  aria-label={`Actions and settings for ${projection.launch.title}`}
                />
              }
            />
            <DropdownMenuContent align="end" container={popover}>
              {commands.categories.map(([category, rows]) => (
                <Fragment key={category}>
                  <AppCommandRows
                    commands={rows}
                    pending={commands.pending}
                    run={commands.run}
                  />
                  <DropdownMenuSeparator />
                </Fragment>
              ))}
              <DropdownMenuItem onSelect={onOpenPermissions}>
                App permissions
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <MaosaicoRank layer="toast" className="tourtois-command-message">
            <AppCommandMessage message={commands.message} />
          </MaosaicoRank>
        </>
      ) : (
        <>
          <IconButton
            size="responsive"
            aria-label={`Permissions for ${projection.launch.title}`}
            title="App permissions"
            icon={<ShieldCheck />}
            onClick={onOpenPermissions}
          />
        </>
      )}
    </div>
  );
}

/** The window's failure card: what happened, what to try, one primary way out. */
function WindowFailure({
  projection,
  onReopen,
}: {
  projection: AppWindowProjection;
  onReopen: () => void;
}) {
  const { title: appTitle } = projection.launch;
  const copy = windowFailureCopy(
    projection.error instanceof Error ? projection.error : undefined,
    projection.failedWhile,
    appTitle,
  );
  return (
    <ResultState
      className="tourtois-window-failure"
      role="alert"
      tone="failed"
      headingLevel={3}
      title={copy.title}
      description={
        copy.duringCall ? (
          <>
            {copy.message}
            <span className="tourtois-window-failure-note">
              A request may have finished even if its reply did not arrive, so
              check before repeating it.
            </span>
          </>
        ) : (
          copy.message
        )
      }
      actions={
        <>
          <Button type="button" variant="primary" onClick={onReopen}>
            Reopen {appTitle}
          </Button>
          {copy.duringCall ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                window.location.reload();
              }}
            >
              Reload workspace
            </Button>
          ) : null}
        </>
      }
    />
  );
}

/** Places folded out of a phone's trail stay available in the same menu. */
function PhonePathMenu({
  crumbs,
  onAction,
}: {
  crumbs: AppNavigationState["crumbs"];
  onAction: (activation: AppNavigationActivation) => void;
}) {
  if (crumbs === undefined || crumbs.length <= 3) return null;
  return crumbs.flatMap((crumb, index) =>
    index === 1 || index === crumbs.length - 1
      ? []
      : [
          <DropdownMenuItem
            key={`crumb:${crumb.id}`}
            onSelect={() => {
              onAction({ kind: "crumb", crumbId: crumb.id });
            }}
          >
            {crumb.label}
          </DropdownMenuItem>,
          ...(crumb.siblings ?? []).map((sibling) => (
            <DropdownMenuItem
              key={`crumb:${crumb.id}:${sibling.id}`}
              onSelect={() => {
                onAction({
                  kind: "crumb",
                  crumbId: crumb.id,
                  siblingId: sibling.id,
                });
              }}
            >
              {crumb.label} · {sibling.label}
            </DropdownMenuItem>
          )),
        ],
  );
}

/** One maintained command menu on phones; ordinary window keys on desktop. */
function AppWindowControls({
  phone,
  navigation,
  onAction,
  popover,
  ...actions
}: ComponentProps<typeof WindowActions> & {
  onToggleMaximize: () => void;
  onMinimize: () => void;
  onClose: () => void;
  phone: boolean;
  navigation: AppNavigationState | null;
  onAction: (activation: AppNavigationActivation) => void;
  popover: HTMLElement | null;
}) {
  if (!phone) return <WindowActions {...actions} />;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        render={
          <IconButton
            icon={<Ellipsis />}
            aria-label={`More for ${actions.title}`}
          />
        }
      />
      <DropdownMenuContent align="end" container={popover}>
        <PhonePathMenu crumbs={navigation?.crumbs} onAction={onAction} />
        <WindowMenuItems
          items={
            hasWindowViews(navigation)
              ? []
              : [
                  ...(navigation?.primary?.slice(1) ?? []),
                  ...(navigation?.menu ?? []),
                ]
          }
          onAction={(actionId) => {
            onAction({ kind: "action", actionId });
          }}
        />
        {actions.onPromote ? (
          <DropdownMenuItem onSelect={actions.onPromote}>
            Make main window
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={actions.onToggleMaximize}>
          {actions.maximized ? "Restore window" : "Maximize window"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={actions.onMinimize}>
          Minimize window
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={actions.onClose}>
          Close window
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Back and Forward on every window, disabled while the App cannot move (or
 * has published no history), so every title keeps its place. A phone bar has
 * no room for dead keys: there Back shows once either direction leads
 * somewhere, and Forward only while it does.
 */
export function historyProps(
  navigation: AppNavigationState | null,
  title: string,
  onBack: () => void,
  onForward: () => void,
  phone = false,
): Pick<ComponentProps<typeof WindowHeader>, "back" | "forward"> {
  if (
    phone &&
    navigation?.canGoBack !== true &&
    navigation?.canGoForward !== true
  )
    return {};
  const back = {
    label: `Back in ${title}`,
    hint: backHint(),
    disabled: navigation?.canGoBack !== true,
    onBack,
  };
  if (phone && navigation?.canGoForward !== true) return { back };
  return {
    back,
    forward: {
      label: `Forward in ${title}`,
      hint: forwardHint(),
      disabled: navigation?.canGoForward !== true,
      onForward,
    },
  };
}

/** Floating placement follows the desktop mode and this window's choice. */
const isFloating = (mode: "floating" | "tiled", floats: boolean) =>
  mode === "floating" || floats;
const windowDensity = (floating: boolean): "regular" | "compact" =>
  floating ? "regular" : "compact";

export function AppPane({
  projection,
  nextLaunch,
  onReloadStuck,
  icon,
  manager,
  onError,
  index,
  seedFrame,
  onFrame,
  floats,
  phoneLayout,
  onFloats,
  focusWindow,
  onFrameFocus,
  afterHide,
  onBack,
  onForward,
  onSelectComputer,
  onChooseComputer,
  onNewComputer,
  onScreen,
  onReopened,
}: {
  projection: AppWindowProjection;
  /** A failed window was replaced from its card. */
  onReopened?: (windowId: string) => void;
  nextLaunch?: AppLaunchDescriptor | null;
  /** This window stopped waiting for an update; reload it. */
  onReloadStuck?: ((windowId: string) => Promise<void>) | undefined;
  icon: string | null | undefined;
  manager: ReturnType<typeof createAppWindowManager>;
  onError: (message: string) => void;
  index: number;
  /** Where a restored window last sat; absent for a new window. */
  seedFrame?: WindowPlacement | undefined;
  /** Reports where the window floats, so the session can restore it. */
  onFrame?: ((windowId: string, frame: WindowPlacement) => void) | undefined;
  /** This window floats over the tiles while the desktop is tiled. */
  floats: boolean;
  /** The root selected one-window phone tiling, independent of compact chrome. */
  phoneLayout: boolean;
  onFloats: (windowId: string, floats: boolean) => void;
  focusWindow: (id: string) => void;
  /** The App's frame took the keyboard, by a click in it or by itself. */
  onFrameFocus: (id: string) => void;
  afterHide: (id: string) => void;
  onBack: (id: string) => void;
  onForward: (id: string) => void;
  /** The person chose another of this window's offered Computers. */
  onSelectComputer: (windowId: string, computerId: string) => void;
  /** No Computer is granted: open the App's permissions to grant one. */
  onChooseComputer: (surfaceId: string) => void;
  /** Absent: this host has no New Computer form to open. */
  onNewComputer?: (() => void) | undefined;
  /** Whether this window is on screen, as it changes and when it closes. */
  onScreen: (windowId: string, shown: boolean) => void;
}) {
  const { windowId, launch } = projection;
  const phone = usePhone();
  // A phone shows one tile. Preserve the desktop float choice and frame,
  // without floating over phone tiles or saving a phone frame over them.
  const desktopFloats = floats && !phoneLayout;
  const containerRef = useRef<HTMLDivElement>(null);
  const popover = useLayer("popover");
  const [computerPickerOpen, setComputerPickerOpen] = useState(false);
  const dismissOthers = useDismissOverlays();
  useEffect(() => {
    if (launch.computers === undefined) return;
    return manager.registerComputerChoice(windowId, () => {
      setComputerPickerOpen(true);
    });
  }, [manager, windowId, projection.generation, launch.computers]);
  useEffect(() => {
    if (containerRef.current)
      containerRef.current.inert = projection.status !== "ready";
  }, [projection.status]);
  const binding = useMaosaicoItem(
    {
      id: windowId,
      frame: seedFrame ?? cascade(index),
      minima: { width: 320, height: 360 },
    },
    {
      participating: projection.status !== "minimized",
      floats: desktopFloats,
    },
  );
  const layout = useMaosaicoLayout();
  // What a header command opens lies over the floating windows until it closes,
  // while its App is in use: it never covers the window the person works in.
  const lifted = opensSomething(projection.navigation) && binding.active;
  const { raise } = layout;
  useLayoutEffect(
    () => (lifted ? raise(windowId) : undefined),
    [lifted, raise, windowId],
  );
  const compact = useCompactHeader(binding.frame.width);
  // The session keeps where each window floats, in a floating desktop or over
  // a tiled one; a tiled arrangement is not it.
  const floating = isFloating(layout.mode, desktopFloats);
  const { x, y, width, height } = binding.preferredFrame;
  useEffect(() => {
    if (floating) onFrame?.(windowId, { x, y, width, height });
  }, [floating, onFrame, windowId, x, y, width, height]);
  const element = useWindowMotion(binding, layout.interacting, layout.bounds);
  const zoomed = layout.zoomedId === windowId;
  const zoom = () => {
    layout.zoom(zoomed ? null : windowId);
    focusWindow(windowId);
  };
  const runWindowOperation = (
    operation: Promise<unknown>,
    what = "could not handle that action",
  ) => {
    void operation.catch((cause: unknown) => {
      const failed = `${launch.title} ${what}`;
      console.error(failed, cause);
      onError(failureMessage(failed, cause));
    });
  };
  const activateNavigation = (activation: AppNavigationActivation) => {
    runWindowOperation(manager.activateNavigation(windowId, activation));
  };
  const close = () => {
    runWindowOperation(
      manager.close(windowId).then(() => {
        // The App may veto a close to protect unsaved work.
        if (!manager.read().windows.some((item) => item.windowId === windowId))
          afterHide(windowId);
      }),
      "could not be closed",
    );
  };
  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    parent.appendChild(projection.container);
    return () => {
      projection.container.remove();
    };
  }, [projection.container]);

  const hidden = isWindowHidden(projection.status, binding.visible);
  const opening = windowIsOpening(projection.status);
  // A window the arrangement leaves out (a tile that does not fit, one behind
  // a zoomed window) starts its App when it is first shown, so the Apps on
  // screen load without competing with it. A minimized window has already
  // started: attaching it again changes nothing.
  useEffect(() => {
    onScreen(windowId, !hidden);
    if (!hidden) manager.attach(windowId);
  }, [hidden, manager, onScreen, projection.container, windowId]);
  useEffect(
    () => () => {
      onScreen(windowId, false);
    },
    [onScreen, windowId],
  );
  const [chromeFooter, setChromeFooter] = useState<HTMLSpanElement | null>(
    null,
  );
  const resizable = canResizeByHand({ floating, zoomed, phone, hidden });
  const content = useHeaderContent(
    projection.navigation,
    popover,
    activateNavigation,
    compact,
  );
  return (
    <>
      <WindowFrame
        ref={element}
        className="tourtois-pane tourtois-app-pane"
        aria-label={launch.title}
        tabIndex={-1}
        active={binding.active}
        floating={floating && !zoomed}
        data-window-id={windowId}
        data-floats={String(floats)}
        data-app-id={launch.appId}
        data-installation-id={launch.installationId ?? undefined}
        data-surface-id={launch.surfaceId}
        data-release-id={launch.releaseId}
        hidden={hidden}
        onFocusCapture={({ target }) => {
          if (target instanceof HTMLIFrameElement) onFrameFocus(windowId);
          else binding.focus();
        }}
        onKeyDown={(event) => {
          keyboardResize(event, binding.resizeBy);
        }}
        onPointerDownCapture={binding.focus}
        // The mouse back and forward buttons over this window's chrome are its
        // App's Back and Forward; inside the App, Agar maps them the same way.
        onMouseUp={(event) => {
          if (event.button === 3 && projection.navigation?.canGoBack === true) {
            event.preventDefault();
            onBack(windowId);
          } else if (
            event.button === 4 &&
            projection.navigation?.canGoForward === true
          ) {
            event.preventDefault();
            onForward(windowId);
          }
        }}
        style={binding.stackingStyle}
      >
        {/* Tiled windows keep a slim bar so Back and the window controls
          always have a home; floating windows keep the regular bar. */}
        <WindowHeader
          overflowContainer={chromeFooter}
          title={launch.title}
          data-phone-compact={compact || undefined}
          {...(projection.navigation?.title === undefined
            ? {}
            : { subtitle: projection.navigation.title })}
          {...content}
          density={windowDensity(floating)}
          icon={<AppIcon roles={launch.roles} icon={icon} />}
          {...historyProps(
            projection.navigation,
            launch.title,
            () => {
              onBack(windowId);
            },
            () => {
              onForward(windowId);
            },
            compact,
          )}
          handleProps={{
            ...binding.props,
            onPointerDown: (event) => {
              binding.props.onPointerDown?.(event);
              // A title press activates the window context, including after Tab.
              // Keep native pointer focus from parking on the drag handle.
              if (event.button === 0) event.preventDefault();
              element.current?.focus({ preventScroll: true });
            },
            ...titleTip(launch.title, projection.navigation?.title, resizable),
            onClick: binding.focus,
            onDoubleClick: zoom,
          }}
          actions={
            <>
              <FloatToggle
                floats={floats}
                hidden={compact || layout.mode === "floating"}
                onChange={(next) => {
                  onFloats(windowId, next);
                }}
              />
              <AppWindowControls
                phone={compact}
                navigation={projection.navigation}
                popover={popover}
                onAction={activateNavigation}
                title={launch.title}
                maximized={zoomed}
                {...(layout.mode === "tiled" &&
                !floats &&
                layout.order[0] !== windowId
                  ? {
                      onPromote: () => {
                        const main = layout.order[0];
                        if (main) layout.swap(windowId, main);
                        focusWindow(windowId);
                      },
                    }
                  : {})}
                onToggleMaximize={zoom}
                onMinimize={() => {
                  runWindowOperation(
                    manager.minimize(windowId).then(() => {
                      afterHide(windowId);
                    }),
                    "could not be minimized",
                  );
                }}
                onClose={close}
              />
            </>
          }
        />
        {projection.status === "error" ? (
          <div className="tourtois-window-status">
            <WindowFailure
              projection={projection}
              onReopen={() => {
                runWindowOperation(
                  manager.replace(windowId, launch).then(() => {
                    onReopened?.(windowId);
                  }),
                  "could not be reopened",
                );
              }}
            />
          </div>
        ) : null}
        {/* The App's sandboxed frame lives in this body for the window's whole
          life: it moves, clips and stacks with the window. A click into it
          raises the window through the App's own focus report. */}
        <div
          className="tourtois-app-content"
          hidden={projection.status === "error"}
        >
          <OpeningRow
            opening={opening}
            message={
              projection.status === "getting-ready"
                ? `Getting ${launch.title} ready…`
                : `Opening ${launch.title}…`
            }
          />
          <WindowBody
            ref={containerRef}
            className="tourtois-pane-body"
            data-app-opening={opening ? "" : undefined}
          />
        </div>
        <WindowStatusBar
          chromeRef={setChromeFooter}
          projection={projection}
          grip={resizeGrip(resizable, binding.resizeProps)}
          windowWidth={width}
          notReloaded={onReloadStuck !== undefined}
          onReload={windowReload({
            manager,
            launch,
            nextLaunch,
            onReloadStuck,
            run: runWindowOperation,
          })}
          onChooseComputer={() => {
            onChooseComputer(launch.surfaceId);
          }}
          onNewComputer={onNewComputer}
          computerPickerOpen={computerPickerOpen}
          onComputerPickerOpenChange={(open) => {
            if (open) dismissOthers();
            setComputerPickerOpen(open);
          }}
          onSelectComputer={(computerId) => {
            onSelectComputer(windowId, computerId);
          }}
          surface={() => containerRef.current}
          onAction={(action) => {
            runWindowOperation(manager.activateStatus(windowId, action));
          }}
        />
      </WindowFrame>
      <WindowResizeHandles
        enabled={resizable}
        frame={binding.frame}
        stacking={binding.stackingStyle}
        resizeProps={binding.resizeProps}
      />
    </>
  );
}

/** A window with no Computer: make one, or let the App use one the Team has. */
function NoComputerPicker({
  title,
  onChooseComputer,
  onNewComputer,
}: {
  title: string;
  onChooseComputer: (() => void) | undefined;
  onNewComputer: (() => void) | undefined;
}) {
  return (
    <StatusBarPicker
      noun="Computer"
      pluralNoun="choices"
      placeholder="Choose Computer"
      accessibleLabel="Choose Computer"
      icon={<Sigil name="computer" size={16} />}
      options={[
        ...(onNewComputer ? [{ id: "new", label: "New Computer" }] : []),
        { id: "allow", label: `Allow ${title} to use a Computer` },
      ]}
      value={null}
      onSelect={(choice) => {
        if (choice === "new") onNewComputer?.();
        else onChooseComputer?.();
      }}
    />
  );
}

function updateWords(notReloaded: boolean, narrow: boolean) {
  if (notReloaded) return "Not reloaded";
  return narrow ? "Update ready" : "New version available";
}

/** Reload for a window the update left behind, or one with a newer Release. */
function windowReload({
  manager,
  launch,
  nextLaunch,
  onReloadStuck,
  run,
}: {
  manager: ReturnType<typeof createAppWindowManager>;
  launch: AppLaunchDescriptor;
  nextLaunch: AppLaunchDescriptor | null | undefined;
  onReloadStuck: ((windowId: string) => Promise<void>) | undefined;
  run: (operation: Promise<unknown>, failure: string) => void;
}) {
  const { windowId } = launch;
  const failure = "could not be reloaded";
  if (onReloadStuck)
    return () => {
      run(onReloadStuck(windowId), failure);
    };
  if (!nextLaunch || nextLaunch.releaseId === launch.releaseId)
    return undefined;
  return () => {
    run(manager.replace(windowId, nextLaunch), failure);
  };
}

/**
 * One window's status bar, owned by the shell like its title bar: the
 * window's Computer first (only the person changes it, here), then the items
 * the App declared as data. The shell renders every item with Caps pieces and
 * hands the person's use back to the App. Release availability shares this
 * existing footer instead of competing with App navigation in the header.
 * Reload sits beside the App's far-end readouts. A narrow bar, on a phone or in
 * a small desktop window, keeps one row: a shorter notice takes precedence over
 * low-priority readouts such as Inkcap's file count and language, never over
 * the App's save state or Reload.
 */
export function WindowStatusBar({
  chromeRef: footerRef,
  projection,
  onSelectComputer,
  onAction,
  surface,
  computerPickerOpen,
  onComputerPickerOpenChange,
  onReload,
  notReloaded = false,
  onChooseComputer,
  onNewComputer,
  grip,
  windowWidth,
}: {
  /** Overflow target for the App's published views. */
  chromeRef?: ((node: HTMLSpanElement | null) => void) | undefined;
  projection: AppWindowProjection;
  onSelectComputer: (computerId: string) => void;
  onAction: (action: AppStatusAction) => void;
  /** The App's own surface, which UI opened from the bar is placed against. */
  surface?: () => HTMLElement | null;
  computerPickerOpen?: boolean;
  onComputerPickerOpenChange?: (open: boolean) => void;
  /** Uses the window manager's ordinary, veto-respecting replacement. */
  onReload?: (() => void) | undefined;
  /** An update this window stopped waiting for: Reload says so. */
  notReloaded?: boolean;
  /** With no Computer granted, opens the App's permissions to grant one. */
  onChooseComputer?: (() => void) | undefined;
  /** Opens the host's New Computer form. */
  onNewComputer?: (() => void) | undefined;
  /** The resize grip, offered while the window can be resized by hand. */
  grip?: ReactNode;
  /** The window's own width in pixels, which is the bar's. */
  windowWidth?: number;
}) {
  const chromeRef = hasWindowViews(projection.navigation)
    ? footerRef
    : undefined;
  const popover = useLayer("popover");
  const dismissOthers = useDismissOverlays();
  const narrow = useNarrowBar(windowWidth);
  const { computers, title } = projection.launch;
  const items = projection.statusItems;
  const opening = windowIsOpening(projection.status);
  if (
    computers === undefined &&
    items.length === 0 &&
    !onReload &&
    chromeRef === undefined
  ) {
    // While the App opens, an empty bar holds the footer's height so the
    // window does not jump when the readouts arrive. A window that can be
    // resized keeps an empty bar too, so its grip is always there.
    if (!opening && grip === undefined) return null;
    return (
      <AppStatusBar
        className="tourtois-window-status-bar"
        grip={grip}
        {...(grip === undefined ? { "aria-hidden": true } : {})}
      />
    );
  }
  const anchorFor = (key: HTMLElement): AppStatusAction["anchor"] => {
    const origin = surface?.()?.getBoundingClientRect();
    if (!origin) return undefined;
    const rect = key.getBoundingClientRect();
    return {
      start: Math.max(0, rect.left - origin.left),
      width: Math.max(0, rect.width),
    };
  };
  const render = (item: AppStatusItemData) => (
    <AppStatusControl
      key={item.id}
      item={item}
      container={popover}
      onMenuOpen={dismissOthers}
      onUse={(key, optionId) => {
        let action: AppStatusAction = { itemId: item.id };
        if (optionId !== undefined) action = { ...action, optionId };
        const anchor = key === null ? undefined : anchorFor(key);
        if (anchor !== undefined) action = { ...action, anchor };
        onAction(action);
      }}
    />
  );
  // A narrow bar drops low-priority text from either end.
  const shown = items.filter(
    (item) => !(narrow && item.kind === "text" && item.priority === "low"),
  );
  const end = shown.filter((item) => item.end === true);
  const start = shown.filter((item) => item.end !== true);
  const appReadouts = end.length === 0 ? undefined : end.map(render);
  // One Computer is not a choice, so the picker of Computers appears from two.
  let attachment: ReactNode;
  if (computers === undefined || computers.length === 1) attachment = undefined;
  else if (computers.length === 0)
    attachment = (
      <NoComputerPicker
        title={title}
        onChooseComputer={onChooseComputer}
        onNewComputer={onNewComputer}
      />
    );
  else
    attachment = (
      <StatusBarPicker
        {...(computerPickerOpen === undefined
          ? {}
          : { open: computerPickerOpen })}
        {...(onComputerPickerOpenChange === undefined
          ? {}
          : { onOpenChange: onComputerPickerOpenChange })}
        noun="Computer"
        pluralNoun="Computers"
        accessibleLabel={`Choose Computer for ${title}`}
        icon={<Sigil name="computer" size={16} />}
        options={computers.map((computer) => ({
          id: computer.computerId,
          label: computer.name,
        }))}
        value={launchComputerId(projection.launch.href)}
        emptyMessage="No Computers are granted to this App"
        disabled={opening}
        onSelect={onSelectComputer}
      />
    );
  return (
    <AppStatusBar
      className="tourtois-window-status-bar"
      aria-label={`${title} status`}
      grip={grip}
      attachment={attachment}
      end={
        onReload ? (
          <span className="flex min-w-0 items-center gap-md">
            {appReadouts}
            <AppStatusItem>
              <span role="status">{updateWords(notReloaded, narrow)}</span>
              <StatusBarChip
                label="Reload"
                aria-label={`Reload ${title}`}
                onClick={onReload}
              />
            </AppStatusItem>
          </span>
        ) : (
          appReadouts
        )
      }
    >
      {start.length === 0 ? undefined : start.map(render)}
      {chromeRef === undefined ? null : (
        <span ref={chromeRef} className="caps-window-secondary" />
      )}
    </AppStatusBar>
  );
}
