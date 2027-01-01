import shedManifest from "../../shed/package.json";
import printsManifest from "../../prints/package.json";
import groveManifest from "../../grove/package.json";
import type { DesktopMethods } from "../src/desktop-api.js";
import { NetworkRequestError } from "@fungi.computer/agar/errors";
import type { AppStorage } from "@fungi.computer/agar/storage";
import { AppError } from "@fungi.computer/agar";
import {
  createDesktopMethodsFixture,
  desktopCatalogFixture,
} from "./desktop-methods.fixture.js";
import workflowsManifest from "../../trellis/package.json";
import { appBackend as groveBackend } from "../../grove/backend/methods.js";
import { recentFilesGill } from "../../inkcap/backend/gills.js";
import { recentOutputsGill } from "../../prints/backend/gills.js";
import {
  printsOutputsGills,
  printsOutputsLayout,
} from "./prints-outputs.fixture.js";
import type { DesktopGillTransport } from "../src/desktop/row-gill.js";
import { createDesktopStorageFixture } from "./desktop-storage.fixture.js";
import {
  type AppDirectory,
  appAddressSchema,
} from "@fungi.computer/nacre/app-directory";
import { createQueryClient } from "@fungi.computer/agar/query";
import {
  defaultMemberAvatar,
  memberAvatarSchema,
  type MemberAvatar,
} from "@fungi.computer/sprite-zdog/avatar";
import { msw } from "@ladle/react";
import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GroveApp } from "../../grove/src/grove-app.js";
import { createGroveFixture } from "../../grove/workbench/fixtures.js";
import "@fungi.computer/parakeet/styles.css";
import { InkcapApp } from "../../inkcap/src/InkcapApp.js";
import {
  createInkcapFixture,
  projectPath,
} from "../../inkcap/workbench/fixtures.js";
import { MediaPane } from "../../prints/src/MediaPane.js";
import { createPrintsFixture } from "../../prints/workbench/fixtures.js";
import { createAppSurfaceCommandHost } from "@fungi.computer/nacre/command-host";
import { mountLocalCommands } from "./local-commands.js";
import { PagesDemo } from "./pages-demo.js";
import { mountCanvasFrame } from "./canvas-frame.js";
import type {
  AppBackHandler,
  AppNavigationActivationHandler,
  AppForwardHandler,
  AppRoot,
  AppStatusActionHandler,
  HostNavigation,
} from "@fungi.computer/agar";
import { ShedWorkspaceView } from "../../shed/src/shed-app.js";
import { TerminalPanel } from "../../shed/src/terminal-panel.js";
import { ReadmeFrame } from "../../../packages/caps/workbench/readme-frame.js";
import { ShedDataContext } from "../../shed/src/shed-data.js";
import {
  createShedFixture,
  fernwoodShowcase,
} from "../../shed/workbench/fixtures.js";
import { WorkflowEditor } from "../../trellis/src/editor/editor.js";
import {
  emptyDraft,
  memoryDraftStore,
} from "../../trellis/src/editor/draft-store.js";
import { groveApp, inkcapApp, printsApp } from "./app-manifests.fixture.js";
import {
  appCapabilityIds,
  appDeclarationSchema,
} from "@fungi.computer/puffball/app";
import * as Schema from "effect/Schema";
import type { TourtoisAppSurfaceHost } from "../src/app-surface.js";
import type { AppLaunchDescriptor } from "../src/app-windows.js";
import { commandScopeOf, launchComputerId } from "../src/app-launch.js";
import { workbenchPermission } from "./settings-fixtures.js";
import { buildAppDeclaration } from "@fungi.computer/agar/backend-declaration";
import { appBackend as chatBackend } from "../../grove/backend/methods.js";
const groveDeclaration = buildAppDeclaration(chatBackend, groveApp);

/** Canvas's one surface Gill, rendered by the App itself. */
const surfaceStoryGill = {
  view: "surface" as const,
  id: "board",
  title: "Board",
  desktop: { sizes: ["M" as const, "L" as const] },
};
/** Launcher beside Canvas's Board tile, as a member would arrange them. */
const surfaceStoryLayout = {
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
      id: "board",
      surfaceId: "canvas",
      gillId: "board",
      size: "L",
      col: 2,
      row: 0,
    },
  ],
  launcher: { pinned: [], hidden: [] },
};

/** A member's saved dashboard after removing every widget. */
const emptyDesktopLayout = {
  version: 1,
  items: [],
  launcher: { pinned: [], hidden: [] },
};

const computers = [
  {
    computerId: "workbench-laptop",
    name: "Workbench",
    size: "default",
    createdAt: 1,
    updatedAt: 1,
  },
  {
    computerId: "studio",
    name: "Studio",
    size: "default",
    createdAt: 1,
    updatedAt: 1,
  },
  {
    computerId: "travel-laptop",
    name: "Travel laptop",
    size: "default",
    createdAt: 1,
    updatedAt: 1,
  },
];

const mutation = z.object({
  target: appAddressSchema,
  expectedVersion: z.number(),
  command: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("set-grants"),
      changes: z.array(
        z.object({
          capability: z.enum(appCapabilityIds),
          grant: z
            .object({
              operations: z.array(z.string()),
              resources: z.union([
                z.literal("tenant-scope"),
                z.array(z.object({ kind: z.string(), id: z.string() })),
              ]),
            })
            .nullable(),
        }),
      ),
      artifactDigest: z.string().min(1),
      declaredOperationsDigest: z.string().min(1),
    }),
    z.object({
      kind: z.literal("select"),
      releaseId: z.string().min(1),
      surfaceRoute: z.string().nullable(),
    }),
    z.object({ kind: z.literal("reset") }),
  ]),
});

function appDirectory(
  withGames = false,
  withPages = false,
  withLayers = false,
  withWorkflows = false,
  computerChoice = false,
  withSurface = false,
  withSettings = false,
  withOutputs = false,
): AppDirectory["apps"] {
  const workflowsDeclaration = Schema.decodeUnknownSync(appDeclarationSchema)(
    workflowsManifest.fungi.app,
  );
  // The Release-declared Computer rights decide which Apps attach to one.
  const capabilities = new Map<string, readonly string[]>([
    ["inkcap", inkcapApp.capabilities],
    ["prints", printsApp.capabilities],
    ["shed", ["computer.execute"]],
    ["trellis", workflowsManifest.fungi.app.capabilities],
  ]);
  const declarations = new Map([
    [
      "shed",
      Schema.decodeUnknownSync(appDeclarationSchema)(shedManifest.fungi.app)
        .commands ?? [],
    ],
    [
      "inkcap",
      Schema.decodeUnknownSync(appDeclarationSchema)(inkcapApp).commands ?? [],
    ],
    [
      "prints",
      Schema.decodeUnknownSync(appDeclarationSchema)(printsManifest.fungi.app)
        .commands ?? [],
    ],
    [
      "grove",
      Schema.decodeUnknownSync(appDeclarationSchema)(groveManifest.fungi.app)
        .commands ?? [],
    ],
  ]);
  return [
    {
      appId: "inkcap",
      displayName: "Inkcap",
      icon: "inkcap",
      roles: ["files"],
    },
    {
      appId: "prints",
      displayName: "Prints",
      icon: "prints",
      roles: ["media"],
    },
    {
      appId: "grove",
      displayName: "Grove",
      icon: "chat",
      roles: ["inbox", "sessions"],
    },
    {
      appId: "shed",
      displayName: "Shed",
      icon: "computer",
      roles: ["terminal"],
    },
    ...(withWorkflows
      ? [
          {
            appId: "trellis",
            displayName: workflowsDeclaration.displayName ?? "Trellis",
            icon: workflowsDeclaration.icon ?? null,
            roles: [...workflowsDeclaration.roles],
          },
        ]
      : []),
    // The Games App ships separately; a Team that installed it fills `games`.
    ...(withGames
      ? [
          {
            appId: "games",
            displayName: "Games",
            icon: "games",
            roles: ["games"],
          },
        ]
      : []),
    // A two-page demo App that reports Back to its window chrome.
    ...(withPages
      ? [
          {
            appId: "pages",
            displayName: "Pages",
            icon: "read",
            roles: [],
          },
        ]
      : []),
    ...(withLayers
      ? Array.from({ length: 31 }, (_, index) => ({
          appId: `layer-${String(index + 1).padStart(2, "0")}`,
          displayName: `Layer ${String(index + 1).padStart(2, "0")}`,
          icon: "read",
          roles: [],
        }))
      : []),
    // A neutral App that declares one surface Gill and renders it itself.
    ...(withSurface
      ? [{ appId: "canvas", displayName: "Canvas", icon: "read", roles: [] }]
      : []),
    // The Settings App ships separately; a Team that has it fills `settings`.
    ...(withSettings
      ? [
          {
            appId: "terrarium",
            displayName: "Settings",
            icon: "settings",
            roles: ["settings"],
          },
        ]
      : []),
  ].map((app) => ({
    ...app,
    commands: [...(declarations.get(app.appId) ?? [])],
    gills:
      app.appId === "grove"
        ? [...(groveDeclaration.gills ?? [])]
        : app.appId === "inkcap" && computerChoice
          ? [recentFilesGill.declaration]
          : app.appId === "canvas"
            ? [surfaceStoryGill]
            : app.appId === "prints" && withOutputs
              ? [recentOutputsGill.declaration]
              : [],
    address: { kind: "default" as const, appId: app.appId },
    installationId: null,
    surfaceId: app.appId,
    releaseId: "workbench-release",
    override: null,
    authorityVersion: 1,
    enforcement: null,
    permission: workbenchPermission,
    handlers: [],
    declaredCapabilities: [...(capabilities.get(app.appId) ?? [])],
    availability: "available",
    surface: { stableRoute: "main" },
    surfacePath: `/workbench-apps/${app.appId}`,
  }));
}

const teamGitGrantCommand = z.object({
  expectedVersion: z.number().int().positive().nullable(),
  operations: z.array(z.string()),
  repositories: z.unknown(),
});

/** Mirror Hub's role projection: the choice, else the first App filling it. */
function fixtureRoles(
  listed: readonly { surfaceId: string; roles: readonly string[] }[],
  chosen: ReadonlyMap<string, string>,
) {
  return Object.fromEntries(
    [
      "inbox",
      "files",
      "media",
      "sessions",
      "terminal",
      "games",
      "settings",
    ].map((role) => {
      const fills = listed.filter((app) => app.roles.includes(role));
      const picked = fills.find((app) => app.surfaceId === chosen.get(role));
      const pick = picked ?? fills.at(0);
      return [
        role,
        { surfaceId: pick?.surfaceId ?? null, chosen: picked !== undefined },
      ];
    }),
  );
}

/** Network fixtures stay outside production: the shell uses its ordinary queries. */
/** The owner layout read answers late, as it does on a cold Team host. */
function slowLayout(methods: DesktopMethods, slow: boolean): DesktopMethods {
  if (!slow) return methods;
  let first = true;
  return {
    ...methods,
    call: async (...input) => {
      if (first) {
        first = false;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      return methods.call(...input);
    },
  };
}

export function createDesktopFixture(
  scenario:
    | "computer-choice"
    | "inbox-error"
    | "needs-update"
    | "trellis"
    | "workflows-missing-icon"
    | "unpublished-app"
    | "private-app"
    | "ready"
    | "empty"
    | "default-apps-preparing"
    | "unavailable"
    | "slow"
    | "slow-layout"
    | "desktop-unreadable"
    | "desktop-refresh-fails"
    | "layer-notices"
    | "stale-opening"
    | "mount-error"
    | "missing-session"
    | "fresh"
    | "fresh-no-model"
    | "no-agents"
    | "games"
    | "pages"
    | "surface"
    | "surface-error"
    | "first-launch"
    | "first-launch-late"
    | "first-launch-no-model"
    | "settings-app"
    | "settings-late"
    | "empty-desktop"
    | "layers"
    | "hero"
    | "live-chat"
    | "prints-outputs" = "ready",
  options: { storage?: AppStorage } = {},
) {
  const printsOutputs = scenario === "prints-outputs";
  // Grove's turns wait for a browser proof to drive them.
  const liveChat = scenario === "live-chat";
  // A fresh Team has its Apps but no conversations yet.
  const surfaced = scenario === "surface" || scenario === "surface-error";
  const unreadable = scenario === "desktop-unreadable";
  // A first launch opens Grove's window on setup; the empty variant is the
  // desktop after its owner removed every widget.
  const withSettings =
    scenario === "settings-app" || scenario === "settings-late";
  /** A new Team whose Settings App is still being set up. */
  let settingsPending = scenario === "settings-late";
  /** A new Team whose Grove is still being installed. */
  let grovePending = scenario === "first-launch-late";
  const firstLaunch =
    scenario === "first-launch" ||
    scenario === "first-launch-late" ||
    scenario === "first-launch-no-model" ||
    withSettings ||
    scenario === "empty-desktop";
  const noSessions =
    scenario === "default-apps-preparing" ||
    scenario === "empty" ||
    scenario === "fresh" ||
    scenario === "fresh-no-model" ||
    scenario === "no-agents" ||
    scenario === "games" ||
    firstLaunch;
  let apps = appDirectory(
    scenario === "games",
    scenario === "pages",
    scenario === "layers",
    scenario === "trellis" || scenario === "workflows-missing-icon",
    scenario === "computer-choice",
    surfaced,
    withSettings,
    printsOutputs,
  );
  const installed = () =>
    grovePending ? apps.filter((app) => app.surfaceId !== "grove") : apps;
  const chosenRoles = new Map<string, string>();
  let avatar: MemberAvatar = defaultMemberAvatar;
  let trackerGrant: {
    teamId: string;
    repository: string;
    branch: "main";
    provider: string;
    revision: number;
    consentedByUserId: string;
    consentedAt: number;
    state: "active" | "revoked";
  } | null = null;
  let teamGitGrants: {
    agentId: string;
    version: number;
    operations: string[];
    repositories: unknown;
  }[] = [];
  let recentUpdateAvailable = false;
  const gillListeners = new Set<() => Promise<void>>();
  const gills: DesktopGillTransport = {
    readGillMedia: printsOutputs ? printsOutputsGills.readGillMedia : undefined,
    requestGill(request) {
      if (printsOutputs && request.surfaceId === "prints")
        return printsOutputsGills.requestGill(request);
      if (scenario === "computer-choice" && request.surfaceId === "inkcap")
        return recentFilesGill.call(
          { id: request.viewId, params: request.params },
          () => Promise.resolve({ error: "not_granted" }),
        );
      return groveBackend.gill(
        {
          id: request.viewId,
          params: request.params,
          after: request.after,
          options: request.options,
        },
        {
          env: {
            INBOX: {
              async page({ after }) {
                const suffix =
                  after === null ? "" : `?after=${encodeURIComponent(after)}`;
                const response = await fetch(
                  `/api/teams/workbench/inbox${suffix}`,
                );
                if (!response.ok) throw new Error("Fixture Inbox read refused");
                return z.json().parse(await response.json());
              },
              visit: () =>
                Promise.reject(new Error("Gill reads must not visit")),
            },
          },
        },
        {
          scope: { kind: "standalone", tenant: "default" },
          computerId: null,
          actor: { kind: "member", memberId: "workbench-person" },
        },
      );
    },
    watchGillChanges(_input, onChanged) {
      gillListeners.add(onChanged);
      return Promise.resolve({
        close() {
          gillListeners.delete(onChanged);
          return Promise.resolve();
        },
      });
    },
  };
  // The surface story opens with Canvas's tile already placed.
  const seeded = surfaced
    ? { member: { value: surfaceStoryLayout, revision: 1 } }
    : scenario === "empty-desktop"
      ? { member: { value: emptyDesktopLayout, revision: 1 } }
      : printsOutputs
        ? { member: { value: printsOutputsLayout, revision: 1 } }
        : {};
  const storage =
    options.storage ??
    createDesktopStorageFixture(
      sessionStorage.getItem("tourtois-fixture:persist") === "1"
        ? { ...seeded, persist: sessionStorage }
        : seeded,
    );
  return {
    storage,
    methods: unreadable
      ? {
          // The host's connection drops as the desktop's layout is read; the
          // methods bridge reports a request that never arrived as this error.
          call: () => Promise.reject(new NetworkRequestError()),
        }
      : scenario === "desktop-refresh-fails"
        ? refreshFailure(
            createDesktopMethodsFixture(storage, () =>
              desktopCatalogFixture(apps, fixtureRoles(apps, chosenRoles)),
            ),
            storage,
          )
        : slowLayout(
            createDesktopMethodsFixture(storage, () =>
              // A new Team's Apps are not installed yet, so none has a widget.
              scenario === "default-apps-preparing"
                ? desktopCatalogFixture([], {})
                : desktopCatalogFixture(
                    installed(),
                    fixtureRoles(installed(), chosenRoles),
                  ),
            ),
            scenario === "slow-layout",
          ),
    gills,
    activateNewVersion: (appId = "inkcap") => {
      const app = apps.find((item) => item.appId === appId);
      if (!app) throw new Error("Inkcap fixture missing");
      app.releaseId = "workbench-release-next";
      app.authorityVersion += 1;
    },
    reset: () => {
      apps = appDirectory(
        scenario === "games",
        scenario === "pages",
        scenario === "layers",
        scenario === "trellis" || scenario === "workflows-missing-icon",
        scenario === "computer-choice",
        surfaced,
        withSettings,
        printsOutputs,
      );
      settingsPending = scenario === "settings-late";
      grovePending = scenario === "first-launch-late";
      chosenRoles.clear();
      avatar = defaultMemberAvatar;
      teamGitGrants = [];
      trackerGrant = null;
      recentUpdateAvailable = false;
    },
    host: () => {
      const host = createFixtureHost(
        scenario === "mount-error" || scenario === "surface-error",
        scenario === "missing-session",
        scenario === "computer-choice",
        scenario === "hero",
        scenario === "fresh-no-model" || scenario === "first-launch-no-model",
        firstLaunch,
        liveChat,
      );
      if (scenario !== "stale-opening") return host;
      return {
        ...host,
        mount: (...args: Parameters<typeof host.mount>) => {
          const selected = apps.find((app) => app.appId === args[1].appId);
          if (selected?.releaseId !== args[1].releaseId)
            throw new AppError(
              "The App selection changed during this request",
              { code: "SELECTION_CHANGED", retryable: false },
            );
          return host.mount(...args);
        },
      };
    },
    handlers: [
      msw.http.get("/api/account", () =>
        msw.HttpResponse.json({
          actor: {
            userId: "workbench-person",
            name: "Workbench Person",
            avatar,
          },
          providers: { email: true, github: false },
          sessions: [],
          reauthenticationRequired: false,
        }),
      ),
      msw.http.put("/api/account/avatar", async ({ request }) => {
        const parsed = memberAvatarSchema.safeParse(await request.json());
        if (!parsed.success) return new msw.HttpResponse(null, { status: 400 });
        avatar = parsed.data;
        return msw.HttpResponse.json(avatar);
      }),
      // This owner Settings scenario models an explicitly qualified environment.
      msw.http.get("/api/teams/workbench/closure", () =>
        msw.HttpResponse.json({
          team: {
            teamId: "workbench",
            name: "Workbench Team",
            handle: "workbench",
            ownerId: "workbench-person",
          },
          activated: true,
          state: "open",
          closedAt: null,
          requestId: null,
          protected: null,
          balance: {
            amount: "2383125",
            currency: { code: "USD", base: 10, exponent: 2 },
            scale: 5,
          },
          openInvoiceIds: [],
          canClose: true,
          waitingFor: [],
        }),
      ),
      msw.http.get("/api/teams/workbench/computers", () =>
        msw.HttpResponse.json({
          // The hero shot names its Computer as a Team would.
          computers:
            scenario === "hero"
              ? computers.map((computer) =>
                  computer.computerId === "workbench-laptop"
                    ? { ...computer, name: "fernwood-studio" }
                    : computer,
                )
              : computers,
          nextOffset: null,
        }),
      ),
      msw.http.get("/api/teams/workbench/inbox", () => {
        if (scenario === "unavailable" || scenario === "inbox-error")
          return msw.HttpResponse.json(
            { error: "Fixture resource unavailable" },
            { status: 503 },
          );
        const now = Date.now();
        const item = (
          agentId: string,
          title: string,
          state: "running" | "errored" | "done",
          minutes: number,
          index: number,
        ) => {
          const at = now - minutes * 60_000;
          const base = {
            agentId,
            sessionId:
              scenario === "missing-session" && index === 1
                ? "gone-session"
                : `${agentId}-${String(index)}`,
            title,
            createdAt: at,
            lastActivityAt: at,
            state,
          };
          return state === "running" ? base : { ...base, settledAt: at };
        };
        return msw.HttpResponse.json({
          items: noSessions
            ? []
            : [
                item(
                  "gardener",
                  "A planting plan for the courtyard",
                  "running",
                  0,
                  0,
                ),
                item("gardener", "Spring notes, collected", "errored", 10, 1),
                item("librarian", "Sketching the seed library", "done", 20, 2),
                item("maker", "The next small experiment", "done", 90, 3),
                item("librarian", "A quiet corner for ferns", "done", 1500, 4),
                ...(recentUpdateAvailable
                  ? [
                      item(
                        "maker",
                        "Updated while Apps were minimized",
                        "running",
                        0,
                        5,
                      ),
                    ]
                  : []),
              ],
          next: null,
          cursor: 0,
        });
      }),
      msw.http.get(
        "/api/teams/workbench/inbox/events",
        () =>
          new msw.HttpResponse(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode(": inbox\n\n"));
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
      ),
      msw.http.post("/api/teams/workbench/test/recent-update", () => {
        recentUpdateAvailable = true;
        for (const notify of gillListeners)
          void notify().catch((cause: unknown) => {
            console.error("Fixture Gill refresh failed", cause);
          });
        return new msw.HttpResponse(null, { status: 204 });
      }),
      msw.http.post("/api/teams/workbench/test/settings-ready", () => {
        settingsPending = false;
        return new msw.HttpResponse(null, { status: 204 });
      }),
      msw.http.post("/api/teams/workbench/test/grove-ready", () => {
        grovePending = false;
        return new msw.HttpResponse(null, { status: 204 });
      }),
      msw.http.get("/api/teams/workbench/apps", async () => {
        if (scenario === "slow") await msw.delay(2500);
        if (scenario === "unavailable")
          return msw.HttpResponse.json(
            { error: "Fixture resource unavailable" },
            { status: 503 },
          );
        const listed =
          scenario === "empty"
            ? []
            : scenario === "workflows-missing-icon"
              ? apps.map((app) =>
                  app.appId === "trellis" ? { ...app, icon: null } : app,
                )
              : scenario === "unpublished-app"
                ? apps.map((app) =>
                    app.appId === "inkcap"
                      ? {
                          ...app,
                          displayName: "Sketchbook",
                          icon: null,
                          roles: [],
                          availability: "unavailable" as const,
                          releaseId: null,
                          surface: null,
                        }
                      : app,
                  )
                : scenario === "private-app"
                  ? apps.map((app) =>
                      app.appId === "prints"
                        ? { ...app, surface: { stableRoute: null } }
                        : app,
                    )
                  : apps;
        const directory: AppDirectory = {
          actorIsTeamOwner: true,
          apps:
            scenario === "layer-notices"
              ? listed.map((app) =>
                  app.appId === "inkcap"
                    ? { ...app, availability: "unavailable" }
                    : app,
                )
              : listed,
          roles: fixtureRoles(listed, chosenRoles),
        };
        if (scenario === "default-apps-preparing") {
          directory.apps = [];
          directory.roles = {};
          directory.installing = [
            "Inkcap",
            "Prints",
            "Grove",
            "Shed",
            "Bazaar",
            "Trellis",
            "Bonsai",
          ].map((displayName) => ({
            installationId: `default:${displayName.toLowerCase()}`,
            displayName,
            state: "installing",
          }));
        }
        // A new Team, which the loading outline is drawn for: seven default Apps.
        if (scenario === "slow-layout")
          directory.installing = ["Bazaar", "Trellis", "Bonsai"].map(
            (displayName) => ({
              installationId: `default:${displayName.toLowerCase()}`,
              displayName,
              state: "installing",
            }),
          );
        if (settingsPending) {
          directory.apps = listed.filter((app) => app.appId !== "terrarium");
          directory.roles = fixtureRoles(directory.apps, chosenRoles);
          directory.installing = [
            {
              installationId: "default:terrarium",
              displayName: "Settings",
              state: "installing",
            },
          ];
        }
        if (grovePending) {
          directory.apps = listed.filter((app) => app.surfaceId !== "grove");
          directory.roles = fixtureRoles(directory.apps, chosenRoles);
          directory.installing = [
            {
              installationId: "default:grove",
              displayName: "Grove",
              state: "installing",
            },
          ];
        }
        if (scenario === "needs-update")
          directory.needsUpdate = [
            {
              installationId: "installation_workflows",
              appId: "app_trellis",
              displayName: "Trellis",
            },
          ];
        return msw.HttpResponse.json(directory);
      }),
      msw.http.put(
        "/api/teams/workbench/apps/roles/:role",
        async ({ params, request }) => {
          const role = z.string().min(1).parse(params.role);
          const parsed = z
            .object({ surfaceId: z.string().min(1).nullable() })
            .safeParse(await request.json());
          if (!parsed.success)
            return new msw.HttpResponse(null, { status: 400 });
          if (parsed.data.surfaceId === null) chosenRoles.delete(role);
          else chosenRoles.set(role, parsed.data.surfaceId);
          return msw.HttpResponse.json({
            roles: fixtureRoles(apps, chosenRoles),
          });
        },
      ),
      msw.http.post("/api/teams/workbench/apps", async ({ request }) => {
        const parsed = mutation.safeParse(await request.json());
        if (!parsed.success) return new msw.HttpResponse(null, { status: 400 });
        const { target, expectedVersion, command } = parsed.data;
        const app =
          target.kind === "default"
            ? apps.find((item) => item.appId === target.appId)
            : undefined;
        if (!app) return new msw.HttpResponse(null, { status: 404 });
        if (app.authorityVersion !== expectedVersion)
          return new msw.HttpResponse(null, { status: 409 });
        if (command.kind === "set-grants") {
          const authority = app.permission?.authority;
          if (app.permission === null || authority == null)
            return new msw.HttpResponse(null, { status: 409 });
          const changed = new Set(
            command.changes.map(({ capability }) => capability),
          );
          app.permission = {
            ...app.permission,
            authority: {
              ...authority,
              authorityVersion: authority.authorityVersion + 1,
              approvedGrants: [
                ...authority.approvedGrants.filter(
                  ({ capability }) => !changed.has(capability),
                ),
                ...command.changes.flatMap(({ capability, grant }) =>
                  grant === null
                    ? []
                    : [
                        {
                          capability,
                          capabilityApproved: true as const,
                          operations: grant.operations,
                          fingerprints: Object.fromEntries(
                            grant.operations.map((operation) => [
                              operation,
                              "workbench",
                            ]),
                          ),
                          resources: grant.resources,
                        },
                      ],
                ),
              ],
            },
          };
        } else if (command.kind === "select") {
          app.override = {
            releaseId: command.releaseId,
            surfaceRoute: command.surfaceRoute,
          };
          app.releaseId = command.releaseId;
        } else {
          app.override = null;
          app.releaseId = "workbench-release";
        }
        app.authorityVersion += 1;
        return msw.HttpResponse.json({
          kind: "accepted",
          receipt: { authorityVersion: app.authorityVersion },
          enforcement: null,
        });
      }),
      msw.http.all(
        "/api/teams/workbench/integrations/git",
        async ({ request }) => {
          if (request.method !== "GET") {
            if (!["POST", "DELETE"].includes(request.method))
              return new msw.HttpResponse(null, { status: 405 });
            await msw.delay(250);
            trackerGrant = {
              teamId: "workbench",
              repository: `tracker-${"a".repeat(64)}`,
              branch: "main",
              provider: "artifacts",
              revision: (trackerGrant?.revision ?? 0) + 1,
              consentedByUserId: "owner",
              consentedAt: Date.now(),
              state: request.method === "POST" ? "active" : "revoked",
            };
          }
          return msw.HttpResponse.json({ grant: trackerGrant });
        },
      ),
      msw.http.get("/api/teams/workbench/git/team/grants", () =>
        msw.HttpResponse.json({ grants: teamGitGrants }),
      ),
      msw.http.put(
        "/api/teams/workbench/git/team/grants/:agentId",
        async ({ request, params }) => {
          const parsed = teamGitGrantCommand.safeParse(await request.json());
          const agentId = z.string().safeParse(params.agentId);
          if (!parsed.success || !agentId.success)
            return new msw.HttpResponse(null, { status: 400 });
          const current = teamGitGrants.find(
            (grant) => grant.agentId === agentId.data,
          );
          if ((current?.version ?? null) !== parsed.data.expectedVersion)
            return new msw.HttpResponse(null, { status: 409 });
          teamGitGrants = teamGitGrants.filter(
            (grant) => grant.agentId !== agentId.data,
          );
          if (parsed.data.operations.length === 0)
            return msw.HttpResponse.json({ grant: null });
          const grant = {
            agentId: agentId.data,
            version: (current?.version ?? 0) + 1,
            operations: parsed.data.operations,
            repositories: parsed.data.repositories,
          };
          teamGitGrants.push(grant);
          return msw.HttpResponse.json({ grant });
        },
      ),
      // No workbench mutation may fall through to a real server.
      msw.http.all("/api/*", () =>
        msw.HttpResponse.json(
          { error: "This operation has no workbench fixture." },
          { status: 501 },
        ),
      ),
    ],
  };
}

/** An explicitly unattached host window; its launch also owns the child context. */
export function createInkcapComputerChoiceFixture() {
  const declaration = Schema.decodeUnknownSync(appDeclarationSchema)(inkcapApp);
  const launch: AppLaunchDescriptor = {
    windowId: "app:inkcap",
    surfaceId: "inkcap",
    installationId: null,
    appId: "inkcap",
    releaseId: "workbench-release",
    title: declaration.displayName ?? "Inkcap",
    href: "/apps/inkcap",
    openRequest: null,
    roles: declaration.roles,
    commands: declaration.commands ?? [],
    computers,
  };
  return {
    launch,
    icon: declaration.icon ?? null,
    host: createFixtureHost(false, false, true),
  };
}

/** Opens the Gardener conversation Grove's own timeline scenario provides. */
const heroGroveOpenRequest = {
  kind: "navigate" as const,
  requestId: "hero-open-gardener",
  params: [
    { key: "agent", value: "gardener" },
    { key: "session", value: "gardener-1" },
  ],
};

/** Production app components; only Computer capabilities and shell HTTP are local. */
function createFixtureHost(
  failMount: boolean,
  missingSession: boolean,
  computerChoice = false,
  hero = false,
  noModel = false,
  firstLaunch = false,
  liveChat = false,
): TourtoisAppSurfaceHost {
  const commands = createAppSurfaceCommandHost();
  return {
    // The workbench keeps no Agent browser; a selection is reported and dropped.
    reportAgentSessionSelection: () => undefined,
    mount: async (container, initialLaunch, signal, events) => {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      // `?hold=opening` keeps the App opening so the loading state can be reviewed.
      if (
        new URLSearchParams(globalThis.location.search).get("hold") ===
        "opening"
      )
        await new Promise<void>((resolve, reject) => {
          globalThis.addEventListener(
            "tourtois:resume-opening",
            () => {
              resolve();
            },
            {
              once: true,
              signal,
            },
          );
          signal.addEventListener(
            "abort",
            () => {
              reject(new DOMException("Aborted", "AbortError"));
            },
            { once: true },
          );
        });
      if (
        failMount ||
        new URLSearchParams(globalThis.location.search).get("fail") ===
          "opening"
      )
        throw new AppError("Fixture App could not be mounted", {
          code: "HOST_FAILURE",
          retryable: true,
        });
      const commandMount = await mountLocalCommands(
        commands,
        commandScopeOf(initialLaunch),
        initialLaunch.commands,
      );
      try {
        signal.throwIfAborted();
      } catch (error) {
        commandMount.dispose();
        throw error;
      }
      if (initialLaunch.appId === "canvas") {
        // A real sandboxed frame: the App draws itself and forwards the leader.
        const frame = mountCanvasFrame(
          container,
          initialLaunch.openRequest?.kind === "navigate"
            ? (initialLaunch.openRequest.params.find(
                (param) => param.key === "gill",
              )?.value ?? null)
            : null,
          ({ id, repeat }) =>
            commandMount.handlers.invokeReservedChord({ id, repeat }),
        );
        return {
          ...frame,
          dispose: async () => {
            await frame.dispose();
            commandMount.dispose();
          },
        };
      }
      // A proof makes this App take the keyboard by itself, as a composer does
      // once it has loaded: `detail` names the App.
      globalThis.addEventListener(
        "tourtois:app-focus",
        (event) => {
          if (
            event instanceof CustomEvent &&
            event.detail === initialLaunch.appId
          )
            events.onFocus?.();
        },
        { signal },
      );
      let currentLaunch = initialLaunch;
      const root = createRoot(container);
      // The demo App speaks the same navigation contract an iframe App
      // does; only the transport is local.
      let back: AppBackHandler | undefined;
      let forward: AppForwardHandler | undefined;
      let activate: AppNavigationActivationHandler | undefined;
      const navigation: HostNavigation = {
        publish: (state) => {
          events.onNavigationState?.(state);
          return Promise.resolve();
        },
        onActivate: (handler) => {
          activate = handler;
          return () => {
            if (activate === handler) activate = undefined;
          };
        },
        onBack: (handler) => {
          back = handler;
          return () => {
            if (back === handler) back = undefined;
          };
        },
        onForward: (handler) => {
          forward = handler;
          return () => {
            if (forward === handler) forward = undefined;
          };
        },
      };
      const pages =
        initialLaunch.appId === "pages" ||
        initialLaunch.appId === "terrarium" ||
        initialLaunch.appId.startsWith("layer-")
          ? navigation
          : null;
      // Each App reports its readouts; the shell renders them in the window's
      // status bar, as it would for an isolated App.
      let statusAction: AppStatusActionHandler | undefined;
      const status: Pick<
        AppRoot["ui"],
        | "reportStatus"
        | "reportAgentActivity"
        | "onStatusAction"
        | "reportAgentSessionSelection"
        | "notify"
        | "clearNotice"
      > = {
        // A toast an App raises reaches the shell's own notices, as in the real
        // host, so a proof sees what a person would.
        notify: (notice) =>
          notice.reach === "desktop"
            ? Promise.resolve(events.onNotice?.(notice))
            : Promise.resolve(),
        clearNotice: () => Promise.resolve(),
        reportAgentSessionSelection: (selection) =>
          Promise.resolve(events.onAgentSessionSelection(selection)),
        reportStatus: (items) => {
          events.onStatusItems?.(items);
          return Promise.resolve();
        },
        reportAgentActivity: (activity) => {
          events.onAgentActivity?.(activity);
          return Promise.resolve();
        },
        onStatusAction: (handler) => {
          statusAction = handler;
          return () => {
            if (statusAction === handler) statusAction = undefined;
          };
        },
      };
      const createInkcap = (launch: AppLaunchDescriptor) => {
        const computerId = computerChoice
          ? launchComputerId(launch.href)
          : "workbench-laptop";
        const inkcap =
          launch.appId === "inkcap"
            ? createInkcapFixture(
                computerId === null ? "no-computer-selected" : "workspace",
                computerId,
                commandMount.commands,
                navigation,
                status,
              )
            : null;
        // A browser proof changes and reads the Computer's files here.
        if (inkcap) Reflect.set(globalThis, "tourtoisInkcap", inkcap);
        if (inkcap && computerChoice)
          inkcap.connection.app.ui.requestComputerChoice = () =>
            new Promise<void>((resolve, reject) => {
              // Preserve the asynchronous message hop of an isolated App's RPC.
              const channel = new MessageChannel();
              channel.port1.onmessage = () => {
                channel.port1.close();
                channel.port2.close();
                if (!events.onComputerChoice) {
                  reject(new Error("Computer choice host missing"));
                  return;
                }
                void events.onComputerChoice().then(resolve, reject);
              };
              channel.port2.postMessage(null);
            });
        return inkcap;
      };
      let inkcap = createInkcap(initialLaunch);
      const shed =
        initialLaunch.appId === "shed"
          ? createShedFixture(hero ? { showcase: fernwoodShowcase } : {})
          : null;
      const workflows =
        initialLaunch.appId === "trellis"
          ? memoryDraftStore(emptyDraft(), {})
          : null;
      const createPrints = (launch: AppLaunchDescriptor) => {
        if (launch.appId !== "prints") return null;
        const selected = computerChoice
          ? launchComputerId(launch.href)
          : "workbench-laptop";
        const offered = new URL(launch.href, location.origin).searchParams.get(
          "teamHasComputers",
        );
        const capture: Parameters<typeof createPrintsFixture>[3] = { status };
        if (hero) {
          capture.imageCount = 16;
          capture.wall = true;
        }
        if (computerChoice) {
          capture.imageCount = 3;
          capture.computerSelected = selected !== null;
          capture.teamHasComputers =
            offered === "true" ? true : offered === "false" ? false : null;
        }
        return createPrintsFixture(
          "studio",
          () => {
            throw new Error(
              "Cross-app file handoff is not connected in this local workbench.",
            );
          },
          selected ?? "workbench-laptop",
          capture,
        );
      };
      let prints = createPrints(initialLaunch);
      const grove =
        initialLaunch.appId === "grove"
          ? createGroveFixture(
              hero
                ? "timeline"
                : firstLaunch
                  ? "starter"
                  : noModel
                    ? "empty"
                    : liveChat
                      ? "controlled-turns"
                      : "inbox",
              // The hero shot opens Grove's own richer conversation.
              hero ? heroGroveOpenRequest : initialLaunch.openRequest,
              missingSession ? ["gone-session"] : [],
              noModel ? "missing" : firstLaunch ? "ready" : undefined,
              undefined,
              false,
              undefined,
              firstLaunch,
            )
          : null;
      const groveConnection = grove?.connection
        ? {
            ...grove.connection,
            commands: commandMount.commands,
            ui: { ...grove.connection.ui, ...status },
          }
        : null;
      const queryClient =
        inkcap || prints
          ? createQueryClient()
          : grove
            ? new QueryClient({ defaultOptions: { queries: { retry: false } } })
            : null;
      if (!inkcap && !prints && !grove && !pages && !shed && !workflows) {
        root.unmount();
        commandMount.dispose();
        throw new Error(`No local app surface for ${initialLaunch.appId}`);
      }
      container.dataset.workbenchApp = initialLaunch.appId;
      const render = () => {
        const currentInkcap = inkcap;
        const content =
          currentInkcap && queryClient ? (
            <QueryClientProvider client={queryClient}>
              <LocalInkcap
                fixture={currentInkcap}
                computerName={
                  currentLaunch.computers?.find(
                    (computer) =>
                      computer.computerId === currentInkcap.computerId,
                  )?.name ?? null
                }
              />
            </QueryClientProvider>
          ) : pages ? (
            <PagesDemo navigation={pages} />
          ) : grove && queryClient ? (
            <QueryClientProvider client={queryClient}>
              <GroveApp {...grove} connection={groveConnection} />
            </QueryClientProvider>
          ) : prints && queryClient ? (
            <QueryClientProvider client={queryClient}>
              <MediaPane
                connection={{
                  app: { ...prints, commands: commandMount.commands },
                }}
              />
            </QueryClientProvider>
          ) : shed && hero ? (
            <div className="flex h-full flex-col">
              <TerminalPanel
                app={shed.app}
                computerId={fernwoodShowcase.computer}
              />
            </div>
          ) : shed ? (
            <ShedDataContext.Provider
              value={{
                ports: { status: "loaded", items: [] },
                processes: { items: [], loading: false, error: null },
              }}
            >
              <ShedWorkspaceView
                app={{ ...shed.app, commands: commandMount.commands }}
                computerId="Workbench"
              />
            </ShedDataContext.Provider>
          ) : workflows ? (
            <WorkflowEditor store={workflows} active />
          ) : null;
        root.render(hero ? <ReadmeFrame>{content}</ReadmeFrame> : content);
      };
      render();
      return {
        setVisibility: (visibility) => {
          container.dataset.visibility = visibility;
          grove?.setVisibility(visibility);
        },
        reconfigure: (nextLaunch) => {
          currentLaunch = nextLaunch;
          if (inkcap && computerChoice) {
            inkcap.connection.app.dispose();
            inkcap = createInkcap(nextLaunch);
          }
          if (prints && computerChoice) {
            prints.dispose();
            prints = createPrints(nextLaunch);
          }
          grove?.updateOpenRequest(nextLaunch.openRequest);
          render();
        },
        requestClose: async () => (await inkcap?.requestClose()) ?? true,
        requestBack: async () => (await back?.()) ?? false,
        requestForward: async () => (await forward?.()) ?? false,
        activateNavigation: async (activation) =>
          (await activate?.(activation)) ?? false,
        activateStatus: async (action) =>
          (await statusAction?.(action)) ?? false,
        dispose: () =>
          Promise.resolve().then(() => {
            root.unmount();
            inkcap?.connection.app.dispose();
            prints?.dispose();
            queryClient?.clear();
            commandMount.dispose();
          }),
      };
    },
    menu: commands.menu,
    snapshot: commands.snapshot,
    active: commands.active,
    registerShellCommands: commands.registerShellCommands,
    registerDirectoryCommands: commands.registerDirectoryCommands,
    appCommand: commands.appCommand,
    execute: commands.execute,
    subscribe: commands.subscribe,
    focus: commands.focus,
  };
}

function LocalInkcap({
  fixture,
  computerName,
}: {
  fixture: ReturnType<typeof createInkcapFixture>;
  computerName: string | null;
}) {
  const [error, setError] = useState("");
  useEffect(() => {
    if (fixture.computerId === null) return;
    void fixture
      .open(`${projectPath}/src/garden.ts`)
      .catch((cause: unknown) => {
        setError(String(cause));
      });
  }, [fixture]);
  return (
    <>
      {error ? <p role="alert">{error}</p> : null}
      <InkcapApp
        connection={fixture.connection}
        context={{
          computerId: fixture.computerId,
          computerName,
          projectPath,
        }}
      />
    </>
  );
}

/**
 * A desktop whose later re-reads can fail: the first read succeeds, then a
 * proof turns failure on and has the host's watch announce a change, so the
 * background refresh fails the way a brief Hub outage makes it fail.
 */
function refreshFailure(
  inner: DesktopMethods,
  storage: AppStorage,
): DesktopMethods {
  const control = { fail: false };
  Reflect.set(globalThis, "tourtoisDesktopFixture", {
    failRefresh: (fail: boolean) => {
      control.fail = fail;
    },
    refresh: () =>
      storage.reset({ key: "desktop", scope: "member", basedOn: null }),
  });
  return {
    call: (method, input) =>
      control.fail && method === "layout.get"
        ? Promise.reject(
            new AppError("The desktop host failed", {
              code: "HOST_FAILURE",
              reason: "internal",
              retryable: true,
              ref: "ref_7f3a",
            }),
          )
        : inner.call(method, input),
  };
}
