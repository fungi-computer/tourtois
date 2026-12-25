/**
 * Take the keyboard back from the App in this slot, when it is the App in use.
 *
 * An App sends the leader chord by message, so one in the background can send
 * it without a key press. Only the App whose frame holds the focus at that
 * moment is answered; else the App the person is typing in would lose the
 * keyboard. The frame keeps focus until the leader list opens, so a fast next
 * key would otherwise be typed into the App instead of choosing a leader key.
 */
export function takeFocusFromApp(slot: HTMLElement): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLIFrameElement) || !slot.contains(active))
    return false;
  active.blur();
  return true;
}
