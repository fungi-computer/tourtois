import { MushroomMark } from "./MushroomMark.js";

/**
 * The desktop's menu bar with nothing in it yet: the Sigil, the Team's name
 * when it is known, and one status line. The Hub draws it while the shell is
 * delivered, and the shell draws it while it connects, so the real menu bar
 * replaces it with the Sigil and name where they already are.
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
        {teamName === null ? null : (
          <span className="tourtois-team-name truncate">{teamName}</span>
        )}
      </span>
      <span className="tourtois-frame-status" role="status">
        {status}
      </span>
    </header>
  );
}
