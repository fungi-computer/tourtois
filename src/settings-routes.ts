import {
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { createMemoryHistory } from "@tanstack/history";
import type { RouterCore } from "@tanstack/router-core";
import * as z from "zod";
import type { AppOpenRequest } from "@fungi.computer/agar";
import type { WhistleJsonValue } from "@fungi.computer/whistle";

const appKey = z.string().min(1).max(256);
const connectorId = z.string().min(1).max(260);
/** `fork` is choosing an App to copy: its list, then its Advanced tab. */
const section = z.enum(["permissions", "desktop", "advanced", "fork"]);

/** Host requests name a settings destination, never a browser URL. */
export const settingsLocationSchema = z.discriminatedUnion("category", [
  z.strictObject({
    category: z.literal("apps"),
    appKey: appKey.nullable(),
    section,
  }),
  z.strictObject({ category: z.literal("avatar") }),
  z.strictObject({
    category: z.literal("connectors"),
    target: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("list") }),
      z.strictObject({ kind: z.literal("new") }),
      z.strictObject({ kind: z.literal("connector"), connectorId }),
      z.strictObject({ kind: z.literal("agent"), agentId: appKey.nullable() }),
    ]),
  }),
  z.strictObject({ category: z.literal("computers") }),
  z.strictObject({
    category: z.literal("keys"),
    target: z.literal("all"),
  }),
  /** Every stored key; `model` opens at the provider, `media` at image models. */
  z.strictObject({
    category: z.literal("vault"),
    target: z.enum(["all", "model", "media"]),
  }),
  z.strictObject({ category: z.literal("defaults") }),
  z.strictObject({
    category: z.literal("channels"),
    /** Back from Discord: how its own window ended. */
    discordResult: z.string().max(64).exactOptional(),
  }),
  z.strictObject({ category: z.literal("sites") }),
  z.strictObject({ category: z.literal("selling"), appId: appKey.nullable() }),
  z.strictObject({ category: z.literal("team") }),
  z.strictObject({
    category: z.literal("billing"),
    /** Back from Stripe: which payment to look up. */
    checkout: z
      .strictObject({
        outcome: z.enum(["success", "canceled"]),
        sessionId: z.string().max(255).nullable(),
      })
      .exactOptional(),
  }),
]);
export type SettingsLocation = z.output<typeof settingsLocationSchema>;

const pageValue = z
  .string()
  .transform((text, context) => {
    try {
      return z.json().parse(JSON.parse(text));
    } catch {
      context.addIssue({ code: "custom", message: "Not a Settings page" });
      return z.NEVER;
    }
  })
  .pipe(settingsLocationSchema);

/** Where each page opens when nothing more exact is asked for, in sidebar order. */
export const settingsPageLocations = [
  { category: "apps", appKey: null, section: "permissions" },
  { category: "vault", target: "all" },
  { category: "connectors", target: { kind: "list" } },
  { category: "computers" },
  { category: "team" },
  { category: "defaults" },
  { category: "channels" },
  { category: "sites" },
  { category: "selling", appId: null },
  { category: "keys", target: "all" },
  { category: "billing" },
  { category: "avatar" },
] as const satisfies readonly SettingsLocation[];

/** The page an address names, or null. */
export function parseSettingsAddress(page: string): SettingsLocation | null {
  const parsed = pageValue.safeParse(page);
  return parsed.success ? parsed.data : null;
}

const pageParam = "page";
/** The open request that takes the Settings App to a page. */
export const settingsOpenRequest = (
  location: SettingsLocation,
  requestId: string,
) => ({
  kind: "navigate" as const,
  requestId,
  params: [{ key: pageParam, value: JSON.stringify(location) }],
});
/**
 * The page a delivered request names, or null. It only ever opens a page: a
 * request can come from another App or an Agent, so it carries no change.
 */
export function requestedSettingsPage(
  request: AppOpenRequest | null,
): SettingsLocation | null {
  if (request?.kind !== "navigate") return null;
  const page = request.params.find(({ key }) => key === pageParam)?.value;
  return page === undefined ? null : parseSettingsAddress(page);
}

export const parseSettingsLocation = (
  value: WhistleJsonValue,
): SettingsLocation => settingsLocationSchema.parse(value);

/** One host's Settings history; settings never replace the Team's browser URL. */
export function createSettingsRouter() {
  // The window retains its editors while the router selects their destination.
  const root = createRootRoute({ component: () => null });
  const closed = createRoute({
    getParentRoute: () => root,
    path: "/closed",
    loader: () => null,
  });
  const apps = createRoute({
    getParentRoute: () => root,
    path: "/apps",
    loader: () =>
      ({
        category: "apps",
        appKey: null,
        section: "permissions",
      }) satisfies SettingsLocation,
  });
  const forkChoice = createRoute({
    getParentRoute: () => root,
    path: "/apps/fork",
    loader: () =>
      ({
        category: "apps",
        appKey: null,
        section: "fork",
      }) satisfies SettingsLocation,
  });
  const app = createRoute({
    getParentRoute: () => root,
    path: "/apps/$appKey/$section",
    params: { parse: (params) => z.object({ appKey, section }).parse(params) },
    loader: ({ params }) =>
      ({ category: "apps", ...params }) satisfies SettingsLocation,
  });
  const avatar = createRoute({
    getParentRoute: () => root,
    path: "/avatar",
    loader: () => ({ category: "avatar" }) satisfies SettingsLocation,
  });
  const defaults = createRoute({
    getParentRoute: () => root,
    path: "/defaults",
    loader: () => ({ category: "defaults" }) satisfies SettingsLocation,
  });
  const connectors = createRoute({
    getParentRoute: () => root,
    path: "/connectors",
    loader: () =>
      ({
        category: "connectors",
        target: { kind: "list" },
      }) satisfies SettingsLocation,
  });
  const connectorNew = createRoute({
    getParentRoute: () => root,
    path: "/connectors/new",
    loader: () =>
      ({
        category: "connectors",
        target: { kind: "new" },
      }) satisfies SettingsLocation,
  });
  const connector = createRoute({
    getParentRoute: () => root,
    path: "/connectors/$connectorId",
    params: {
      parse: (params) => z.object({ connectorId }).parse(params),
    },
    loader: ({ params }) =>
      ({
        category: "connectors",
        target: { kind: "connector", connectorId: params.connectorId },
      }) satisfies SettingsLocation,
  });
  const connectorAgents = createRoute({
    getParentRoute: () => root,
    path: "/connectors/agents",
    loader: () =>
      ({
        category: "connectors",
        target: { kind: "agent", agentId: null },
      }) satisfies SettingsLocation,
  });
  const connectorAgent = createRoute({
    getParentRoute: () => root,
    path: "/connectors/agents/$agentId",
    params: { parse: (params) => z.object({ agentId: appKey }).parse(params) },
    loader: ({ params }) =>
      ({
        category: "connectors",
        target: { kind: "agent", agentId: params.agentId },
      }) satisfies SettingsLocation,
  });
  const computers = createRoute({
    getParentRoute: () => root,
    path: "/computers",
    loader: () => ({ category: "computers" }) satisfies SettingsLocation,
  });
  const keys = createRoute({
    getParentRoute: () => root,
    path: "/keys",
    loader: () =>
      ({ category: "keys", target: "all" }) satisfies SettingsLocation,
  });
  const imageSetup = createRoute({
    getParentRoute: () => root,
    path: "/vault/media",
    loader: () =>
      ({ category: "vault", target: "media" }) satisfies SettingsLocation,
  });
  const vault = createRoute({
    getParentRoute: () => root,
    path: "/vault",
    loader: () =>
      ({ category: "vault", target: "all" }) satisfies SettingsLocation,
  });
  const modelSetup = createRoute({
    getParentRoute: () => root,
    path: "/vault/model",
    loader: () =>
      ({ category: "vault", target: "model" }) satisfies SettingsLocation,
  });
  const sites = createRoute({
    getParentRoute: () => root,
    path: "/sites",
    loader: () => ({ category: "sites" }) satisfies SettingsLocation,
  });
  const channels = createRoute({
    getParentRoute: () => root,
    path: "/channels",
    loader: () => ({ category: "channels" }) satisfies SettingsLocation,
  });
  const selling = createRoute({
    getParentRoute: () => root,
    path: "/selling",
    loader: () =>
      ({ category: "selling", appId: null }) satisfies SettingsLocation,
  });
  const sellApp = createRoute({
    getParentRoute: () => root,
    path: "/selling/apps/$appId",
    params: { parse: (params) => z.object({ appId: appKey }).parse(params) },
    loader: ({ params }) =>
      ({ category: "selling", appId: params.appId }) satisfies SettingsLocation,
  });
  const team = createRoute({
    getParentRoute: () => root,
    path: "/team",
    loader: () => ({ category: "team" }) satisfies SettingsLocation,
  });
  const billing = createRoute({
    getParentRoute: () => root,
    path: "/billing",
    loader: () => ({ category: "billing" }) satisfies SettingsLocation,
  });
  const routeTree = root.addChildren([
    selling,
    sellApp,
    closed,
    team,
    billing,
    apps,
    forkChoice,
    app,
    avatar,
    defaults,
    connectors,
    connectorNew,
    connector,
    connectorAgents,
    connectorAgent,
    computers,
    keys,
    imageSetup,
    vault,
    modelSetup,
    channels,
    sites,
  ]);
  const router: RouterCore<typeof routeTree, "never", false> = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ["/closed"] }),
    defaultPendingMs: 0,
    defaultPendingMinMs: 0,
  });
  return router;
}

export function navigateSettings(
  router: ReturnType<typeof createSettingsRouter>,
  location: SettingsLocation | null,
) {
  if (location === null) return router.navigate({ to: "/closed" });
  switch (location.category) {
    case "selling":
      return location.appId === null
        ? router.navigate({ to: "/selling" })
        : router.navigate({
            to: "/selling/apps/$appId",
            params: { appId: location.appId },
          });
    case "team":
      return router.navigate({ to: "/team" });
    case "billing":
      return router.navigate({ to: "/billing" });
    case "avatar":
      return router.navigate({ to: "/avatar" });
    case "defaults":
      return router.navigate({ to: "/defaults" });
    case "sites":
      return router.navigate({ to: "/sites" });
    case "channels":
      return router.navigate({ to: "/channels" });
    case "connectors": {
      const target = location.target;
      if (target.kind === "list") return router.navigate({ to: "/connectors" });
      if (target.kind === "new")
        return router.navigate({ to: "/connectors/new" });
      if (target.kind === "connector")
        return router.navigate({
          to: "/connectors/$connectorId",
          params: { connectorId: target.connectorId },
        });
      return target.agentId === null
        ? router.navigate({ to: "/connectors/agents" })
        : router.navigate({
            to: "/connectors/agents/$agentId",
            params: { agentId: target.agentId },
          });
    }
    case "computers":
      return router.navigate({ to: "/computers" });
    case "keys":
      return router.navigate({ to: "/keys" });
    case "vault":
      return router.navigate({
        to: location.target === "all" ? "/vault" : `/vault/${location.target}`,
      });
    case "apps":
      if (location.appKey === null)
        return router.navigate({
          to: location.section === "fork" ? "/apps/fork" : "/apps",
        });
      return router.navigate({
        to: "/apps/$appKey/$section",
        params: { appKey: location.appKey, section: location.section },
      });
  }
}
