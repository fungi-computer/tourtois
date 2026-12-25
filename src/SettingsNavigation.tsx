import {
  AppWindow,
  CreditCard,
  Globe,
  KeyRound,
  MessagesSquare,
  Monitor,
  Plug,
  ShieldCheck,
  Store,
  TerminalSquare,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@fungi.computer/caps/components/button";
import { Select } from "@fungi.computer/caps/components/select";
import {
  settingsPageLocations,
  type SettingsLocation,
} from "./settings-routes.js";
import type {
  SettingsCategory,
  SettingsIdentity,
} from "./settings-sections.js";

/** What the sidebar calls each page, and its icon. */
const pageNames = {
  apps: ["App permissions", ShieldCheck],
  vault: ["Model keys", KeyRound],
  connectors: ["Connections", Plug],
  computers: ["Computers", Monitor],
  team: ["Team", Users],
  defaults: ["Default Apps", AppWindow],
  channels: ["Channels", MessagesSquare],
  sites: ["Sites", Globe],
  selling: ["Selling", Store],
  keys: ["API keys", TerminalSquare],
  billing: ["Billing", CreditCard],
  avatar: ["Avatar", UserRound],
} satisfies Readonly<
  Record<SettingsCategory, readonly [label: string, icon: LucideIcon]>
>;

const pages = settingsPageLocations.map((location) => {
  const [label, icon] = pageNames[location.category];
  return { label, icon, location };
});

/** The pages this host offers, in the sidebar's order. */
const offered = (sections: readonly SettingsCategory[]) =>
  pages.filter((page) => sections.includes(page.location.category));

export type NavigationProps = Readonly<{
  location: SettingsLocation | null;
  /** Only destinations backed by the embedding host. */
  sections: readonly SettingsCategory[];
  onNavigate: (location: SettingsLocation) => void;
}>;

/** The sidebar beside every Settings page on a wide window. */
export function SettingsNavigation({
  location,
  sections,
  identity,
  reviews,
  onNavigate,
}: NavigationProps & {
  identity?: SettingsIdentity | undefined;
  /** Apps with an update to review, counted beside App permissions. */
  reviews: number;
}) {
  return (
    <nav className="tourtois-settings-nav" aria-label="Settings categories">
      {identity === undefined ? null : (
        <div className="tourtois-settings-nav-team">
          <span className="tourtois-settings-nav-avatar" aria-hidden="true">
            {identity.name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="tourtois-settings-row-label">
            <span title={identity.name}>{identity.name}</span>
            <small>
              {identity.scope === "team" ? "Team settings" : "Your settings"}
              {identity.role === null ? "" : ` · ${identity.role}`}
            </small>
          </span>
        </div>
      )}
      {offered(sections).map(({ label, icon: Icon, location: target }) => (
        <Button
          key={target.category}
          type="button"
          size="xs"
          variant="ghost"
          aria-current={
            target.category === location?.category ? "page" : undefined
          }
          onClick={() => {
            onNavigate(target);
          }}
        >
          <Icon size={14} aria-hidden="true" />
          <span className="tourtois-settings-nav-label">{label}</span>
          {target.category === "apps" && reviews > 0 ? (
            <span
              className="tourtois-settings-nav-count"
              aria-label={`${String(reviews)} to review`}
            >
              {reviews}
            </span>
          ) : null}
        </Button>
      ))}
    </nav>
  );
}

/** The same pages in the window's header, where a phone has no sidebar. */
export function SettingsSectionPicker({
  location,
  sections,
  onNavigate,
}: NavigationProps) {
  const choices = offered(sections);
  return (
    <span className="tourtois-settings-section-picker">
      <Select
        aria-label="Settings category"
        value={location?.category ?? ""}
        onChange={(event) => {
          const next = choices.find(
            (page) => page.location.category === event.currentTarget.value,
          );
          if (next) onNavigate(next.location);
        }}
      >
        {choices.map((page) => (
          <option key={page.location.category} value={page.location.category}>
            {page.label}
          </option>
        ))}
      </Select>
    </span>
  );
}
