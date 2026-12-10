import {
  mushroomMarkPaths,
  mushroomMarkViewBox,
} from "./mushroom-mark-paths.js";

/** Selected softer-edge mark. Original trace and studies remain in Caps Ladle. */
export function MushroomMark() {
  return (
    <svg
      viewBox={mushroomMarkViewBox}
      fill="currentColor"
      role="img"
      aria-label="Fungi"
      className="tourtois-brand-mark"
    >
      {mushroomMarkPaths.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
