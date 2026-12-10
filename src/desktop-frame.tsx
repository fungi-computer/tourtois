import { MushroomMark } from "./MushroomMark.js";

/**
 * The desktop's menu bar with nothing in it yet: the Sigil, a slot for the
 * Team's name, and one status line. The Hub's document draws it as static
 * markup (`desktopFrameMarkup`), the Hub draws it while the shell is delivered,
 * and the real menu bar replaces it with the Sigil and name where they already
 * are. The name's slot is reserved from the first frame (a skeleton until the
 * Team read lands), so the name arriving moves nothing, and the status line
 * stays empty until a wait is long enough to need one.
 */
export function DesktopFrameBar({
  teamName,
  status,
}: {
  teamName: string | null;
  status: string;
}) {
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
      <span className="tourtois-frame-status" role="status">
        {status}
      </span>
    </header>
  );
}
