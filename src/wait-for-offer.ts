/** Resolves when the window's offered Computers list the Computer, or after `ms`. */
export function waitForOffer(
  appWindows: Readonly<{
    read: () => Readonly<{
      windows: readonly Readonly<{
        windowId: string;
        launch: Readonly<{
          computers?: readonly Readonly<{ computerId: string }>[] | undefined;
        }>;
      }>[];
    }>;
    subscribe: (listener: () => void) => () => void;
  }>,
  windowId: string,
  computerId: string,
  ms = 5_000,
): Promise<void> {
  const offered = () =>
    appWindows
      .read()
      .windows.find((item) => item.windowId === windowId)
      ?.launch.computers?.some((item) => item.computerId === computerId) ??
    false;
  return new Promise((resolve) => {
    if (offered()) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const stop = appWindows.subscribe(() => {
      if (offered()) finish();
    });
    const timer = setTimeout(finish, ms);
  });
}
