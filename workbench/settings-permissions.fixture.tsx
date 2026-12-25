import { addressKey } from "@fungi.computer/nacre/app-directory";
import { AppPermissionsView } from "@fungi.computer/nacre/app-permissions/view";
import {
  appPermissionPageSchema,
  type AppPermissionsPort,
} from "@fungi.computer/nacre/app-permissions";
import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import { SettingsSectionHead } from "../src/settings-item.js";
import type { SettingsSectionPorts } from "../src/settings-sections.js";
import { settingsApps } from "./settings-fixtures.js";

const digest = `sha256:${"a".repeat(64)}`;
const grant = (capability: string) => ({
  capability,
  capabilityApproved: true,
  operations: [],
  fingerprints: {},
  resources: "tenant-scope",
});

/** An App with one request waiting for the owner and four decided grants. */
const view = appPermissionPageSchema.parse({
  storeGeneration: "generation",
  installationId: "desktop",
  appId: "app_inkcap",
  appName: "Inkcap",
  appCalls: [],
  artifactDigest: digest,
  canEdit: true,
  update: null,
  resources: [],
  permissions: {
    authority: {
      authorityVersion: 1,
      declaredOperationsDigest: digest,
      approvedGrants: [
        grant("apps.open"),
        grant("computer.execute"),
        grant("marketplace.browse"),
        grant("marketplace.purchase"),
      ],
      approval: null,
    },
    declaredOperations: {
      artifactDigest: digest,
      digest,
      capabilities: [
        "git.repository",
        "apps.open",
        "computer.execute",
        "marketplace.browse",
        "marketplace.purchase",
      ].map((capability) => ({ capability, operations: [], fingerprints: {} })),
    },
  },
});

const port: AppPermissionsPort = {
  read: () => Promise.resolve(view),
  submit: () => Promise.resolve("accepted"),
  decide: () => Promise.resolve({ result: "accepted", reason: null }),
};

/** The real permission editor Hub and Oyster mount, over a fixed fixture. */
export const workbenchAppPermissions: NonNullable<
  SettingsSectionPorts["appPermissions"]
> = ({ selectedKey }) => (
  <AppPermissionsView port={port} appKey={selectedKey ?? "desktop"} />
);

/** Stand-in for the host's Advanced tab: the same classes, no host wiring. */
export const workbenchAppAdvanced: NonNullable<
  SettingsSectionPorts["appAdvanced"]
> = ({ visible }) => (
  <div className="tourtois-settings-advanced" hidden={!visible}>
    <section aria-label="Enforcement">
      <SettingsSectionHead title="Enforcement" />
      <p className="tourtois-settings-description">
        This App runs in its own sandbox. Permissions are checked on every call.
      </p>
    </section>
    <section aria-label="Fork">
      <SettingsSectionHead title="Fork this App" />
      <p className="tourtois-settings-description">
        Make an editable copy you control.
      </p>
      <KeycapButton density="compact" label="Fork App" />
    </section>
  </div>
);

const inkcap = settingsApps.find((app) => app.appId === "inkcap");
if (inkcap === undefined) throw new Error("Inkcap fixture missing");
export const inkcapKey = addressKey(inkcap.address);
