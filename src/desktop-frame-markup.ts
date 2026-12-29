import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DesktopSkeleton,
  defaultLayoutSnapshot,
  skeletonPlacementStyles,
} from "./desktop/desktop-skeleton.js";
import {
  DesktopFrameBar,
  DesktopFrameWait,
  openingDesktopWords,
} from "./desktop-frame.js";

/**
 * `DesktopFrameBar` with no Team name and the wait's first words, as static
 * HTML: the Hub's document paints it from its first byte, so the page is a
 * desktop frame that names its wait before any script runs. A test holds it
 * equal to the components' own markup.
 */
export function desktopFrameMarkup(): string {
  return renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      createElement(DesktopFrameBar, { teamName: null }),
      createElement(DesktopFrameWait, { words: openingDesktopWords }),
    ),
  );
}

/**
 * The first frame's own boxes, for the time before the sheet is in: the same
 * rules as chrome.css, shell.css and Caps' skeleton and launcher grid, with
 * the tokens' default values behind them. They sit in a layer of their own
 * that is declared before the sheet's, so every rule of the sheet wins once
 * it is there; a browser test holds the frame's boxes and colors equal
 * before and after. Caps' own classes are named only inside the frame, so no
 * other page takes a default from here. A frame that waited for its sheet
 * left one empty page on screen at each change of address.
 */
const token = {
  base: "var(--color-base-100,var(--frame-base))",
  bar: "var(--color-base-200,var(--frame-bar))",
  plate: "var(--color-base-300,var(--frame-plate))",
  radius: "var(--radius-box,.375rem)",
  field: "var(--radius-field,.375rem)",
};
const desktopFrameLayer = `@layer desktop-frame{${[
  ":root{--frame-base:#eff1f5;--frame-bar:#e6e9ef;--frame-plate:#dce0e8;--frame-ink:#4c4f69;--frame-rule:oklab(.863735 .000299331 -.0133835)}",
  "@media(prefers-color-scheme:dark){:root{--frame-base:#1e1e2e;--frame-bar:#181825;--frame-plate:#11111b;--frame-ink:#cdd6f4;--frame-rule:oklab(.308358 .00556234 -.0271489)}}",
  `[data-desktop-placeholder]{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;font:16px/1.5 system-ui,sans-serif;background:${token.base};color:var(--color-base-content,var(--frame-ink))}`,
  "[data-desktop-placeholder] *{box-sizing:border-box;margin:0;padding:0}",
  `.tourtois-desktop-menu{display:flex;align-items:center;flex:0 0 3rem;height:3rem;gap:.25rem;padding:0 .5rem;font-size:12px;background:${token.bar};box-shadow:inset 0 1px 0 rgb(255 255 255/.24),inset 0 -1px 0 var(--frame-rule)}`,
  ".tourtois-frame-team{display:inline-flex;align-items:center;gap:.25rem;min-width:2rem;height:2rem}",
  ".tourtois-frame-wait{position:absolute;inset-inline:0;top:50%;z-index:1;display:flex;justify-content:center;height:2rem;transform:translateY(-50%);pointer-events:none}",
  `.tourtois-frame-wait>span{display:flex;align-items:center;justify-content:center;width:17rem;max-width:calc(100% - 2rem);height:2rem;font-size:.875rem;white-space:nowrap;background:${token.base};border:1px solid ${token.plate};border-radius:${token.field}}`,
  ".tourtois-frame-team svg{flex:none;width:16px;height:16px}",
  `.tourtois-frame-name-skeleton{flex:none;width:7.5rem;height:12px;border-radius:${token.field};background:${token.plate};opacity:.7}`,
  "@media(min-width:541px){.tourtois-desktop-menu{flex-basis:2rem;height:2rem}}",
  "@media(max-width:540px){.tourtois-desktop-menu{gap:0}.tourtois-desktop-menu>.tourtois-frame-team{justify-content:center}.tourtois-frame-name-skeleton{display:none}}",
  "@media(max-width:380px){.tourtois-desktop-menu{padding-inline:0}}",
  "@media(pointer:coarse){.tourtois-desktop-menu>.tourtois-frame-team{flex-shrink:0;min-inline-size:2.75rem}}",
  ".tourtois-desktop-skeleton{position:absolute;inset:16px}",
  ".tourtois-desktop-stage{position:relative}",
  "@media(min-width:1100px){.tourtois-desktop-stage{max-inline-size:76rem;margin-inline:auto}}",
  ".tourtois-desktop-tile{position:absolute;min-width:0}",
  `.tourtois-gill-skeleton{height:100%;display:flex;flex-direction:column;gap:.5rem;overflow:hidden;padding:.75rem;border:1px solid ${token.plate};border-radius:${token.radius};background:${token.base}}`,
  ".tourtois-gill-skeleton[data-headerless]{padding:1rem}",
  ".tourtois-gill-skeleton-header{display:flex;align-items:center;height:2.75rem;flex-shrink:0}",
  "@media(pointer:coarse){.tourtois-gill-skeleton-header{height:3.5rem}}",
  `[data-desktop-placeholder] .skeleton{display:block;background:${token.plate};border-radius:${token.field}}`,
  ".tourtois-skeleton-title{width:6rem;height:1rem}",
  ".tourtois-skeleton-fill{width:100%;height:100%;border-radius:inherit}",
  ".tourtois-skeleton-label{width:3.5rem;height:1lh;margin-inline:auto}",
  ".tourtois-rows-skeleton{display:flex;flex-direction:column;gap:.125rem}",
  ".tourtois-row-skeleton{height:2rem;flex-shrink:0}",
  ".tourtois-launcher-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(4.5rem,1fr));gap:.75rem .5rem;list-style:none}",
  "[data-desktop-placeholder] .caps-app-grid-item{display:grid;width:100%;min-width:0;align-content:center;justify-items:center;gap:.5rem;padding:.125rem;border-radius:.375rem}",
  `[data-desktop-placeholder] .caps-app-grid-icon{display:grid;place-items:center;width:4rem;height:4rem;border:1px solid ${token.plate};border-radius:calc(${token.radius}*1.75);background:${token.base};box-shadow:0 1px 2px rgb(0 0 0/.06)}`,
  "[data-desktop-placeholder] .caps-app-grid-label{max-width:100%;overflow:hidden;font-size:.875rem}",
  "@media(max-width:640px){.tourtois-launcher-grid{grid-template-columns:repeat(3,minmax(0,1fr));row-gap:.25rem}[data-desktop-placeholder] .caps-app-grid-icon{width:3.5rem;height:3.5rem}.tourtois-gill-skeleton{padding-inline:1rem;gap:0}}",
  "@media(min-width:1100px){.tourtois-launcher-grid{grid-template-columns:repeat(auto-fit,6rem);justify-content:center;padding-block:1rem}[data-desktop-placeholder] .caps-app-grid-icon{width:5rem;height:5rem}}",
].join("")}}`;

/**
 * Head styles for the first paint. Canvas fallbacks match Stipe's default
 * Latte/Mocha base-100 tokens; the active token takes over with the sheet.
 * Media queries resolve the browser's scheme before any script runs. The
 * skeleton's tiles are placed here too, so its markup has no style attributes.
 */
export const desktopFrameStyles = `${desktopFrameLayer}html,body{height:100%;margin:0;background:var(--color-base-100,#eff1f5)}@media(prefers-color-scheme:dark){html,body{background:var(--color-base-100,#1e1e2e)}}.tourtois-document-desktop{position:relative;flex:1;min-height:0;overflow:hidden}.tourtois-document-desktop .tourtois-desktop-skeleton{animation:none}.tourtois-document-desktop [data-desktop-columns="1"]{display:none}@media(max-width:540px){.tourtois-document-desktop [data-desktop-columns="1"]{display:block}.tourtois-document-desktop [data-desktop-columns="4"]{display:none}}${[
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
