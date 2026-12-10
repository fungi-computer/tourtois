import {
  mushroomMarkPaths,
  mushroomMarkViewBox,
} from "./mushroom-mark-paths.js";

/**
 * `DesktopFrameBar` with no Team name and no status, as static HTML: the Hub's
 * document paints it from its first byte, so the page is a desktop frame
 * before any script runs. A test holds it equal to the component's own
 * markup.
 */
export function desktopFrameMarkup(): string {
  const paths = mushroomMarkPaths
    .map((path) => `<path d="${path}"></path>`)
    .join("");
  return `<header class="tourtois-desktop-menu" aria-label="Application menu bar"><span class="tourtois-frame-team"><svg viewBox="${mushroomMarkViewBox}" fill="currentColor" role="img" aria-label="Fungi" class="tourtois-brand-mark">${paths}</svg><span class="tourtois-frame-name-skeleton" aria-hidden="true"></span></span><span class="tourtois-frame-status" role="status"></span></header>`;
}
