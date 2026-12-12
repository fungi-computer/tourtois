/** Layout reads and CAS writes against the installation's existing storage owner. */
import * as Schema from "effect/Schema";
import * as z from "zod";
import {
  appStorageReadResultSchema,
  appStorageMutationResultSchema,
  type ResolvedAppStorage,
} from "@fungi.computer/agar/storage-wire";
import type { AppStorageWire } from "@fungi.computer/agar/storage";
import {
  appCatalogResponseSchema,
  type AppCatalog,
} from "@fungi.computer/nacre/app-directory";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import {
  desktopLayoutSchema,
  compactDesktopLayout,
  initialDesktopLayout,
  withoutRetiredChat,
  applyDesktopOps,
  validDesktopGillParams,
  type DesktopGill,
  type DesktopArrange,
  type DesktopLayout,
  type DesktopArrangeResult,
} from "../src/desktop-layout.js";
import { tourtoisLaunchers } from "../src/desktop/own-launchers.js";

export type LayoutContext = Readonly<{
  env: {
    APP_STORAGE: Pick<AppStorageWire, "read" | "write" | "reset">;
    APPS: { catalog(input: Record<never, never>): Promise<AppCatalog> };
  };
}>;
const ids = defineIdFamily({
  family: "desktop",
  version: 1,
  kinds: { gill: { prefix: "gill" } },
});
const launcher: DesktopGill = {
  surfaceId: "tourtois",
  gillId: "launcher",
  title: "Launcher",
  sizes: ["S", "M", "L"],
  kind: "launcher",
};
async function catalog(context: LayoutContext) {
  const apps = appCatalogResponseSchema.parse(
    await context.env.APPS.catalog({}),
  );
  const widgets: DesktopGill[] = [
    launcher,
    ...apps.apps.flatMap((app) =>
      app.gills.flatMap((gill) => {
        if (gill.desktop === undefined) return [];
        let widget: DesktopGill = {
          surfaceId: app.surfaceId,
          gillId: gill.id,
          title: gill.title,
          sizes: gill.desktop.sizes,
          kind: gill.view === "surface" ? "surface" : "app",
        };
        if (gill.view === "rows" && gill.params !== undefined)
          widget = { ...widget, params: gill.params };
        return [widget];
      }),
    ),
  ];
  return {
    apps,
    widgets,
    launcherIds: [
      ...apps.apps.map((app) => `app:${app.surfaceId}`),
      ...tourtoisLaunchers.map((item) => item.id),
    ],
  };
}
const sameParams = (
  a: Readonly<Record<string, string>> | undefined,
  b: Readonly<Record<string, string>> | undefined,
) => {
  const left = Object.entries(a ?? {}).sort(([x], [y]) => x.localeCompare(y));
  const right = Object.entries(b ?? {}).sort(([x], [y]) => x.localeCompare(y));
  return (
    left.length === right.length &&
    left.every(
      ([key, value], index) =>
        key === right[index]?.[0] && value === right[index][1],
    )
  );
};
/** Whether this exact widget (same App, gill and params) is already on the dashboard. */
const isPlaced = (
  layout: DesktopLayout,
  surfaceId: string,
  gillId: string,
  params: Readonly<Record<string, string>> | undefined,
) =>
  layout.items.some(
    (item) =>
      item.surfaceId === surfaceId &&
      item.gillId === gillId &&
      sameParams(item.params, params),
  );
function projectWidgets(
  widgets: readonly DesktopGill[],
  layout: DesktopLayout,
) {
  return widgets.map(({ params, ...widget }) => {
    const projection = {
      ...widget,
      sizes: [...widget.sizes],
      // A widget with parameters can be placed again with other values.
      placed:
        params === undefined &&
        isPlaced(layout, widget.surfaceId, widget.gillId, undefined),
    };
    if (params === undefined) return projection;
    return { ...projection, params: params.map((param) => ({ ...param })) };
  });
}
export async function widgetsAvailable(context: LayoutContext) {
  const { available, layout } = await resolve(context);
  return { widgets: projectWidgets(available.widgets, layout) };
}
async function read(context: LayoutContext): Promise<ResolvedAppStorage> {
  const result = Schema.decodeUnknownSync(appStorageReadResultSchema)(
    await context.env.APP_STORAGE.read("desktop"),
  );
  if (result.kind === "rejected")
    throw new Error(`Desktop storage read failed: ${result.code}`);
  return result.value;
}
async function resolve(context: LayoutContext) {
  const [value, available] = await Promise.all([
    read(context),
    catalog(context),
  ]);
  const inboxSurfaceId = available.apps.roles.inbox?.surfaceId ?? null;
  const fallback = initialDesktopLayout(available.widgets, inboxSurfaceId);
  const saved = (stored: unknown): DesktopLayout | null => {
    const parsed = desktopLayoutSchema.safeParse(stored);
    return parsed.success
      ? withoutRetiredChat(
          compactDesktopLayout(parsed.data),
          inboxSurfaceId,
          fallback,
        )
      : null;
  };
  const stored = value.source === "none" ? null : saved(value.value);
  const layout =
    stored ??
    (value.team === null ? null : saved(value.team.value)) ??
    fallback;
  return {
    value,
    available,
    layout,
    notice:
      value.source !== "none" && stored === null
        ? "Your saved desktop could not be read. The available default is shown."
        : null,
  };
}
export async function layoutGet(context: LayoutContext) {
  const { value, available, layout, notice } = await resolve(context);
  return {
    layout,
    widgets: projectWidgets(available.widgets, layout),
    notice,
    source: value.source,
    memberRevision: value.member?.revision ?? null,
    teamRevision: value.team?.revision ?? null,
    canWriteTeam: value.canWriteTeam,
  };
}
export type LayoutWrite = Pick<DesktopArrange, "scope" | "basedOn">;
export async function layoutWrite(
  context: LayoutContext,
  input: LayoutWrite,
  edit: DesktopArrange["ops"] | { layout: DesktopLayout },
): Promise<DesktopArrangeResult> {
  const { value, available, layout: current } = await resolve(context);
  if (input.scope === "team" && !value.canWriteTeam)
    return { kind: "rejected", code: "owner_required" };
  if (input.basedOn !== (value[input.scope]?.revision ?? null))
    return { kind: "rejected", code: "conflict" };
  if (
    "layout" in edit &&
    edit.layout.items.some(
      (item) =>
        !validDesktopGillParams(
          item.params,
          available.widgets.find(
            (widget) =>
              widget.surfaceId === item.surfaceId &&
              widget.gillId === item.gillId,
          )?.params,
        ),
    )
  )
    return { kind: "rejected", code: "params_invalid" };
  const transition =
    "layout" in edit
      ? ({
          kind: "accepted",
          layout: compactDesktopLayout(edit.layout),
        } as const)
      : applyDesktopOps(
          current,
          edit,
          available.widgets,
          available.launcherIds,
          () => ids.gill.generate(),
        );
  if (transition.kind === "rejected") return transition;
  let layout = transition.layout;
  if (layout !== null) {
    layout = {
      ...layout,
      launcher: {
        pinned: layout.launcher.pinned.filter((id) =>
          available.launcherIds.includes(id),
        ),
        hidden: layout.launcher.hidden.filter((id) =>
          available.launcherIds.includes(id),
        ),
      },
    };
    const valid = desktopLayoutSchema.safeParse(layout);
    if (!valid.success) return { kind: "rejected", code: "invalid" };
    layout = valid.data;
  }
  const raw =
    layout === null
      ? await context.env.APP_STORAGE.reset({ key: "desktop", ...input })
      : await context.env.APP_STORAGE.write({
          key: "desktop",
          ...input,
          value: layout,
        });
  const result = Schema.decodeUnknownSync(appStorageMutationResultSchema)(raw);
  if (result.kind === "accepted") return { kind: "accepted" };
  switch (result.code) {
    case "invalid":
    case "owner_required":
    case "conflict":
    case "too_large":
    case "quota_exceeded":
      return { kind: "rejected", code: result.code };
    default:
      throw new Error(`Desktop storage update failed: ${result.code}`);
  }
}

/** What a placement check answers: fine, or why it cannot work, in plain words. */
export const placementCheckSchema = z.union([
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), reason: z.string().min(1).max(300) }),
]);
const joinWords = (words: readonly string[]) =>
  words.length < 3
    ? words.join(" and ")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
/**
 * Whether `layout.place` would accept this input, answered without writing, so
 * the Hub can refuse a doomed call before it asks a person to approve it.
 */
export async function layoutCheckPlace(
  context: LayoutContext,
  input: Readonly<{
    surfaceId: string;
    gillId: string;
    size: string;
    params?: Readonly<Record<string, string>> | undefined;
  }>,
): Promise<z.output<typeof placementCheckSchema>> {
  const { widgets } = await catalog(context);
  const widget = widgets.find(
    (entry) =>
      entry.surfaceId === input.surfaceId && entry.gillId === input.gillId,
  );
  if (widget === undefined)
    return {
      ok: false,
      reason: `That widget is not available. Read widgets.available for the ones you can add.`,
    };
  if (!widget.sizes.some((size) => size === input.size))
    return {
      ok: false,
      reason: `${widget.title} comes in ${joinWords(widget.sizes)}, not ${input.size}.`,
    };
  const declared = widget.params ?? [];
  if (validDesktopGillParams(input.params, declared)) {
    const { layout } = await resolve(context);
    return isPlaced(layout, input.surfaceId, input.gillId, input.params)
      ? {
          ok: false,
          reason: `${widget.title} is already on your dashboard. Pick a widget that is not placed yet, or skip it.`,
        }
      : { ok: true };
  }
  const given = input.params ?? {};
  const missing = declared.filter(
    (param) => param.required && !given[param.key],
  );
  if (missing.length > 0)
    return {
      ok: false,
      reason: `${widget.title} needs ${joinWords(missing.map((param) => `a ${param.label}`))}. Pass params: { ${missing.map((param) => `${param.key}: <id>`).join(", ")} }.`,
    };
  const unknown = Object.keys(given).filter(
    (key) => !declared.some((param) => param.key === key),
  );
  return {
    ok: false,
    reason: `${widget.title} takes no parameter named ${unknown.join(", ")}.`,
  };
}
