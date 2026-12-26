import { Sigil } from "@fungi.computer/sigils";
import { firstLaunchFrame } from "./window-session.js";

/**
 * A first launch's wait for its Grove window, drawn where that window will
 * open: floating in the workspace's `bounds`, or all of it on a phone. The
 * live region stays mounted so the words are read out as they change.
 */
export function FirstChatWait({
  words,
  phone,
  bounds,
}: {
  words: string | null;
  phone: boolean;
  bounds: Readonly<{ width: number; height: number }>;
}) {
  const frame = phone ? null : firstLaunchFrame(bounds);
  return (
    <div role="status" style={{ display: "contents" }}>
      {words === null ? null : (
        <div
          className="tourtois-first-chat-wait"
          data-first-chat-wait
          style={
            frame === null
              ? { inset: 0 }
              : {
                  left: frame.x,
                  top: frame.y,
                  width: frame.width,
                  height: frame.height,
                }
          }
        >
          <header>
            <Sigil name="chat" />
            Grove
          </header>
          <p>{words}</p>
        </div>
      )}
    </div>
  );
}
