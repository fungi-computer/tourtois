import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DesktopSkeleton,
  defaultLayoutSnapshot,
  skeletonPlacementStyles,
} from "./desktop/desktop-skeleton.js";
import { DesktopFrameBar } from "./desktop-frame.js";

/**
 * `DesktopFrameBar` with no Team name and no status, as static HTML: the Hub's
 * document paints it from its first byte, so the page is a desktop frame
 * before any script runs. A test holds it equal to the component's own
 * markup.
 */
export function desktopFrameMarkup(): string {
  return renderToStaticMarkup(
    createElement(DesktopFrameBar, { teamName: null, status: "" }),
  );
}

/**
 * Head styles for the first paint. Canvas fallbacks match Stipe's default
 * Latte/Mocha base-100 tokens; the active token takes over with the sheet.
 * Media queries resolve the browser's scheme before any script runs. The
 * skeleton's tiles are placed here too, so its markup has no style attributes.
 */
export const desktopFrameStyles = `html,body{height:100%;margin:0;background:var(--color-base-100,#eff1f5)}@media(prefers-color-scheme:dark){html,body{background:var(--color-base-100,#1e1e2e)}}.tourtois-document-desktop{position:relative;flex:1;min-height:0;overflow:hidden}.tourtois-document-desktop .tourtois-desktop-skeleton{animation:none}.tourtois-document-desktop [data-desktop-columns="1"]{display:none}@media(max-width:540px){.tourtois-document-desktop [data-desktop-columns="1"]{display:block}.tourtois-document-desktop [data-desktop-columns="4"]{display:none}}${[
  false,
  true,
]
  .map((phone) =>
    skeletonPlacementStyles(
      defaultLayoutSnapshot(phone),
      ".tourtois-document-desktop",
    ),
  )
  .join("")}`;

/**
 * The existing L3 skeleton, rendered on the server at both responsive sizes.
 * CSS chooses the same 540px breakpoint as TeamTourtois before JavaScript.
 * Colors and materials come from the Caps token sheet.
 * The Hub retains this HTML in a template through its React mount rather
 * than adding a second skeleton renderer to the Team's browser bundle.
 */
export function desktopSkeletonMarkup(): string {
  return `<div class="tourtois-document-desktop" aria-hidden="true">${[
    false,
    true,
  ]
    .map((phone) =>
      renderToStaticMarkup(
        createElement(DesktopSkeleton, {
          snapshot: defaultLayoutSnapshot(phone),
          placement: "sheet",
        }),
      ),
    )
    .join("")}</div>`;
}
