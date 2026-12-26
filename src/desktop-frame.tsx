import { MushroomMark } from "./MushroomMark.js";

/** What a desktop load says until a later step knows better. */
export const openingDesktopWords = "Opening your desktop…";

/**
 * The desktop's menu bar with nothing in it yet: the Sigil and a slot for the
 * Team's name. The Hub's document draws it as static markup
 * (`desktopFrameMarkup`), the Hub draws it while the shell is delivered, and
 * the real menu bar replaces it with the Sigil and name where they already
 * are. The name's slot is reserved from the first frame (a skeleton until the
 * Team read lands), so the name arriving moves nothing.
 */
export function DesktopFrameBar({ teamName }: { teamName: string | null }) {
  return (
    <header className="tourtois-desktop-menu" aria-label="Application menu bar">
      <span className="tourtois-frame-team">
        <MushroomMark />
        {teamName === null ? (
          <span className="tourtois-frame-name-skeleton" aria-hidden="true" />
        ) : (
          <span className="tourtois-team-name tourtois-frame-name truncate">
            {teamName}
          </span>
        )}
      </span>
    </header>
  );
}

/**
 * The one line over the desktop's outline that names the wait. It lies over
 * the tiles in a box of its own, so no words move them. Empty words draw
 * nothing and keep the live region, for the next words to be read out.
 */
export function DesktopFrameWait({ words }: { words: string }) {
  return (
    <div className="tourtois-frame-wait" role="status">
      {words === "" ? null : <span>{words}</span>}
    </div>
  );
}
