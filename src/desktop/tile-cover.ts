/**
 * Whether windows hide a desktop tile completely: every sampled point of its
 * card, the centre and four inset corners, is drawn by something outside it. A
 * window over only part of the tile leaves it visible. The desktop sits under
 * the windows, so the element at a point is the window above it, if any.
 */
export function tileCovered(card: HTMLElement): boolean {
  const box = card.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return false;
  const inset = Math.min(8, box.width / 4, box.height / 4);
  const points = [
    [box.left + box.width / 2, box.top + box.height / 2],
    [box.left + inset, box.top + inset],
    [box.right - inset, box.top + inset],
    [box.left + inset, box.bottom - inset],
    [box.right - inset, box.bottom - inset],
  ] as const;
  return points.every(([x, y]) => {
    const top = card.ownerDocument.elementFromPoint(x, y);
    return top !== null && !card.contains(top);
  });
}
