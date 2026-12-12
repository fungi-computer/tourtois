import { SectionHeading } from "@fungi.computer/caps/blocks/section-heading";
import { Badge } from "@fungi.computer/caps/components/badge";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import { AppIcon } from "../src/app-icon.js";
import { SettingsSectionHead } from "../src/settings-item.js";

/**
 * Host-side sections the workbench stands in for. Hub owns the real Default
 * Apps and Selling; these show the layout Tourtois gives them.
 */
const roles = [
  { role: "Chat", app: "Grove", roles: ["inbox"] },
  { role: "Files", app: "Inkcap", roles: ["files"] },
  { role: "Media", app: "Prints", roles: ["media"] },
  { role: "Terminal", app: "Shed", roles: ["terminal"] },
] as const;

export function DefaultAppsFixture() {
  return (
    <section className="tourtois-settings-content" aria-label="Default Apps">
      <SectionHeading>Default Apps</SectionHeading>
      <p className="tourtois-settings-lede">
        Choose which App fills each Team role.
      </p>
      <DataList density="compact" aria-label="Team roles">
        {roles.map((entry) => (
          <DataRow key={entry.role}>
            <span className="inline-flex size-4 shrink-0 items-center">
              <AppIcon roles={entry.roles} />
            </span>
            <span className="list-col-grow">{entry.role}</span>
            <Badge size="sm" variant="quiet">
              {entry.app}
            </Badge>
          </DataRow>
        ))}
      </DataList>
    </section>
  );
}

export function SellingFixture() {
  return (
    <section
      className="tourtois-settings-content grid gap-md"
      aria-label="Selling"
    >
      <SectionHeading>Selling</SectionHeading>
      <p className="tourtois-settings-lede">
        Sell your Team's Apps on the Bazaar. Fungi keeps 15%.
      </p>
      <SettingsSectionHead
        title="Payouts"
        note="Payouts, bank and tax details are managed by Stripe."
      />
      <DataList density="compact" aria-label="Payout status">
        <DataRow>
          <span className="list-col-grow">Payouts are on</span>
          <KeycapButton
            density="compact"
            label="Open Stripe dashboard"
            onClick={() => undefined}
          />
        </DataRow>
      </DataList>
      <SettingsSectionHead title="Your Apps" />
      <DataList density="compact" aria-label="Your sellable Apps">
        <DataRow>
          <span className="list-col-grow">Seed Tracker</span>
          <Badge size="sm" variant="quiet">
            $4 once
          </Badge>
        </DataRow>
        <DataRow>
          <span className="list-col-grow">Garden Planner</span>
          <Badge size="sm" variant="quiet">
            Free
          </Badge>
        </DataRow>
      </DataList>
      <SettingsSectionHead title="Sales" />
      <p className="tourtois-settings-empty">No sales yet.</p>
    </section>
  );
}
