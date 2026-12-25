import { useCallback, useSyncExternalStore } from "react";
import {
  createDesktopNotices,
  type LiveNotice,
  type NoticeEntry as CenterEntry,
  type NoticeInput,
  type NoticeSourceInfo,
} from "@fungi.computer/agar/notices";
import type { StatusTone } from "@fungi.computer/caps/components/status";
import type {
  NoticeEntry,
  NoticeLive,
} from "@fungi.computer/caps/blocks/notice";
import { NoticeMenu } from "@fungi.computer/caps/blocks/notice-menu";
import { NoticeToaster } from "@fungi.computer/caps/blocks/notice-toaster";
import { StandingToaster } from "@fungi.computer/caps/components/standing-toaster";
import { useLayer } from "@fungi.computer/maosaico";

const DESKTOP_ID = "desktop";
const COMPLETIONS_ID = "desktop-completions";
const OYSTER_UPDATES_ID = "oyster-app-updates";

/** Values their builders fill in one property at a time. */
type NoticeDraft = { -readonly [K in keyof NoticeInput]: NoticeInput[K] };
type EntryDraft = { -readonly [K in keyof NoticeEntry]: NoticeEntry[K] };
type LiveDraft = { -readonly [K in keyof NoticeLive]: NoticeLive[K] };

const desktop = createDesktopNotices();
/** Toasts on screen now, by notice id; the history lives in the desktop's center. */
const live = new Map<string, LiveNotice>();
/** What the desktop's own notices do when the person uses one of their actions. */
const desktopActions = new Map<string, (actionId: string) => void>();
const listeners = new Set<() => void>();
let liveVersion = 0;

function changed(): void {
  liveVersion += 1;
  for (const listener of listeners) listener();
}
desktop.center.subscribe(changed);

const desktopDoor = desktop.app(
  { id: DESKTOP_ID, label: "Desktop" },
  ({ key, actionId }) => {
    desktopActions.get(key)?.(actionId);
  },
);

// Trusted desktop completions use the center's ordinary rate. The stricter
// App-to-desktop quota must not swallow a successful Retry after its error.
const completions = desktop.center.source(
  { id: COMPLETIONS_ID, label: "Desktop" },
  () => undefined,
);
// Host identity is chosen here, never from an App name or a frame message.
const oysterUpdates = desktop.center.source(
  { id: OYSTER_UPDATES_ID, label: "Oyster · App updates" },
  ({ key, actionId }) => {
    desktopActions.get(key)?.(actionId);
  },
);

function show(toast: LiveNotice | undefined): void {
  if (toast === undefined) return;
  live.set(toast.entryId, toast);
  changed();
}

/** What an App sends the desktop, minus actions: routing one back comes with the App chain. */
function withoutActions(notice: NoticeInput): NoticeInput {
  const copy: NoticeDraft = {
    ...notice,
  };
  delete copy.actions;
  return copy;
}

/** The App window's notice under this key is out of date: its toast goes. */
export function clearAppNotice(id: string, key: string): void {
  const raised = desktop.center
    .snapshot()
    .entries.some((entry) => entry.sourceId === id && entry.key === key);
  if (!raised) return;
  if (live.delete(desktop.app({ id, label: "" }).clear(key))) changed();
}

/** Close a window's door to the desktop when the window closes. */
export function releaseAppNotices(id: string): void {
  desktop.app({ id, label: "" }).dispose();
}

/**
 * Raise one App notice that reaches the desktop. `app` is who the shell knows
 * the window to be; an App's own words never name it. Errors and warnings are
 * always raised; a success or info notice over the App's rate is only kept in
 * the bell.
 */
export function showAppToast(app: NoticeSourceInfo, notice: NoticeInput): void {
  show(desktop.app(app).report(withoutActions(notice)));
}

/**
 * Raise a notice of the desktop's own. `onAction` answers the notice's action
 * ids, so a Retry can reach the thing that failed.
 */
export function reportDesktopNotice(
  notice: NoticeInput,
  onAction?: (actionId: string) => void,
  completed = false,
  source?: "oyster",
): void {
  if (notice.key !== undefined && onAction !== undefined)
    desktopActions.set(notice.key, onAction);
  if (completed) {
    if (notice.key !== undefined) clearDesktopNotice(notice.key);
    show((source === "oyster" ? oysterUpdates : completions).report(notice));
  } else
    show((source === "oyster" ? oysterUpdates : desktopDoor).report(notice));
}

/**
 * Keep a notice of the desktop's own in the bell without a toast: for a fault
 * that the desktop is already repairing and that stops nobody.
 */
export function recordDesktopNotice(
  notice: NoticeInput & { key: string },
  onAction: (actionId: string) => void,
): void {
  desktopActions.set(notice.key, onAction);
  desktopDoor.report(notice);
}

/** The desktop's notice under this key is fixed: its toast goes, its row stays resolved. */
export function clearDesktopNotice(key: string): void {
  const completed = desktop.center
    .snapshot()
    .entries.filter(
      (entry) =>
        (entry.sourceId === COMPLETIONS_ID ||
          entry.sourceId === OYSTER_UPDATES_ID) &&
        entry.key === key,
    );
  for (const entry of completed) live.delete(entry.id);
  completions.clear(key);
  oysterUpdates.clear(key);
  const id = desktopDoor.clear(key);
  desktopActions.delete(key);
  if (live.delete(id)) changed();
}

function dismiss(id: string): void {
  desktop.center.expire(id);
  if (live.delete(id)) changed();
}

function act(id: string, actionId: string): void {
  desktop.center.act(id, actionId);
  if (live.delete(id)) changed();
}

function entryView(entry: CenterEntry): NoticeEntry {
  const view: EntryDraft = {
    id: entry.id,
    tone: entry.tone,
    title: entry.title,
    count: entry.count,
    actions: entry.actions,
    at: entry.raisedAt,
    unread: !entry.read,
    resolved: entry.resolved,
    inert: entry.inert,
  };
  if (entry.cause !== undefined) view.cause = entry.cause;
  if (entry.reference !== undefined) view.reference = entry.reference;
  if (entry.sourceId !== DESKTOP_ID)
    view.source =
      entry.sourceIcon === undefined
        ? { label: entry.sourceLabel }
        : { label: entry.sourceLabel, icon: entry.sourceIcon };
  return view;
}

function liveView(toast: LiveNotice): NoticeLive {
  const view: LiveDraft = {
    id: toast.entryId,
    tone: toast.tone,
    title: toast.title,
    count: toast.count,
    actions: toast.actions,
    durationMs: toast.lifetimeMs,
  };
  if (toast.cause !== undefined) view.cause = toast.cause;
  if (toast.reference !== undefined) view.reference = toast.reference;
  // The desktop's own notices name no sender; an App's carries the shell's stamp.
  if (
    !toast.entryId.startsWith(`${DESKTOP_ID}\u0000`) &&
    !toast.entryId.startsWith(`${COMPLETIONS_ID}\u0000`)
  )
    view.source = { label: toast.sourceLabel };
  return view;
}

type Feed = Readonly<{
  entries: readonly NoticeEntry[];
  live: readonly NoticeLive[];
  unread: number;
  dotTone: StatusTone | null;
  busy: boolean;
}>;

let cached: { center: unknown; version: number; feed: Feed } | undefined;

function feed(): Feed {
  const center = desktop.center.snapshot();
  if (cached?.center === center && cached.version === liveVersion)
    return cached.feed;
  const next: Feed = {
    entries: center.entries.map(entryView),
    live: [...live.values()].map(liveView),
    unread: center.unread,
    dotTone: center.dotTone,
    busy: center.busy,
  };
  cached = { center, version: liveVersion, feed: next };
  return next;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A closed dialog can stay in the page, hidden. */
const openDialog =
  ':is([role="dialog"], [role="alertdialog"]):not([hidden], [data-closed])';

/**
 * Whether a host dialog is open over the desktop. The permission question and
 * Settings may be drawn by the host's own bundle, but always in this layer.
 */
function useDialogOpen(): boolean {
  const layer = useLayer("dialog");
  const watch = useCallback(
    (listener: () => void) => {
      const observer = new MutationObserver(listener);
      if (layer !== null)
        observer.observe(layer, {
          childList: true,
          subtree: true,
          attributeFilter: ["data-closed", "hidden"],
        });
      return () => {
        observer.disconnect();
      };
    },
    [layer],
  );
  return useSyncExternalStore(
    watch,
    () => layer?.querySelector(openDialog) != null,
    () => false,
  );
}

/**
 * The desktop's toasts: Apps' desktop-reach notices and the desktop's own.
 * Toasts draw above dialogs, so an App's notice waits while one is open: its
 * words could cover a permission question, or answer it for the owner.
 */
export function DesktopNoticeToaster() {
  const { live: all } = useSyncExternalStore(subscribe, feed, feed);
  const asking = useDialogOpen();
  // Host update notices remain visible over Settings, with their trusted stamp.
  const toasts = asking
    ? all.filter(
        (notice) =>
          notice.source === undefined ||
          notice.id.startsWith(`${OYSTER_UPDATES_ID}\u0000`),
      )
    : all;
  // One that stays must leave every window's composer free; the rest soon go.
  return (
    <>
      <NoticeToaster
        live={toasts.filter((notice) => notice.durationMs !== null)}
        onAction={act}
        onDismiss={dismiss}
      />
      <NoticeToaster
        live={toasts.filter((notice) => notice.durationMs === null)}
        onAction={act}
        onDismiss={dismiss}
        toaster={StandingToaster}
      />
    </>
  );
}

/** The menu bar's bell: the desktop's notice history, newest 50. */
export function DesktopNoticeMenu() {
  const { entries, unread, dotTone, busy } = useSyncExternalStore(
    subscribe,
    feed,
    feed,
  );
  return (
    <NoticeMenu
      entries={entries}
      unread={unread}
      dotTone={dotTone}
      busy={busy}
      showSource
      side="bottom"
      onOpenChange={(open) => {
        if (open) desktop.center.markAllRead();
      }}
      onAction={act}
      onClear={() => {
        desktop.center.clearHistory();
      }}
    />
  );
}
