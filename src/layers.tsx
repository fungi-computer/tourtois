import { OverlayRoot } from "@fungi.computer/caps/components/overlay-root";
import { MaosaicoLayers, useLayer } from "@fungi.computer/maosaico";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

function OverlayContainers({
  children,
  subscribeDismiss,
}: {
  children?: ReactNode;
  subscribeDismiss: (listener: () => void) => () => void;
}) {
  const popover = useLayer("popover");
  const dialog = useLayer("dialog");
  const toast = useLayer("toast");
  const tooltip = useLayer("tooltip");
  const containers = useMemo(
    () => ({ popover, dialog, toast, tooltip }),
    [popover, dialog, toast, tooltip],
  );
  return (
    <OverlayRoot containers={containers} subscribeDismiss={subscribeDismiss}>
      {children}
    </OverlayRoot>
  );
}

const DismissContext = createContext<() => void>(() => undefined);

/**
 * Close every transient popover through the overlay dismiss channel. A window
 * bar calls this as one of its popovers opens, so two never stack.
 */
export function useDismissOverlays(): () => void {
  return useContext(DismissContext);
}

const windows = '[data-maosaico-layer="windows"]';

/**
 * Whether focus landing in an App's frame is the person's doing. A click in a
 * frame is invisible to this document except as the pointer moving onto the
 * frame (this document sees it enter the frame element, then nothing) or on
 * a window, and Tab into a frame leaves a key press with nothing focused here
 * after it. A key pressed while no menu is open ends what the pointer said
 * before: a resting pointer is reported again when a menu changes the layout
 * under it. With a menu open the pointer keeps its word, because moving on
 * inside a frame is not reported before the click there. An App that focuses itself while it loads must not close a menu
 * the person just opened. The menu keeps the keyboard too: focus goes back to
 * where it was in this document.
 */
const menuOpen = () =>
  document.querySelector('[data-maosaico-layer="popover"] [data-open]') !==
  null;

function usePersonDrivenFocus(): () => boolean {
  const overFrame = useRef(false);
  const tabbed = useRef(false);
  const heldFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let pointerAt: string | null = null;
    const pointer = (event: PointerEvent) => {
      const at = `${String(event.clientX)},${String(event.clientY)}`;
      const still = event.type === "pointerover" && at === pointerAt;
      pointerAt = at;
      if (still) return;
      overFrame.current =
        event.target instanceof Element &&
        event.target.closest(`iframe, ${windows}`) !== null;
      tabbed.current = false;
    };
    const key = (event: KeyboardEvent) => {
      if (!menuOpen()) overFrame.current = false;
      tabbed.current = event.key === "Tab";
    };
    const focused = (event: FocusEvent) => {
      // A Tab that lands on something here did not lead into an App.
      if (!(event.target instanceof HTMLIFrameElement)) tabbed.current = false;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(`iframe, ${windows}`) === null
      )
        heldFocus.current = event.target;
    };
    document.addEventListener("pointerover", pointer, true);
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("focusin", focused, true);
    return () => {
      document.removeEventListener("pointerover", pointer, true);
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("focusin", focused, true);
    };
  }, []);
  return useCallback(() => {
    const person = overFrame.current || tabbed.current;
    tabbed.current = false;
    if (!person) {
      const held = heldFocus.current;
      if (menuOpen())
        setTimeout(() => {
          // The browser is still handing the keyboard to the frame while this
          // window blurs. Focus set before that ends only looks right in this
          // document: the keys keep going to the App.
          if (held?.isConnected !== true || !menuOpen()) return;
          window.focus();
          held.focus({ preventScroll: true });
        });
    }
    return person;
  }, []);
}

/** Tourtois composes Caps portal destinations with Maosaico's ordered roots. */
export function TourtoisLayers({ children }: { children?: ReactNode }) {
  const personDriven = usePersonDrivenFocus();
  const dismissal = useMemo(() => {
    const listeners = new Set<() => void>();
    return {
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      dismiss: () => {
        for (const listener of listeners) listener();
      },
    };
  }, []);
  const onDismiss = useCallback(() => {
    if (personDriven()) dismissal.dismiss();
  }, [personDriven, dismissal]);
  return (
    <MaosaicoLayers onDismiss={onDismiss}>
      <DismissContext.Provider value={dismissal.dismiss}>
        <OverlayContainers subscribeDismiss={dismissal.subscribe}>
          {children}
        </OverlayContainers>
      </DismissContext.Provider>
    </MaosaicoLayers>
  );
}
