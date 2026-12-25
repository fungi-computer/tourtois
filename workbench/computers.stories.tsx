import { readComputerFailure } from "@fungi.computer/agar/computer";
import { Toaster } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES } from "../src/app-toast.js";
import type { Story, StoryDefault } from "@ladle/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import {
  OysterComputers,
  type OysterComputersPort,
  type StopAgreement,
} from "../src/OysterComputers.js";
import { SettingsWindow } from "../src/SettingsWindow.js";
import type { SettingsLocation } from "../src/settings-routes.js";
import "./workbench.css";

export default { title: "Desktop / Computers" } satisfies StoryDefault;

const ids = defineIdFamily({
  family: "computer",
  version: 1,
  kinds: { computer: { prefix: "computer" } },
});
const computers = [
  {
    computerId: ids.computer.generate(),
    name: "Studio",
    size: "default" as const,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    computerId: ids.computer.generate(),
    name: "Travel laptop",
    size: "small" as const,
    createdAt: 2,
    updatedAt: 2,
  },
];
const first = computers[0];
const tooLarge = {
  paths: Array.from(
    { length: 20 },
    (_, index) =>
      `/workspace/footage/2026-12-${String(index + 1).padStart(2, "0")}/camera-a-master.mov`,
  ),
  total: 23,
};

function computerStory(
  host:
    | "frozen"
    | "frozen-unsaved"
    | "frozen-loses-files"
    | "unsaved-files"
    | "failed-files"
    | "standalone"
    | "hub"
    | "team-off"
    | "queued"
    | "made-room"
    | "pool-full"
    | "start-refused",
): Story {
  const Story: Story = () => {
    const [client] = useState(
      () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    );
    const [location, setLocation] = useState<SettingsLocation | null>({
      category: "computers",
    });
    const [readback, setReadback] = useState<boolean | null>(null);
    const [port] = useState(() => {
      const internet = new Map<string, boolean>();
      const awake = new Map<string, boolean>();
      let selected = first.computerId;
      const shared: OysterComputersPort = {
        list: () => Promise.resolve({ computers, nextOffset: null }),
        create: () => Promise.resolve(first),
        start: async () => {
          if (host === "start-refused")
            throw await readComputerFailure(
              Response.json(
                {
                  error: "boot_failed",
                  reason: "The Computer ran out of disk space.",
                },
                { status: 503 },
              ),
            );
        },
        internetAccess: (id) => Promise.resolve(internet.get(id) ?? true),
        setInternetAccess: (id, enabled) => {
          internet.set(id, enabled);
          return Promise.resolve(enabled);
        },
        keepAwake: (id) => Promise.resolve(awake.get(id) ?? false),
        setKeepAwake: (id, enabled) => {
          awake.set(id, enabled);
          return Promise.resolve(enabled);
        },
        ...(host === "standalone" ||
        host === "frozen" ||
        host === "frozen-unsaved" ||
        host === "frozen-loses-files"
          ? {
              selection: {
                selected: () => Promise.resolve(selected),
                select: (id: string) => {
                  const computer = computers.find(
                    (row) => row.computerId === id,
                  );
                  if (computer === undefined)
                    return Promise.reject(new Error("Unknown Computer"));
                  selected = computer.computerId;
                  return Promise.resolve(computer);
                },
              },
            }
          : {
              idleMetered: true as const,
              sizePrices: {
                small: "$0.015 an hour",
                default: "$0.03 an hour",
                large: "$0.06 an hour",
              },
              egressPolicy: () =>
                Promise.resolve(
                  host === "team-off"
                    ? ("team-disabled" as const)
                    : ("enabled" as const),
                ),
            }),
      };
      if (host === "unsaved-files")
        return {
          ...shared,
          state: (id: string) =>
            Promise.resolve(
              id === first.computerId
                ? {
                    state: "running" as const,
                    runtimeId: "fixture",
                    unsavedFiles: tooLarge,
                  }
                : {
                    state: "sleeping" as const,
                    reason:
                      "Your files were saved, except: /workspace/disk.img.",
                    unsavedFiles: { paths: ["/workspace/disk.img"], total: 1 },
                  },
            ),
          stop: () => Promise.resolve({ kind: "stopped" as const }),
        };
      if (host === "failed-files") {
        const unsavedFiles = {
          paths: [
            "/workspace/shop/data/orders.sqlite",
            "/workspace/shop/data/orders.sqlite-wal",
            "/workspace/shop/src/checkout/prices.ts",
          ],
          total: 3,
          failed: 3,
        };
        return {
          ...shared,
          state: (id: string) =>
            Promise.resolve(
              id === first.computerId
                ? {
                    state: "running" as const,
                    runtimeId: "fixture",
                    unsavedFiles,
                  }
                : { state: "sleeping" as const },
            ),
          // A build keeps writing, so every save leaves another list behind.
          stop: (_id: string, agreed?: StopAgreement) =>
            Promise.resolve(
              agreed?.losingOthers === true
                ? { kind: "stopped" as const }
                : {
                    kind: "loses-files" as const,
                    runtimeId: "fixture",
                    unsavedFiles:
                      agreed === undefined
                        ? unsavedFiles
                        : {
                            paths: [
                              "/workspace/shop/data/orders.sqlite",
                              "/workspace/shop/data/orders.sqlite-wal",
                              "/workspace/shop/dist/assets/index-b71f.js",
                              "/workspace/shop/dist/assets/vendor-09ce.js",
                            ],
                            total: 4,
                            failed: 4,
                          },
                    confirmation:
                      agreed === undefined ? "list-one" : "list-two",
                    repeated: agreed !== undefined,
                  },
            ),
        };
      }
      if (
        host === "frozen" ||
        host === "frozen-unsaved" ||
        host === "frozen-loses-files"
      )
        return {
          ...shared,
          state: (id: string) =>
            Promise.resolve(
              id === first.computerId
                ? {
                    state: "running" as const,
                    unresponsive: true,
                    runtimeId: "fixture",
                  }
                : { state: "sleeping" as const },
            ),
          stop: () => Promise.resolve({ kind: "stopped" as const }),
          restart: async () => {
            if (host === "frozen-unsaved")
              return {
                kind: "unsaved" as const,
                lastSavedAt: Date.now() - 12 * 60_000,
              };
            if (host === "frozen-loses-files")
              return {
                kind: "loses-files" as const,
                unsavedFiles: tooLarge,
                confirmation: "fixture",
                repeated: false,
              };
            await new Promise((resolve) => setTimeout(resolve, 2000));
            throw await readComputerFailure(
              Response.json(
                { error: "computer_unresponsive" },
                { status: 503 },
              ),
            );
          },
        };
      if (host === "made-room")
        return {
          ...shared,
          state: (id: string) =>
            Promise.resolve(
              id === first.computerId
                ? {
                    state: "sleeping" as const,
                    reason:
                      "a paying Team needed the room on its full server, so it was put to sleep. Your files were saved. Programs that were running have ended. Start it again when you like: it starts when there is room, and with added credit it goes first.",
                  }
                : { state: "sleeping" as const },
            ),
        };
      // A full host: Studio's start waits behind two others.
      return host === "pool-full"
        ? {
            ...shared,
            state: (id: string) =>
              Promise.resolve(
                id === first.computerId
                  ? {
                      state: "sleeping" as const,
                      reason:
                        "Scratch pool full: stopped VM vm-prod-1, the biggest writer with 15032385536 bytes (14.00 GiB) allocated; pool has 12 GiB free, below its 20 GiB safety floor. Saved Workspace files are retained; scratch data and running processes were lost.",
                    }
                  : { state: "sleeping" as const },
              ),
          }
        : host === "queued"
          ? {
              ...shared,
              state: (id: string) =>
                Promise.resolve(
                  id === first.computerId
                    ? { state: "queued" as const, position: 3 }
                    : { state: "sleeping" as const },
                ),
              stop: () => Promise.resolve({ kind: "stopped" as const }),
            }
          : shared;
    });
    return (
      <QueryClientProvider client={client}>
        <div className="tourtois-study" data-computer-host={host}>
          <Toaster id={WORKBENCH_NOTICES} closeButton />
          <SettingsWindow
            location={location}
            sections={["computers"]}
            onNavigate={setLocation}
            apps={[]}
            appCount={0}
            onAccepted={() => Promise.resolve()}
            desktopSettings={{
              readGill: () => Promise.reject(new Error("Not used")),
              addGill: () => Promise.reject(new Error("Not used")),
              removeGill: () => Promise.reject(new Error("Not used")),
            }}
            desktopConsentReadyAt={0}
            onClosed={() => {
              setLocation(null);
            }}
            restoreFocus={false}
            ports={{
              computers: () => (
                <>
                  <OysterComputers
                    teamId={host}
                    port={port}
                    onChanged={() => {
                      setReadback(null);
                    }}
                  />
                  {/* Proof scaffolding for the Internet access readback; the queued story shows only the real settings. */}
                  {host === "queued" ||
                  host === "made-room" ||
                  host === "pool-full" ||
                  host === "frozen" ||
                  host === "frozen-unsaved" ||
                  host === "frozen-loses-files" ||
                  host === "unsaved-files" ? null : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void port
                            .internetAccess(first.computerId)
                            .then(setReadback);
                        }}
                      >
                        Read back Studio
                      </button>
                      <output aria-label="Studio Internet access readback">
                        {readback === null
                          ? "Not read"
                          : readback
                            ? "On"
                            : "Off"}
                      </output>
                    </>
                  )}
                </>
              ),
            }}
          />
        </div>
      </QueryClientProvider>
    );
  };
  return Story;
}

export const Standalone = computerStory("standalone");
export const Hub = computerStory("hub");
export const HubTeamOff = computerStory("team-off");
export const HubQueued = computerStory("queued");

export const HubMadeRoom = computerStory("made-room");

export const HubPoolFull = computerStory("pool-full");

export const HubStartRefused = computerStory("start-refused");

export const Frozen = computerStory("frozen");

export const FrozenUnsaved = computerStory("frozen-unsaved");

export const FrozenLosesFiles = computerStory("frozen-loses-files");

export const UnsavedFiles = computerStory("unsaved-files");

export const FailedFiles = computerStory("failed-files");
