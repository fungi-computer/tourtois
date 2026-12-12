import { z } from "zod";

/**
 * The last arranged desktop's tile boxes, kept in browser storage so the next
 * load can draw skeletons where the real tiles will land. A disposable cache of
 * the layout read's own result, never authority: the live read always wins.
 */
const tileKind = z.enum(["launcher", "rows", "surface"]);
const snapshotSchema = z.strictObject({
  version: z.literal(1),
  columns: z.number().int().min(1).max(4),
  tiles: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(200),
        kind: tileKind,
        col: z.number().int().min(0).max(3),
        w: z.number().int().min(1).max(4),
        y: z.number().min(0).max(100_000),
        height: z.number().min(1).max(100_000),
        /** The card's own content height, before neighbours even it out. */
        natural: z.number().min(1).max(100_000),
        /** Launcher icon tiles that were on screen. */
        count: z.number().int().min(0).max(200),
      }),
    )
    .max(24),
});
export type LayoutSnapshot = z.output<typeof snapshotSchema>;
export type SnapshotTile = LayoutSnapshot["tiles"][number];

const keyFor = (scope: string) => `tourtois:desktop-snapshot:v1:${scope}`;

/** A readable snapshot, or null when none was stored or storage is unavailable. */
export function readLayoutSnapshot(
  scope: string,
  storage?: Pick<Storage, "getItem">,
): LayoutSnapshot | null {
  let value: unknown;
  try {
    const text = (storage ?? localStorage).getItem(keyFor(scope));
    if (text === null) return null;
    value = JSON.parse(text);
  } catch (cause) {
    console.warn("Desktop snapshot unreadable", cause);
    return null;
  }
  const parsed = snapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Store the arranged desktop's boxes; a refusal only costs the next skeleton. */
export function writeLayoutSnapshot(
  scope: string,
  snapshot: LayoutSnapshot,
  storage?: Pick<Storage, "setItem">,
): void {
  try {
    (storage ?? localStorage).setItem(keyFor(scope), JSON.stringify(snapshot));
  } catch (cause) {
    console.warn("Desktop snapshot not stored", cause);
  }
}
