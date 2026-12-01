import { PanelsTopLeft, PictureInPicture2 } from "lucide-react";
import { IconButton } from "@fungi.computer/caps/components/icon-button";

/**
 * The control every window's header carries while the desktop is tiled: it
 * floats the window over the tiles or tiles it again, and always works both
 * ways. Label, tooltip and pressed state follow the window's state.
 */
export function FloatToggle({
  floats,
  hidden,
  onChange,
}: {
  floats: boolean;
  /** A phone is always tiled and a floating desktop floats every window. */
  hidden: boolean;
  onChange: (floats: boolean) => void;
}) {
  if (hidden) return null;
  const label = floats ? "Tile this window" : "Float this window";
  return (
    <IconButton
      aria-label={label}
      title={label}
      aria-pressed={floats}
      icon={floats ? <PanelsTopLeft /> : <PictureInPicture2 />}
      onClick={() => {
        onChange(!floats);
      }}
    />
  );
}
