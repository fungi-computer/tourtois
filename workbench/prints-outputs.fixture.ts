import { recentOutputsGill } from "../../prints/backend/gills.js";
import type { DesktopGillTransport } from "../src/desktop/row-gill.js";

const computerId = "workbench-laptop";

/** The Launcher beside Prints' recent outputs, as a member would place them. */
export const printsOutputsLayout = {
  version: 1,
  items: [
    {
      id: "launcher",
      surfaceId: "tourtois",
      gillId: "launcher",
      size: "M",
      col: 0,
      row: 0,
    },
    {
      id: "outputs",
      surfaceId: "prints",
      gillId: "recent-outputs",
      size: "L",
      col: 2,
      row: 0,
      params: { computer: computerId },
    },
  ],
  launcher: { pinned: [], hidden: [] },
};

type Kind = "image" | "video" | "audio";
const outputs: readonly (readonly [Kind, string])[] = [
  ["image", "A lighthouse on a mossy cliff at dawn, soft fog rolling in"],
  ["video", "Paper boats drifting down a rain gutter"],
  ["audio", "Warm lo-fi loop with vinyl crackle"],
  ["image", "Portrait of a fox librarian, oil painting"],
  ["image", "Isometric greenhouse full of glowing mushrooms"],
  ["video", "A kite over a wheat field, handheld"],
  ["image", "Sunset over tiled rooftops"],
  ["audio", "Narration: the tide comes in at seven"],
  ["image", "Blueprint of a tiny wooden synthesizer"],
];

function page() {
  const items = outputs.map(([kind, prompt], index) => {
    const printId = `media_request_fixture_${String(index)}`;
    const sized = kind !== "audio";
    return {
      print: {
        printId,
        computerId,
        kind,
        prompt,
        model: "fixture",
        width: sized ? 1024 : null,
        height: sized ? 1024 : null,
        steps: null,
        durationSeconds: kind === "image" ? null : 4 + index,
        format: { image: "png", video: "webm", audio: "mp3" }[kind],
        bytes: 1024,
        costMilliunits: 0,
        actorKind: "member" as const,
        actorId: "workbench-person",
        derivedFrom: null,
        createdAt: Date.now() - (index + 1) * 3_600_000,
        source: "recorded" as const,
        schemaVersion: 1,
      },
      path: `/workspace/prints/${printId}.${kind}`,
      references: [],
      typed: { prompt, references: 0 },
      characters: [],
      style: null,
      stopped: false,
    };
  });
  return { items, next: null };
}

/** A drawn stand-in for a print, a different color for each path. */
function canvasFor(path: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable");
  let hue = 0;
  for (let index = 0; index < path.length; index += 1)
    hue += path.charCodeAt(index) * 47;
  const fill = context.createLinearGradient(0, 0, 256, 256);
  fill.addColorStop(0, `hsl(${String(hue % 360)} 60% 65%)`);
  fill.addColorStop(1, `hsl(${String((hue + 70) % 360)} 55% 28%)`);
  context.fillStyle = fill;
  context.fillRect(0, 0, 256, 256);
  context.fillStyle = "rgb(255 255 255 / 0.8)";
  context.beginPath();
  context.arc(70 + (hue % 100), 90, 34, 0, Math.PI * 2);
  context.fill();
  return canvas;
}

function image(path: string): Promise<Blob> {
  const canvas = canvasFor(path);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The fixture picture could not be drawn"));
    });
  });
}

/** The real Prints projection over fixture records, with in-browser media. */
export const printsOutputsGills = {
  requestGill: (input) =>
    recentOutputsGill.call(
      { id: input.viewId, params: input.params, after: input.after },
      () => Promise.resolve(page()),
    ),
  readGillMedia: (input) => image(input.path),
} satisfies Pick<DesktopGillTransport, "requestGill" | "readGillMedia">;
