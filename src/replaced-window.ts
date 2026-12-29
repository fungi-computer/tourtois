import type { AppLaunchDescriptor, AppWindowManager } from "./app-windows.js";

/**
 * Replace a window and say whether it moved, without waiting for it to open: a
 * window behind the others opens only when shown.
 */
export function replacedWindow(
  appWindows: AppWindowManager,
  current: Readonly<{ windowId: string; generation: number }>,
  next: AppLaunchDescriptor,
): Promise<boolean> {
  const moved = () =>
    appWindows
      .read()
      .windows.find((window) => window.windowId === current.windowId)
      ?.generation !== current.generation;
  return new Promise((resolve, reject) => {
    const stop = appWindows.subscribe(() => {
      if (!moved()) return;
      stop();
      resolve(true);
    });
    void appWindows.replace(current.windowId, next).then(
      () => {
        stop();
        resolve(moved());
      },
      (cause: unknown) => {
        stop();
        reject(cause instanceof Error ? cause : new Error(String(cause)));
      },
    );
  });
}
