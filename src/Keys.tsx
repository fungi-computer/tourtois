import { SettingsConfirm } from "./settings-confirm.js";
import {
  KeyAccessForm,
  NewKeyForm,
  type KeyGrantOption,
  type KeyGrantPreviewProps,
  type KeyIssueDraft,
} from "@fungi.computer/nacre/settings-forms";
import {
  SettingsEmpty,
  SettingsItem,
  SettingsPageHead,
  SettingsSectionHead,
} from "./settings-item.js";
import { Button } from "@fungi.computer/caps/components/button";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import { defineIdFamily } from "@fungi.computer/cairn/id";
import type {
  KeySummary,
  UpdateGrantsInput,
} from "@fungi.computer/ear-tag/keys";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ComponentType } from "react";
import { Sigil } from "@fungi.computer/sigils";
import { toast } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { failureMessage } from "@fungi.computer/agar/errors";

export type {
  KeyGrantOption,
  KeyGrantPreviewProps,
  KeyIssueDraft,
  KeyTargetOption,
} from "@fungi.computer/nacre/settings-forms";

export type KeyAppOption = Readonly<{
  installationId: string;
  displayName: string;
}>;
export type KeysView = Readonly<{ keys: readonly KeySummary<string>[] }>;
export type KeyIssueResult = Readonly<{
  plaintext: string;
  key: KeySummary<string>;
}>;
export type KeyChange = Readonly<{
  key: KeySummary<string>;
  notice: string;
  /** Replay the same command, never generate another mutation identity. */
  retry: boolean;
}>;
/** Hosts decode their current transport with their own Ear Tag vocabulary. */
export type KeysPort = Readonly<{
  scope: string;
  expiry: "required" | "optional";
  /** The host stamps each key's last use, so a key with none has never been used. */
  tracksUse?: true;
  options(
    apps: readonly KeyAppOption[],
    signal: AbortSignal,
  ): Promise<readonly KeyGrantOption[]>;
  list(): Promise<KeysView>;
  issue(draft: KeyIssueDraft): Promise<KeyIssueResult>;
  updateGrants?(input: UpdateGrantsInput<string>): Promise<KeyChange>;
  revoke(keyId: string, requestId: string): Promise<KeyChange>;
  Preview?: ComponentType<KeyGrantPreviewProps>;
}>;

const mutationIds = defineIdFamily({
  family: "tourtois-keys-mutation",
  version: 1,
  kinds: { request: { prefix: "request" } },
});
type Command =
  | Readonly<{ kind: "revoke"; keyId: string; requestId: string }>
  | Readonly<{ kind: "grants"; input: UpdateGrantsInput<string> }>;

const keyQueryKeys = {
  list: (scope: string) => ["tourtois", "keys", scope] as const,
  options: (scope: string, apps: readonly KeyAppOption[]) =>
    [...keyQueryKeys.list(scope), "options", apps] as const,
};

/** Scope changes remount the secret-once state as well as separating query caches. */
export function Keys(props: { port: KeysPort; apps: readonly KeyAppOption[] }) {
  return <KeysContent key={props.port.scope} {...props} />;
}

function KeysContent({
  port,
  apps,
}: {
  port: KeysPort;
  apps: readonly KeyAppOption[];
}) {
  const client = useQueryClient();
  const queryKey = keyQueryKeys.list(port.scope);
  const view = useQuery({ queryKey, queryFn: () => port.list(), retry: false });
  const options = useQuery({
    queryKey: keyQueryKeys.options(port.scope, apps),
    queryFn: ({ signal }) => port.options(apps, signal),
    retry: false,
  });
  const [issued, setIssued] = useState<KeyIssueResult | null>(null);
  const [editing, setEditing] = useState<KeySummary<string> | null>(null);
  const [command, setCommand] = useState<Command | null>(null);
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<KeySummary<string> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey });
  const mutate = async (pending: Command) => {
    setCommand(pending);
    setBusy(true);
    setNotice(null);
    try {
      const change =
        pending.kind === "revoke"
          ? await port.revoke(pending.keyId, pending.requestId)
          : await (() => {
              if (port.updateGrants === undefined)
                throw new Error("Grant editing is not offered by this host");
              return port.updateGrants(pending.input);
            })();
      setNotice(change.notice);
      setEditing(null);
      if (!change.retry) setCommand(null);
      await refresh();
    } catch (cause) {
      console.error("Key change failed", pending.kind, cause);
      toast.error(failureMessage("The key change failed", cause), {
        toasterId: WORKBENCH_NOTICES,
      });
    } finally {
      setBusy(false);
    }
  };
  const labels = new Map(
    options.data?.map((option) => [option.capability, option.label]),
  );
  return (
    <section
      className="tourtois-settings-stack tourtois-keys"
      aria-label="Keys"
    >
      <SettingsPageHead
        title="API keys"
        intro="Anyone holding a key can act with your access, within what you choose here, until it expires or you revoke it."
      />
      {view.isPending ? <p>Loading keys…</p> : null}
      {view.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <p>Keys could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void view.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {options.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <p>Capability targets could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void options.refetch()}
          >
            Retry targets
          </Button>
        </div>
      ) : null}
      <DataList density="compact" aria-label="Keys">
        {view.isSuccess && view.data.keys.length === 0 ? (
          <SettingsEmpty>No keys yet.</SettingsEmpty>
        ) : null}
        {(view.data?.keys ?? []).map((key) => (
          <DataRow key={key.keyId}>
            <SettingsItem
              icon={<Sigil name="restricted" />}
              title={`${key.name}${key.revokedAt !== null ? " · Revoked" : ""}`}
              detail={
                <>
                  <p>
                    {key.grants.length === 0
                      ? "Authority unavailable; revoke and issue a new key."
                      : key.grants
                          .map(
                            (grant) =>
                              `${labels.get(grant.capability) ?? grant.capability}: ${grant.targets.kind === "all" ? "all current and future targets" : grant.targets.ids.join(", ")}`,
                          )
                          .join(" · ")}
                  </p>
                  <p>
                    {key.expiresAt === null
                      ? "Never expires"
                      : `${key.expiresAt <= Date.now() ? "Expired" : "Expires"} ${new Date(key.expiresAt).toLocaleString()}`}{" "}
                    ·{" "}
                    {key.lastUsedAt === null
                      ? port.tracksUse === true
                        ? "Never used"
                        : "Use not recorded"
                      : `Last used ${new Date(key.lastUsedAt).toLocaleString()}`}
                  </p>
                </>
              }
              actions={
                key.revokedAt === null ? (
                  <>
                    {port.updateGrants !== undefined &&
                    key.access?.grants !== false &&
                    key.grants.length > 0 ? (
                      <KeycapButton
                        density="compact"
                        label="Edit"
                        icon={<Sigil name="write" />}
                        aria-label={`Edit ${key.name}`}
                        disabled={busy || command !== null}
                        onClick={() => {
                          setEditing(key);
                        }}
                      />
                    ) : null}
                    {key.access?.revoke !== false ? (
                      <KeycapButton
                        density="compact"
                        tone="destructive"
                        label="Revoke"
                        aria-label={`Revoke ${key.name}`}
                        disabled={busy || command !== null}
                        onClick={() => {
                          setRevoking(key);
                        }}
                      />
                    ) : null}
                  </>
                ) : undefined
              }
            />
          </DataRow>
        ))}
      </DataList>
      <SettingsConfirm
        open={revoking !== null}
        title={`Revoke ${revoking?.name ?? "this key"}?`}
        description="Anything using this key stops working at once. A revoked key cannot be restored; you create a new one."
        confirmLabel="Revoke key"
        onClose={() => {
          setRevoking(null);
        }}
        onConfirm={() => {
          if (revoking !== null)
            void mutate({
              kind: "revoke",
              keyId: revoking.keyId,
              requestId: mutationIds.request.generate(),
            });
        }}
      />
      {notice ? <p role="status">{notice}</p> : null}
      {command !== null ? (
        <div className="tourtois-settings-notice">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void mutate(command)}
          >
            Retry key change
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setCommand(null);
              setEditing(null);
              void refresh();
            }}
          >
            Reload keys
          </Button>
        </div>
      ) : null}
      {editing !== null && options.data !== undefined ? (
        <section
          aria-label={"Edit " + editing.name}
          className="tourtois-settings-stack"
        >
          <SettingsSectionHead title={`Edit ${editing.name}`} />
          <KeyAccessForm
            key={editing.keyId + ":" + String(editing.grantVersion)}
            initial={editing.grants}
            Preview={port.Preview}
            options={options.data}
            disabled={busy || command !== null}
            onCancel={() => {
              setEditing(null);
            }}
            onSave={(grants) => {
              void mutate({
                kind: "grants",
                input: {
                  requestId: mutationIds.request.generate(),
                  keyId: editing.keyId,
                  expectedGrantVersion: editing.grantVersion,
                  grants,
                },
              });
            }}
          />
        </section>
      ) : null}
      <SettingsSectionHead title="New key" />
      {issued === null ? (
        options.data === undefined ? (
          <p className="tourtois-settings-empty">Loading capability targets…</p>
        ) : (
          <NewKeyForm
            expiry={port.expiry}
            Preview={port.Preview}
            submitLabel="Issue key"
            options={options.data}
            onIssue={async (draft) => {
              const result = await port.issue(draft);
              setIssued(result);
              await refresh();
            }}
          />
        )
      ) : (
        <div className="tourtois-settings-stack" role="status">
          <p className="tourtois-settings-lede">
            Copy this key now. It is shown once and cannot be retrieved later.
          </p>
          <code className="tourtois-issued-key">{issued.plaintext}</code>
          <div className="tourtois-settings-notice">
            <Button
              size="sm"
              onClick={() => {
                setIssued(null);
              }}
            >
              I copied the key
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
