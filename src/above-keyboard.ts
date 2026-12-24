/**
 * Keep the desktop in the part of the screen the on-screen keyboard leaves
 * free, so a message box at the bottom of an App stays in view while typing.
 *
 * iPhone Safari never resizes a page for its keyboard. It only shrinks the
 * visual viewport and slides it down the page, and only this top-level
 * document can see that: an App's frame is not told. The root therefore takes
 * the visual viewport's own height and place, and every frame inside it
 * follows. Chrome on Android resizes the page itself
 * (`interactive-widget=resizes-content` in the host's viewport tag), which
 * leaves nothing covered here.
 */
export function keepAboveKeyboard(root: HTMLElement): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  const { position, top, height, minHeight } = root.style;
  const release = () => {
    Object.assign(root.style, { position, top, height, minHeight });
  };
  const follow = () => {
    // Pinch zoom also shrinks the visual viewport; the person moves that one.
    if (viewport.scale > 1.01) return;
    const covered =
      document.documentElement.clientHeight - Math.round(viewport.height);
    if (covered < 1) {
      release();
      return;
    }
    Object.assign(root.style, {
      position: "relative",
      top: `${String(viewport.offsetTop)}px`,
      height: `${String(viewport.height)}px`,
      minHeight: "0px",
    });
  };
  viewport.addEventListener("resize", follow);
  viewport.addEventListener("scroll", follow);
  follow();
  return () => {
    viewport.removeEventListener("resize", follow);
    viewport.removeEventListener("scroll", follow);
    release();
  };
}
