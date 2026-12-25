import type { Story, StoryDefault } from "@ladle/react";
import { useEffect, useState } from "react";
import { failureMessage } from "@fungi.computer/agar/errors";
import { ReadmeFrame } from "../../../packages/caps/workbench/readme-frame.js";
import { Desktop } from "./desktop-frame.js";
import { createDesktopFixture } from "./fixtures.js";
import {
  windowSessionSchema,
  type WindowPlacement,
} from "../src/window-session.js";

export default { title: "Desktop" } satisfies StoryDefault;

const desktopFixture = createDesktopFixture("hero");
const phoneFixture = createDesktopFixture("hero");
function Scene({
  phone = false,
  fixture,
}: {
  phone?: boolean;
  fixture: ReturnType<typeof createDesktopFixture>;
}) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error>();
  useEffect(() => {
    let active = true;
    const key = "fungi.grove.layout.v1";
    const previous = localStorage.getItem(key);
    localStorage.setItem(
      key,
      JSON.stringify({
        agentRailOpen: false,
        listRailOpen: false,
        listWidth: 320,
      }),
    );
    const frames: Readonly<Record<string, WindowPlacement>> = phone
      ? { grove: { x: 0, y: 0, width: 390, height: 800 } }
      : {
          grove: { x: 8, y: 8, width: 400, height: 752 },
          prints: { x: 416, y: 8, width: 856, height: 372 },
          inkcap: { x: 416, y: 388, width: 424, height: 372 },
          shed: { x: 848, y: 388, width: 424, height: 372 },
        };
    const value = windowSessionSchema.parse({
      tiled: phone,
      active: "grove",
      windows: Object.entries(frames).map(([surfaceId, frame]) => ({
        surfaceId,
        frame,
        floats: false,
        minimized: false,
      })),
    });
    void fixture.storage
      .read("windows")
      .then((previous) =>
        fixture.storage.write({
          key: "windows",
          scope: "member",
          basedOn: previous.member?.revision ?? null,
          value,
        }),
      )
      .then(
        () => {
          if (active) setReady(true);
        },
        (cause: unknown) => {
          if (active)
            setError(
              new Error(
                failureMessage(
                  "Desktop window session could not be seeded",
                  cause,
                ),
                { cause },
              ),
            );
        },
      );
    return () => {
      active = false;
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    };
  }, [fixture, phone]);
  if (error) throw error;
  return ready ? (
    <ReadmeFrame>
      <Desktop fixture={fixture} clean teamName="Fernwood Garden Co." />
    </ReadmeFrame>
  ) : null;
}
export const ReadmeDesktop: Story = () => <Scene fixture={desktopFixture} />;
ReadmeDesktop.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 1280,
  readme: {
    height: 800,
    ready: [
      ".tourtois-app-pane[aria-label=Grove] textarea",
      ".tourtois-app-pane[aria-label=Prints] img",
      ".tourtois-app-pane[aria-label=Inkcap] .inkcap-editor pre",
      ".tourtois-app-pane[aria-label=Shed] canvas",
    ],
    files: [
      "apps/tourtois/docs/media/desktop.png",
      "packages/oyster/docs/media/readme-desktop-1280.png",
      "packages/oyster/docs/media/desktop-light.png",
    ],
  },
};
export const ReadmePhone: Story = () => <Scene phone fixture={phoneFixture} />;
ReadmePhone.meta = {
  mockDate: "2026-12-05T09:20:00Z",
  width: 390,
  readme: {
    height: 844,
    ready: ".tourtois-app-pane[aria-label=Grove] textarea",
    files: [
      "apps/tourtois/docs/media/desktop-phone.png",
      "packages/oyster/docs/media/readme-desktop-390.png",
    ],
  },
};

ReadmeDesktop.msw = desktopFixture.handlers;
ReadmePhone.msw = phoneFixture.handlers;
