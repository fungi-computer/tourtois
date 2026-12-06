import { StatusBarGrip } from "@fungi.computer/caps/blocks/app-status-bar";
import type {
  CSSProperties,
  DOMAttributes,
  KeyboardEvent,
  ReactNode,
} from "react";
import type { ResizeEdge } from "@fungi.computer/maosaico";

const edges: readonly ResizeEdge[] = [
  "top",
  "right",
  "bottom",
  "left",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
];

/** Only a shown, floating window that is not maximized has handles; a phone has none. */
export const canResizeByHand = (window: {
  floating: boolean;
  zoomed: boolean;
  phone: boolean;
  hidden: boolean;
}) => window.floating && !window.zoomed && !window.phone && !window.hidden;

/** A minimized window, or one with no frame in the layout, is not shown. */
export const isWindowHidden = (status: string, visible: boolean) =>
  status === "minimized" || !visible;

/** The title tooltip of a resizable window names the keyboard route to resize it. */
export const titleTip = (
  title: string,
  subtitle: string | undefined,
  resizable: boolean,
): { title?: string } =>
  resizable
    ? {
        title: `${subtitle ? `${title} · ${subtitle}` : title}. Resize with Alt+Shift+arrow keys.`,
      }
    : {};

/** Distance a keyboard resize moves an edge. */
const KEYBOARD_RESIZE_STEP = 16;

/**
 * Alt+Shift+arrow resizes the focused window from its bottom-right corner:
 * right and down grow it, left and up shrink it. Ctrl+Alt+Shift is a GNOME
 * workspace shortcut, so there is no second chord.
 */
export function keyboardResize(
  event: KeyboardEvent,
  resizeBy: (edge: ResizeEdge, dx: number, dy: number) => void,
): boolean {
  if (!event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey)
    return false;
  const step = KEYBOARD_RESIZE_STEP;
  const delta =
    event.key === "ArrowRight"
      ? [step, 0]
      : event.key === "ArrowLeft"
        ? [-step, 0]
        : event.key === "ArrowDown"
          ? [0, step]
          : event.key === "ArrowUp"
            ? [0, -step]
            : null;
  if (!delta) return false;
  const [dx = 0, dy = 0] = delta;
  resizeBy("bottom-right", dx, dy);
  event.preventDefault();
  return true;
}

/**
 * Eight invisible hit zones laid over a floating window's frame, in the window
 * layer beside the window rather than inside it. They sit in a 4px ring outside
 * the window, reaching at most 2px in, so they never cover the App, its
 * scrollbar or the title bar's buttons. They show only a resize cursor;
 * Maosaico owns the geometry.
 */
export function WindowResizeHandles({
  enabled,
  frame,
  stacking,
  resizeProps,
}: {
  /** See `canResizeByHand`. */
  enabled: boolean;
  /** The window's frame, in the window layer's coordinates. */
  frame: { x: number; y: number; width: number; height: number };
  /** The window's own stacking, from Maosaico; the zones sit just above it. */
  stacking: Pick<CSSProperties, "zIndex">;
  resizeProps: DOMAttributes<HTMLElement>;
}) {
  if (!enabled) return null;
  return (
    <div
      aria-hidden="true"
      className="tourtois-resize-zones"
      style={{
        ...stacking,
        left: frame.x,
        top: frame.y,
        width: frame.width,
        height: frame.height,
        pointerEvents: "none",
      }}
    >
      {edges.map((edge) => (
        <div
          key={edge}
          {...resizeProps}
          className="tourtois-resize-handle"
          data-resize-edge={edge}
        />
      ))}
    </div>
  );
}

/**
 * The visible resize grip at the footer's far end, for a window that can be
 * resized by hand. It takes the same resize props as the edge zones and names
 * the bottom-right corner.
 */
export const resizeGrip = (
  enabled: boolean,
  resizeProps: DOMAttributes<HTMLElement>,
): ReactNode =>
  enabled ? (
    <StatusBarGrip {...resizeProps} data-resize-edge="bottom-right" />
  ) : undefined;
