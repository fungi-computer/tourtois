import { SettingsSectionHead } from "./settings-item.js";
import { appCallMethodLabel } from "@fungi.computer/nacre/app-directory";
import { appCallTargetName } from "@fungi.computer/nacre/app-permissions";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import {
  appRoleOfCallTarget,
  type AppDeclaration,
} from "@fungi.computer/puffball/app";

/** The declared deputy ceiling, shown identically on both hosts; this grants nothing. */
export function AppCallPermissions({
  calls,
  apps,
}: {
  calls: AppDeclaration["calls"];
  apps: readonly { appId: string; displayName?: string | undefined }[];
}): React.JSX.Element | null {
  if (!calls?.length) return null;
  return (
    <section
      className="tourtois-call-permissions"
      aria-label="Calls to other Apps"
    >
      <SettingsSectionHead title="Other Apps" />
      <DataList density="compact">
        {calls.map((call) => (
          <DataRow key={call.appId}>
            <span>
              Can use{" "}
              {appRoleOfCallTarget(call.appId) === null
                ? (apps.find((app) => app.appId === call.appId)?.displayName ??
                  call.appId)
                : appCallTargetName(null, call.appId)}
              : {call.methods.map(appCallMethodLabel).join(", ")}
            </span>
          </DataRow>
        ))}
      </DataList>
      <p className="tourtois-call-permissions-note text-xs">
        Calls use your permissions in the other App. If that App renames an
        action, it needs approval again.
      </p>
    </section>
  );
}
