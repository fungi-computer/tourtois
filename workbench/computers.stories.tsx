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
} from "../src/OysterComputers.js";
import { SystemSettings } from "../src/SystemSettings.js";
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

function computerStory(
  host:
    | "frozen"
    | "standalone"
    | "hub"
    | "team-off"
    | "queued"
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
        ...(host === "standalone" || host === "frozen"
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
      if (host === "frozen")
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
          stop: () => Promise.resolve(),
          restart: async () => {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            throw await readComputerFailure(
              Response.json(
                { error: "computer_unresponsive" },
                { status: 503 },
              ),
            );
          },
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
            }
          : shared;
    });
    return (
      <QueryClientProvider client={client}>
        <div className="tourtois-study" data-computer-host={host}>
          <Toaster id={WORKBENCH_NOTICES} closeButton />
          <SystemSettings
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
                  host === "pool-full" ||
                  host === "frozen" ? null : (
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

export const HubPoolFull = computerStory("pool-full");

export const HubStartRefused = computerStory("start-refused");

export const Frozen = computerStory("frozen");
