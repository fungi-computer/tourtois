import { toast } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_STANDING } from "./app-toast.js";

/** `waiting` is a window that moves once the Team's move lets it. */
export type ReloadResult = "moved" | "waiting" | "stayed";

/** How the notice acts on the desktop it speaks for. */
export type NoticeDesktop = Readonly<{
  windowIds: () => readonly string[];
  /** Replace one window, asking its App first. */
  reloadWindow: (windowId: string) => Promise<ReloadResult>;
  reloadPage: () => void;
}>;

const toastId = "workbench-selection";

const words = {
  waiting: {
    title: "Fungi was updated",
    description: "Open windows reload by themselves when the update is ready.",
  },
  stuck: {
    title: "Fungi was updated and some windows have not reloaded.",
    description: undefined,
  },
  stale: {
    title: "Fungi was updated",
    description: "Reload to finish updating this desktop.",
  },
} as const;

/** Where the desktop's one notice is shown. */
export type NoticeSurface = Readonly<{
  show: (
    notice: Readonly<{
      title: string;
      description: string | undefined;
      reload: (() => void) | undefined;
    }>,
  ) => void;
  hide: () => void;
}>;

/** A toast shown under the id of one still leaving is lost: each gets its own. */
let toasts = 0;
const standingToastId = () => `${toastId}-${String(toasts)}`;

const standingToast: NoticeSurface = {
  show: ({ title, description, reload }) => {
    toast(title, {
      id: standingToastId(),
      toasterId: WORKBENCH_STANDING,
      duration: Infinity,
      closeButton: true,
      dismissible: true,
      description,
      action: reload
        ? {
            label: "Reload",
            onClick: (event) => {
              // The notice stays and changes: closed and reopened under one id,
              // it would be lost.
              event.preventDefault();
              reload();
            },
          }
        : undefined,
    });
  },
  hide: () => {
    toast.dismiss(standingToastId());
    toasts += 1;
  },
};

/**
 * The one notice the whole desktop shows about an update, however many windows
 * it holds, and which of them are stuck.
 */
export function createSelectionNotices(
  desktop: NoticeDesktop,
  surface: NoticeSurface = standingToast,
) {
  const waiting = new Set<string>();
  let stuck: ReadonlySet<string> = new Set();
  let staleShell = false;
  let shown: keyof typeof words | undefined;
  /** The person asked for the page: it goes once the last window has moved. */
  let pageWanted = false;
  const listeners = new Set<() => void>();

  const reloadWindow = async (windowId: string) => {
    if ((await desktop.reloadWindow(windowId)) === "stayed")
      set(windowId, "gave-up");
  };
  // Together: an App that asks its person first holds up no other window.
  const reload = {
    /** Every window that stopped trying. */
    stuck: async () => {
      await Promise.all([...stuck].map(reloadWindow));
    },
    /**
     * The page goes last: every window is replaced first, which is how its App
     * saves what is unsent. An App that keeps its window keeps the page too.
     */
    stale: async () => {
      const results = await Promise.all(
        desktop.windowIds().map(desktop.reloadWindow),
      );
      pageWanted = results.includes("waiting") && !results.includes("stayed");
      if (results.every((result) => result === "moved")) desktop.reloadPage();
    },
  };

  const render = () => {
    let next: keyof typeof words | undefined;
    if (stuck.size > 0) next = "stuck";
    else if (waiting.size > 0) next = "waiting";
    else if (staleShell) next = "stale";
    // Said once: a notice the person closed stays closed until it changes.
    if (next === shown) return;
    shown = next;
    if (next === undefined) {
      surface.hide();
      return;
    }
    const { title, description } = words[next];
    surface.show({
      title,
      description,
      reload:
        next === "waiting"
          ? undefined
          : () => {
              void reload[next]().finally(render);
            },
    });
  };

  const set = (windowId: string, notice: "waiting" | "gave-up" | "settled") => {
    waiting.delete(windowId);
    if (notice === "waiting") waiting.add(windowId);
    if (stuck.has(windowId) !== (notice === "gave-up")) {
      const next = new Set(stuck);
      if (notice === "gave-up") next.add(windowId);
      else next.delete(windowId);
      stuck = next;
      for (const listener of listeners) listener();
    }
    render();
    if (pageWanted && waiting.size === 0 && stuck.size === 0) {
      pageWanted = false;
      void reload.stale();
    }
  };

  return {
    set,
    staleShell: (): void => {
      staleShell = true;
      render();
    },
    /** The directory names the running shell again: nothing to reload for. */
    currentShell: (): void => {
      staleShell = false;
      pageWanted = false;
      render();
    },
    /** Forget the windows that are closed. */
    keep: (live: ReadonlyMap<string, string>): void => {
      for (const windowId of [...waiting, ...stuck])
        if (!live.has(windowId)) set(windowId, "settled");
    },
    reloadWindow,
    /** The windows that stopped trying, each of which says so itself. */
    stuck: () => stuck,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
