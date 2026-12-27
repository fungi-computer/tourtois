/** Layout reads and CAS writes against the installation's existing storage owner. */
import * as Schema from "effect/Schema";
import {
  appApproval,
  type AppPrecheckResult,
} from "@fungi.computer/agar/backend-definition";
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
  applyDesktopOps,
  validDesktopGillParams,
  type DesktopArrange,
  type DesktopLayout,
  type DesktopArrangeResult,
} from "../src/desktop-layout.js";
import {
  desktopCatalog,
  desktopSnapshot,
  isPlaced,
  projectWidgets,
  resolveDesktop,
} from "../src/desktop-resolve.js";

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
  const [value, apps] = await Promise.all([
    read(context),
    context.env.APPS.catalog({}),
  ]);
  return resolveDesktop(value, appCatalogResponseSchema.parse(apps));
}
export async function layoutGet(context: LayoutContext) {
  return desktopSnapshot(await resolve(context));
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
      return { ...result, code: result.code };
    default:
      throw new Error(`Desktop storage update failed: ${result.code}`);
  }
}

const joinWords = (words: readonly string[]) =>
  words.length < 3
    ? words.join(" and ")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;
const sizeWords = { S: "Small", M: "Medium", L: "Large" } as const;
const audienceFact = (scope: LayoutWrite["scope"]) => ({
  label: "Who sees it",
  value: scope === "team" ? "Everyone in your Team" : "Only you",
});
const dashboardWords = (scope: LayoutWrite["scope"]) =>
  scope === "team" ? "the Team's shared dashboard" : "your dashboard";

/** "Inkcap's Recent Files widget", or the launcher by name. */
function widgetName(
  apps: AppCatalog,
  widgets: ReturnType<typeof desktopCatalog>["widgets"],
  item: Readonly<{ surfaceId: string; gillId: string }>,
): string | undefined {
  const widget = widgets.find(
    (entry) =>
      entry.surfaceId === item.surfaceId && entry.gillId === item.gillId,
  );
  if (widget === undefined) return undefined;
  const owner = apps.apps.find(
    (entry) => entry.surfaceId === item.surfaceId,
  )?.displayName;
  return owner === undefined
    ? `the ${widget.title} widget`
    : `${owner}'s ${widget.title} widget`;
}

/**
 * The words for a change to one item already on the dashboard. An item that is
 * not there gets no words; the write itself says why it cannot.
 */
export async function layoutDescribeItem(
  context: LayoutContext,
  input: LayoutWrite &
    Readonly<{ id: string }> &
    (
      | Readonly<{ kind: "move"; to: Readonly<{ col: number; row: number }> }>
      | Readonly<{ kind: "resize"; size: keyof typeof sizeWords }>
      | Readonly<{ kind: "remove" }>
    ),
): Promise<AppPrecheckResult> {
  const { layout, available } = await resolve(context);
  const item = layout.items.find((entry) => entry.id === input.id);
  if (item === undefined) return { ok: true };
  const name = widgetName(available.apps, available.widgets, item);
  if (name === undefined) return { ok: true };
  const where = dashboardWords(input.scope);
  const who = audienceFact(input.scope);
  if (input.kind === "move")
    return appApproval(`Moves ${name} on ${where}.`, [
      {
        label: "New place",
        value: `Row ${String(input.to.row + 1)}, column ${String(input.to.col + 1)}`,
      },
      who,
    ]);
  if (input.kind === "resize")
    return appApproval(`Changes the size of ${name} on ${where}.`, [
      { label: "New size", value: sizeWords[input.size] },
      who,
    ]);
  return appApproval(`Removes ${name} from ${where}.`, [who]);
}

/**
 * Whether `layout.place` would accept this input, answered without writing, so
 * the Hub can refuse a doomed call before it asks a person to approve it.
 */
export async function layoutCheckPlace(
  context: LayoutContext,
  input: Readonly<{
    scope: LayoutWrite["scope"];
    surfaceId: string;
    gillId: string;
    size: keyof typeof sizeWords;
    params?: Readonly<Record<string, string>> | undefined;
  }>,
): Promise<AppPrecheckResult> {
  const apps = appCatalogResponseSchema.parse(
    await context.env.APPS.catalog({}),
  );
  const { widgets } = desktopCatalog(apps);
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
      : appApproval(
          `Adds ${widgetName(apps, widgets, input) ?? widget.title} to ${dashboardWords(input.scope)}.`,
          [
            { label: "Size", value: sizeWords[input.size] },
            audienceFact(input.scope),
          ],
        );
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
