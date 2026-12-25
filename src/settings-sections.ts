import type { ComponentType } from "react";
import type { ConnectionsPort } from "./connections-contract.js";
import type { KeysPort } from "./Keys.js";
import {
  settingsLocationSchema,
  type SettingsLocation,
} from "./settings-routes.js";

export type SettingsCategory = SettingsLocation["category"];
export type Navigate = (location: SettingsLocation | null) => void;
export type Accepted = () => Promise<void>;
export type ConnectorsTarget = Extract<
  SettingsLocation,
  { category: "connectors" }
>["target"];
/** What Stripe's page handed back, when the person comes from there. */
export type BillingReturn = NonNullable<
  Extract<SettingsLocation, { category: "billing" }>["checkout"]
>;

/** Whose Settings these are, and what the person reading them may do there. */
export type SettingsIdentity = Readonly<{
  /** The Team's name, or this Oyster's. */
  name: string;
  scope: "team" | "oyster";
  /** Null until the host has read it. */
  role: "Owner" | "Admin" | "Member" | null;
}>;

/**
 * The Settings sections an embedding host implements. Tourtois renders a
 * section only when its port is present; an absent port is a section this
 * host does not offer, never a mode flag.
 */
/** What the Model keys page opens at. */
export type VaultTarget = Extract<
  SettingsLocation,
  { category: "vault" }
>["target"];
export type SettingsSectionPorts = Readonly<{
  identity?: SettingsIdentity;
  /** The person's own character. */
  avatar?: ComponentType;
  /** Connectors settings: the host's connections, who may use them, and its own editors beside. */
  connections?: ConnectionsPort;
  /** Each Computer's outside access. */
  computers?: ComponentType;
  /** Keys settings: the host's owner-direct Keys custody. */
  keys?: KeysPort;
  /** Or the host's own page for them. */
  keysPage?: ComponentType;
  /** Every stored key and credential, opened at `target`. */
  vault?: ComponentType<{ target: VaultTarget }>;
  /** The Team's role defaults. */
  defaults?: ComponentType<{ onAccepted: Accepted; onNavigate: Navigate }>;
  /** Channels and website assistants. */
  channels?: ComponentType<{ discordResult?: string | undefined }>;
  /** The Team's published Sites. */
  sites?: ComponentType<{ onNavigate?: Navigate | undefined }>;
  /** Selling Apps; a host offers it only to members who may sell. */
  selling?: ComponentType<{ appId: string | null; onNavigate: Navigate }>;
  /** An App's Permissions tab. Without it, Apps show their Desktop tab. */
  appPermissions?: ComponentType<{
    selectedKey: string | null;
    onAccepted: Accepted;
  }>;
  /** An App's Advanced tab, kept mounted so its drafts survive tab changes. */
  appAdvanced?: ComponentType<{
    selectedKey: string | null;
    visible: boolean;
    /** The person came to copy this App, so that control is brought into view. */
    toFork?: boolean;
    onNavigate: Navigate;
    onAccepted: Accepted;
  }>;
  /** The Apps that were removed, under the list of Apps, each with its way back. */
  removedApps?: ComponentType<{ onAccepted: Accepted }>;
  /** The Team itself: its name, members, invitations and closing it. */
  team?: ComponentType;
  /** The Team's plan, credit and payments; `returned` is a visit from Stripe. */
  billing?: ComponentType<{ returned: BillingReturn | null }>;
}>;

const categories: readonly SettingsCategory[] =
  settingsLocationSchema.options.map((option) => option.shape.category.value);

/** Categories within the host's ceiling that a port actually backs. */
export function offeredSettings(
  ceiling: readonly SettingsCategory[] | undefined,
  ports: SettingsSectionPorts,
): readonly SettingsCategory[] {
  const backed = {
    apps: true,
    avatar: ports.avatar !== undefined,
    connectors: ports.connections !== undefined,
    computers: ports.computers !== undefined,
    keys: ports.keys !== undefined || ports.keysPage !== undefined,
    vault: ports.vault !== undefined,
    defaults: ports.defaults !== undefined,
    channels: ports.channels !== undefined,
    sites: ports.sites !== undefined,
    selling: ports.selling !== undefined,
    team: ports.team !== undefined,
    billing: ports.billing !== undefined,
  } satisfies Readonly<Record<SettingsCategory, boolean>>;
  return categories.filter(
    (category) =>
      backed[category] && (ceiling === undefined || ceiling.includes(category)),
  );
}
