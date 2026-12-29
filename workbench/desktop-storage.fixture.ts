import { z } from "zod";
import {
  AppStorageError,
  type AppStorage,
  type AppStorageWatch,
  type ResolvedAppStorage,
} from "@fungi.computer/agar/storage";

const storedLayer = z.object({ value: z.json(), revision: z.number() });

/** Faithful AppStorage seam: member resolution, owner admission, revision CAS, claims and notifications. */
export function createDesktopStorageFixture({
  canWriteTeam = true,
  team = null,
  member = null,
  persist,
}: Partial<Pick<ResolvedAppStorage, "canWriteTeam" | "team" | "member">> & {
  persist?: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
  };
} = {}): AppStorage {
  type Layer = ResolvedAppStorage["team"];
  const layers = new Map<string, { team: Layer; member: Layer }>([
    ["desktop", { team, member }],
  ]);
  // The host store outlives a page reload. Browser proofs use the tab's own
  // storage for both desktop preferences and window placement.
  for (const key of ["windows", "desktop", "quick-chat"]) {
    const saved = persist?.getItem(`tourtois-fixture:${key}`) ?? null;
    if (saved !== null)
      layers.set(key, {
        team: layers.get(key)?.team ?? null,
        member: storedLayer.nullable().parse(JSON.parse(saved)),
      });
  }
  let revision = Math.max(
    0,
    ...[...layers.values()].flatMap((layer) => [
      layer.team?.revision ?? 0,
      layer.member?.revision ?? 0,
    ]),
  );
  const listeners = new Map<string, Set<(value: ResolvedAppStorage) => void>>();
  const layersOf = (key: string) => {
    const found = layers.get(key) ?? { team: null, member: null };
    layers.set(key, found);
    return found;
  };
  const snapshot = (key: string): ResolvedAppStorage => {
    const { team: teamLayer, member: memberLayer } = layersOf(key);
    return {
      value: memberLayer?.value ?? teamLayer?.value ?? null,
      source: memberLayer ? "member" : teamLayer ? "team" : "none",
      team: teamLayer,
      member: memberLayer,
      canWriteTeam,
    };
  };
  const notify = (key: string) => {
    for (const listener of listeners.get(key) ?? []) listener(snapshot(key));
  };
  const admit = (
    key: string,
    scope: "member" | "team",
    basedOn: number | null,
  ) => {
    if (scope === "team" && !canWriteTeam)
      throw new AppStorageError("owner_required");
    if (layersOf(key)[scope]?.revision !== (basedOn ?? undefined))
      throw new AppStorageError("conflict");
  };
  return {
    read: (key) => Promise.resolve(snapshot(key)),
    write: ({ key, scope, basedOn, value }) =>
      Promise.resolve().then(() => {
        admit(key, scope, basedOn);
        layersOf(key)[scope] = { value, revision: ++revision };
        if (
          ["windows", "desktop", "quick-chat"].includes(key) &&
          scope === "member"
        )
          persist?.setItem(
            `tourtois-fixture:${key}`,
            JSON.stringify(layersOf(key).member),
          );
        notify(key);
        return { revision };
      }),
    reset: ({ key, scope, basedOn }) =>
      Promise.resolve().then(() => {
        admit(key, scope, basedOn);
        layersOf(key)[scope] = null;
        if (
          ["windows", "desktop", "quick-chat"].includes(key) &&
          scope === "member"
        )
          persist?.setItem(`tourtois-fixture:${key}`, "null");
        notify(key);
        return { revision: ++revision };
      }),
    claim: ({ key, scope, value }) =>
      Promise.resolve().then(() => {
        const current = layersOf(key)[scope];
        admit(key, scope, current?.revision ?? null);
        if (current) return { ...current, claimed: false };
        layersOf(key)[scope] = { value, revision: ++revision };
        notify(key);
        return { value, revision, claimed: true };
      }),
    watch: (key): Promise<AppStorageWatch> => {
      const subscriptions = new Set<(value: ResolvedAppStorage) => void>();
      const keyListeners = listeners.get(key) ?? new Set();
      listeners.set(key, keyListeners);
      const close = () => {
        for (const listener of subscriptions) keyListeners.delete(listener);
        subscriptions.clear();
      };
      return Promise.resolve({
        get: () => snapshot(key),
        subscribe: (listener) => {
          subscriptions.add(listener);
          keyListeners.add(listener);
          return () => {
            subscriptions.delete(listener);
            keyListeners.delete(listener);
          };
        },
        close,
        onFailure: () => () => undefined,
        [Symbol.dispose]: close,
      });
    },
  };
}
