/**
 * The one resolution of a desktop from what is stored and which Apps there
 * are. Tourtois's backend runs it for every read and write; the page runs it
 * only while its host says that no desktop was ever saved.
 */
import type { ResolvedAppStorage } from "@fungi.computer/agar/storage-wire";
import type { AppCatalog } from "@fungi.computer/nacre/app-directory";
import type { DesktopSnapshot } from "./desktop-api.js";
import {
  compactDesktopLayout,
  desktopLayoutSchema,
  initialDesktopLayout,
  withoutRetiredChat,
  type DesktopGill,
  type DesktopLayout,
} from "./desktop-layout.js";
import { tourtoisLaunchers } from "./desktop/own-launchers.js";

const launcher: DesktopGill = {
  surfaceId: "tourtois",
  gillId: "launcher",
  title: "Launcher",
  sizes: ["S", "M", "L"],
  kind: "launcher",
};
/** Every widget and launcher the listed Apps offer a desktop. */
export function desktopCatalog(apps: AppCatalog) {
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
export const isPlaced = (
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
export function projectWidgets(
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
export function resolveDesktop(value: ResolvedAppStorage, apps: AppCatalog) {
  const available = desktopCatalog(apps);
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
/** What a read of the desktop answers with. */
export function desktopSnapshot({
  value,
  available,
  layout,
  notice,
}: ReturnType<typeof resolveDesktop>): DesktopSnapshot {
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

/** The desktop of a person and Team that never saved one. */
export function unsavedDesktop(
  apps: AppCatalog,
  canWriteTeam: boolean,
): DesktopSnapshot {
  return desktopSnapshot(
    resolveDesktop(
      { value: null, source: "none", team: null, member: null, canWriteTeam },
      apps,
    ),
  );
}
