import { Button } from "@fungi.computer/caps/components/button";
import {
  DataList,
  DataRow,
  FactRow,
} from "@fungi.computer/caps/components/data-list";
import { FieldSet, FormFooter } from "@fungi.computer/caps/components/field";
import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import { Select } from "@fungi.computer/caps/components/select";
import { Status } from "@fungi.computer/caps/components/status";
import { toast } from "@fungi.computer/caps/components/toaster";
import {
  FormField,
  FormFields,
  SchemaForm,
  field,
  useSchemaForm,
} from "@fungi.computer/caps/form";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import * as z from "zod";
import { failureMessage } from "@fungi.computer/agar/errors";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import {
  SettingsItem,
  SettingsEmpty,
  SettingsGroup,
  SettingsPageHead,
} from "./settings-item.js";

import {
  AddModelKey,
  AddSecret,
  Choice,
  failure,
  ReplaceValue,
  SitesForm,
  type Notice,
} from "@fungi.computer/nacre/settings-forms";
import {
  type VaultDestination,
  type VaultPlacement,
  type VaultSubject,
  type VaultCredential,
  type VaultView,
  type VaultUse,
  type AgentModelsView,
  type AgentModelChoiceDraft,
  type VaultPort,
} from "@fungi.computer/nacre/settings-forms";
export {
  vaultViewSchema,
  agentModelsViewSchema,
  VaultRefusal,
  type VaultMethod,
  type VaultDestination,
  type VaultPlacement,
  type VaultSubject,
  type VaultCredential,
  type VaultModelKey,
  type VaultView,
  type VaultUse,
  type VaultSecretDraft,
  type VaultCredentialChange,
  type VaultModelKeyDraft,
  type AgentModelsView,
  type AgentModelChoiceDraft,
  type VaultPort,
} from "@fungi.computer/nacre/settings-forms";

/** What the page can scope a secret to. Apps hold no Vault power. */
type ScopeKind = "agent" | "computer";

const vaultQueryKey = ["tourtois", "vault"] as const;

/** What this page is, in the one sentence pair every host opens it with. */
const vaultLede =
  "The keys your Agents use. A key's value is never shown here.";
const defaultSource = "default";

const providerLabel = (providers: VaultView["providers"], id: string) =>
  providers.find((choice) => choice.id === id)?.label ?? id;

const dateText = (at: number) =>
  new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const timeText = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const placementText = (placement: VaultPlacement | null) =>
  placement === null
    ? null
    : placement === "bearer"
      ? "Bearer token"
      : placement === "basic"
        ? "Basic sign-in"
        : "header" in placement
          ? `${placement.header} header`
          : `?${placement.query}`;

const destinationText = (destination: VaultDestination) =>
  `${destination.host}${destination.pathPrefix ?? ""} · ${destination.methods.join(", ")}`;

function plural(count: number, one: string, many: string) {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function subjectsText(subjects: readonly VaultSubject[], connection: boolean) {
  const agents = subjects.filter((subject) => subject.kind === "agent").length;
  const computers = subjects.filter(
    (subject) => subject.kind === "computer",
  ).length;
  const parts = [
    agents > 0 ? plural(agents, "Agent", "Agents") : null,
    computers > 0 ? plural(computers, "Computer", "Computers") : null,
  ].filter((part) => part !== null);
  if (parts.length > 0) return `Used by ${parts.join(", ")}`;
  return connection ? "No Agent has it yet" : "Nobody can use it yet";
}

/**
 * The add form under a list: closed behind its opener until asked for, and
 * always open while the list is empty. Opening moves focus to the first field.
 */
function AddDisclosure({
  label,
  empty,
  initiallyOpen = false,
  children,
}: {
  label: string;
  empty: boolean;
  /** Setup arrives to add one, so the form starts open. */
  initiallyOpen?: boolean;
  children: (close: (() => void) | undefined) => ReactNode;
}) {
  const [asked, setAsked] = useState(initiallyOpen);
  const [focusFirst, setFocusFirst] = useState(false);
  const into = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null || !focusFirst) return;
      node
        .querySelector<HTMLElement>(
          "input:not([type=hidden]), select, textarea",
        )
        ?.focus();
      setFocusFirst(false);
    },
    [focusFirst],
  );
  if (!asked && !empty)
    return (
      <div className="tourtois-vault-add">
        <KeycapButton
          density="compact"
          label={label}
          aria-expanded={false}
          onClick={() => {
            setAsked(true);
            setFocusFirst(true);
          }}
        />
      </div>
    );
  return (
    <div ref={into} className="tourtois-vault-add-form">
      {children(
        empty
          ? undefined
          : () => {
              setAsked(false);
            },
      )}
    </div>
  );
}

/**
 * Model keys: every key and credential this owner holds, in one place. Add one,
 * replace its value, choose where and by whom it may be used, revoke it and
 * see each use. A value goes in once and is never shown again.
 */
export function Vault({
  port,
  focus = false,
  toasterId = WORKBENCH_NOTICES,
}: {
  port: VaultPort;
  /** Open on the model-key form, as a setup step that needs a model does. */
  focus?: boolean;
  /** The toaster this page's notices go to. */
  toasterId?: string;
}) {
  const client = useQueryClient();
  const view = useQuery({
    queryKey: vaultQueryKey,
    queryFn: () => port.read(),
  });
  const status = view.status;
  const focusSetup = useCallback(
    (section: HTMLElement | null) => {
      if (!focus || status === "pending") return;
      section
        ?.querySelector<HTMLElement>(
          "[aria-label='Add model key'] select, [aria-label='Add model key'] input",
        )
        ?.focus();
    },
    [focus, status],
  );
  const refresh = () => client.invalidateQueries({ queryKey: vaultQueryKey });
  const notice = useMemo(
    () => ({
      error: (message: string) => {
        toast.error(message, { toasterId });
      },
      done: (message: string) => {
        toast.success(message, { toasterId });
      },
    }),
    [toasterId],
  );
  const data = view.data;
  return (
    <section
      ref={focusSetup}
      className="tourtois-settings-stack tourtois-vault"
      aria-label="Vault"
    >
      <SettingsPageHead title="Model keys" intro={vaultLede} />
      {view.isPending ? (
        <p role="status" className="tourtois-settings-empty">
          Loading keys…
        </p>
      ) : null}
      {view.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <Status glyph="dot" tone="error" size="compact" />
          <p>{failureMessage("Your keys could not be loaded", view.error)}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void view.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {data !== undefined ? (
        <>
          {data.coverage.state === "incomplete" &&
          data.coverage.missing.length > 0 ? (
            <div role="status" className="tourtois-vault-coverage">
              <Status glyph="dot" tone="warning" size="compact" />
              <p>
                {plural(
                  data.coverage.missing.length,
                  "value was",
                  "values were",
                )}{" "}
                stored before transcripts were scrubbed. Replace{" "}
                {data.coverage.missing.length === 1 ? "it" : "each one"} to
                protect it.
              </p>
            </div>
          ) : null}
          <ModelKeys
            port={port}
            setup={focus}
            view={data}
            notice={notice}
            refresh={refresh}
          />
          {port.agentModels !== undefined ? (
            <AgentModels port={port.agentModels} view={data} notice={notice} />
          ) : null}
          <Secrets port={port} view={data} notice={notice} refresh={refresh} />
          <ConnectionCredentials
            port={port}
            view={data}
            notice={notice}
            refresh={refresh}
          />
        </>
      ) : null}
    </section>
  );
}

type Panel = "rotate" | "scope" | "usage" | "revoke";

const unprotected = (
  view: VaultView,
  kind: "model-key" | "connection",
  id: string,
) =>
  view.coverage.state === "incomplete" &&
  view.coverage.missing.some((item) => item.kind === kind && item.id === id);

function UnprotectedMark() {
  return (
    <Status
      appearance="chip"
      glyph="dot"
      tone="warning"
      size="compact"
      label="Replace to protect"
    />
  );
}

function ModelKeys({
  port,
  setup,
  view,
  notice,
  refresh,
}: {
  port: VaultPort;
  /** Opened from model setup: the add form starts open. */
  setup: boolean;
  view: VaultView;
  notice: Notice;
  refresh: () => Promise<void>;
}) {
  const [open, setOpen] = useState<{ keyId: string; panel: Panel } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const may = (scope: "user" | "team") =>
    scope === "team" ? view.role.manageTeam : view.role.managePersonal;
  const scopes = view.scopes.filter(may);
  // A fresh form after each stored key, so the key field empties.
  const [formKey, setFormKey] = useState(0);
  const toggle = (keyId: string, panel: Panel) => {
    setOpen((current) =>
      current?.keyId === keyId && current.panel === panel
        ? null
        : { keyId, panel },
    );
  };
  return (
    <SettingsGroup
      title="Provider keys"
      label="Model keys"
      note="Each key is checked with its provider when you add it."
    >
      <DataList density="compact" aria-label="Model keys">
        {view.modelKeys.length === 0 ? (
          <SettingsEmpty>
            <NoModelKeys port={port.agentModels} />
          </SettingsEmpty>
        ) : null}
        {view.modelKeys.map((key) => {
          const manage = may(key.scope);
          const panel = open?.keyId === key.keyId ? open.panel : null;
          return (
            <DataRow key={key.keyId}>
              <div className="tourtois-vault-item">
                <SettingsItem
                  title={key.label}
                  detail={
                    <>
                      <p>
                        {providerLabel(view.providers, key.provider)}
                        {view.scopes.length > 1
                          ? key.scope === "team"
                            ? " · Team"
                            : " · Just you"
                          : ""}
                        {" · Added "}
                        {dateText(key.createdAt)}
                      </p>
                      {key.baseUrl !== null ? (
                        <p className="tourtois-vault-mono">{key.baseUrl}</p>
                      ) : null}
                      {unprotected(view, "model-key", key.keyId) ? (
                        <p>
                          <UnprotectedMark />
                        </p>
                      ) : null}
                    </>
                  }
                  actions={
                    <>
                      {manage && port.modelKeys.rotate !== undefined ? (
                        <KeycapButton
                          density="compact"
                          label="Rotate"
                          aria-label={`Rotate ${key.label}`}
                          aria-expanded={panel === "rotate"}
                          disabled={busy}
                          onClick={() => {
                            toggle(key.keyId, "rotate");
                          }}
                        />
                      ) : null}
                      {port.modelKeys.usage !== undefined ? (
                        <KeycapButton
                          density="compact"
                          label="Usage"
                          aria-label={`Usage of ${key.label}`}
                          aria-expanded={panel === "usage"}
                          onClick={() => {
                            toggle(key.keyId, "usage");
                          }}
                        />
                      ) : null}
                      {manage ? (
                        <KeycapButton
                          density="compact"
                          tone="destructive"
                          label="Remove"
                          aria-label={`Remove ${key.label}`}
                          aria-expanded={panel === "revoke"}
                          disabled={busy}
                          onClick={() => {
                            toggle(key.keyId, "revoke");
                          }}
                        />
                      ) : null}
                    </>
                  }
                />
                {panel === "rotate" && port.modelKeys.rotate !== undefined ? (
                  <RowPanel label={`Rotating ${key.label}`}>
                    <ReplaceValue
                      name={key.label}
                      hint="Agents that run on this key keep it. The old value stops working here at once."
                      onCancel={() => {
                        setOpen(null);
                      }}
                      onRotate={async (value) => {
                        await port.modelKeys.rotate?.(key.keyId, value);
                        setOpen(null);
                        notice.done(`${key.label} now uses the new value.`);
                        await refresh();
                      }}
                      notice={notice}
                    />
                  </RowPanel>
                ) : null}
                {panel === "usage" && port.modelKeys.usage !== undefined ? (
                  <UsagePanel
                    name={key.label}
                    queryKey={[...vaultQueryKey, "usage", "model", key.keyId]}
                    read={() =>
                      port.modelKeys.usage?.(key.keyId) ?? Promise.resolve([])
                    }
                    view={view}
                  />
                ) : null}
                {panel === "revoke" ? (
                  <RevokePanel
                    name={key.label}
                    action="Remove"
                    consequence="Agents that run on this key stop replying until they get another."
                    disabled={busy}
                    onCancel={() => {
                      setOpen(null);
                    }}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await port.modelKeys.remove(key.keyId);
                        setOpen(null);
                        notice.done(`${key.label} was removed.`);
                        await refresh();
                      } catch (cause) {
                        console.error("Model key removal failed", cause);
                        notice.error(
                          failure(cause, "The model key could not be removed."),
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                ) : null}
              </div>
            </DataRow>
          );
        })}
      </DataList>
      {scopes.length > 0 ? (
        <AddDisclosure
          key={formKey}
          label="Add model key"
          empty={view.modelKeys.length === 0}
          initiallyOpen={setup && formKey === 0}
        >
          {(close) => (
            <AddModelKey
              providers={view.providers}
              offered={view.scopes}
              scopes={scopes}
              notice={notice}
              onCancel={close}
              onAdd={async (draft) => {
                await port.modelKeys.add(draft);
                await refresh();
                notice.done(`${draft.label} was checked and stored.`);
                setFormKey((current) => current + 1);
              }}
            />
          )}
        </AddDisclosure>
      ) : (
        <p className="tourtois-settings-note">
          Only Team owners and admins can add model keys here.
        </p>
      )}
    </SettingsGroup>
  );
}

/** One read of every Agent's model, shared by the sections that describe it. */
const agentModelsQuery = (port: NonNullable<VaultPort["agentModels"]>) =>
  queryOptions({
    queryKey: [...vaultQueryKey, "agent-models"],
    queryFn: () => port.read(),
  });

/** Without a key an Agent answers only where the host itself has a model. */
function NoModelKeys({ port }: { port: VaultPort["agentModels"] }) {
  // A host without this port always serves its own default model.
  return port === undefined ? (
    <>No model keys yet. Agents use the default model until you add one.</>
  ) : (
    <NoModelKeysHere port={port} />
  );
}

function NoModelKeysHere({
  port,
}: {
  port: NonNullable<VaultPort["agentModels"]>;
}) {
  const models = useQuery(agentModelsQuery(port)).data?.models;
  if (models === "missing")
    return (
      <>
        No model keys yet. No model is connected, so Agents can’t answer until
        you add one.
      </>
    );
  if (models === "ready")
    return (
      <>No model keys yet. Agents use the default model until you add one.</>
    );
  return <>No model keys yet.</>;
}

function AgentModels({
  port,
  view,
  notice,
}: {
  port: NonNullable<VaultPort["agentModels"]>;
  view: VaultView;
  notice: Notice;
}) {
  const client = useQueryClient();
  const { queryKey } = agentModelsQuery(port);
  const models = useQuery(agentModelsQuery(port));
  const keys = view.modelKeys;
  const data = models.data;
  useEffect(() => {
    for (const agent of data?.agents ?? []) {
      const retirement = agent.choice?.retirement;
      if (retirement === undefined || agent.choice === null) continue;
      // One receipt per Agent in this shell's query client; refetches and
      // reopening settings do not repeat an already presented replacement.
      const receipt = ["tourtois", "model-retirement-shown", agent.agentId];
      const identity = `${retirement.modelId}:${agent.choice.model.modelId}`;
      if (client.getQueryData(receipt) === identity) continue;
      client.setQueryDefaults(receipt, { gcTime: Infinity });
      client.setQueryData(receipt, identity);
      notice.error(
        `${agent.name}'s previous model ${retirement.reason === "retired" ? "was retired by its provider" : "is no longer available"}. A replacement is selected. Review it in Agent models.`,
      );
    }
  }, [client, data, notice]);
  return (
    <SettingsGroup
      title="Agent models"
      note="The model each Agent chats on, and the key it runs on."
    >
      {models.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <Status glyph="dot" tone="error" size="compact" />
          <p>Agent models could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void models.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {data?.models === "missing" ? (
        <p role="status" className="tourtois-settings-note">
          No model is connected yet. The instance default cannot reply until you
          add a model key.
        </p>
      ) : null}
      {data !== undefined ? (
        <>
          <DataList density="compact" aria-label="Agent models">
            {data.agents.length === 0 ? (
              <SettingsEmpty>Create an Agent first.</SettingsEmpty>
            ) : null}
            {data.agents.map((agent) => {
              const selectedKey = keys.find(
                (key) => key.keyId === agent.choice?.keyId,
              );
              const catalog = Object.entries(data.catalogs).find(
                ([provider]) => provider === agent.choice?.model.providerId,
              )?.[1];
              const name = catalog?.find(
                (item) => item.id === agent.choice?.model.modelId,
              )?.name;
              const disconnected =
                data.models === "missing" ||
                (agent.choice?.keySource === "byok" &&
                  selectedKey === undefined);
              return (
                <FactRow key={agent.agentId} label={agent.name}>
                  {disconnected
                    ? "Not connected"
                    : agent.choice === null
                      ? "Unavailable"
                      : (name ??
                        (catalog === undefined
                          ? agent.choice.model.modelId
                          : "Model unavailable for tools"))}
                  {disconnected || selectedKey === undefined
                    ? ""
                    : ` · ${selectedKey.label}`}
                </FactRow>
              );
            })}
          </DataList>
          {data.agents.length > 0 ? (
            <ChooseAgentModel
              key={keys.map((key) => key.keyId).join(":")}
              agents={data.agents}
              keys={keys}
              providers={view.providers}
              catalogs={data.catalogs}
              models={data.models}
              onChoose={async (agentId, draft) => {
                try {
                  await port.choose(agentId, draft);
                  await client.invalidateQueries({ queryKey });
                  notice.done("The Agent's model was saved.");
                  return true;
                } catch (cause) {
                  notice.error(failure(cause, "The model could not be saved."));
                  return false;
                }
              }}
            />
          ) : null}
        </>
      ) : null}
    </SettingsGroup>
  );
}

function ChooseAgentModel({
  agents,
  keys,
  providers,
  catalogs,
  models,
  onChoose,
}: {
  agents: AgentModelsView["agents"];
  keys: VaultView["modelKeys"];
  providers: VaultView["providers"];
  catalogs: AgentModelsView["catalogs"];
  models: AgentModelsView["models"];
  onChoose: (agentId: string, draft: AgentModelChoiceDraft) => Promise<boolean>;
}) {
  const schema = useMemo(
    () =>
      z.object({
        agentId: z.string().meta(
          field({
            label: "Agent",
            kind: "select",
            options: Object.fromEntries(
              agents.map((agent) => [agent.agentId, agent.name]),
            ),
          }),
        ),
        source: z.string(),
        modelId: z.string(),
      }),
    [agents],
  );
  const [pending, setPending] = useState(false);
  const model = useSchemaForm({
    schema,
    defaultValues: {
      agentId: agents[0]?.agentId ?? "",
      source: keys[0]?.keyId ?? defaultSource,
      modelId: "",
    },
    onSubmit: async (value) => {
      const key = keys.find((item) => item.keyId === value.source);
      if (value.source !== defaultSource && key === undefined)
        return { kind: "refused", fields: { source: "Choose a stored key." } };
      const available = key === undefined ? [] : (catalogs[key.provider] ?? []);
      const modelId = value.modelId || available.find((item) => item.tools)?.id;
      if (key !== undefined && !available.some((item) => item.id === modelId))
        return {
          kind: "refused",
          fields: { modelId: "Choose a supported model for this key." },
        };
      setPending(true);
      try {
        const saved = await onChoose(
          value.agentId,
          key === undefined
            ? { keyId: null }
            : {
                keyId: key.keyId,
                provider: key.provider,
                modelId: modelId ?? "",
              },
        );
        return saved ? { kind: "saved" } : { kind: "refused" };
      } finally {
        setPending(false);
      }
    },
  });
  return (
    <SchemaForm
      model={model}
      layout="columns"
      aria-label="Choose Agent model"
      disabled={pending}
      footer={
        <FormFooter divider={false}>
          <Button type="submit" loading={pending} loadingLabel="Saving…">
            Save model
          </Button>
        </FormFooter>
      }
    >
      <FormFields model={model} names={["agentId"]} />
      <FormField form={model.form} name="source" label="Runs on">
        {(source) => (
          <Select
            name="source"
            value={source.state.value}
            onChange={(event) => {
              source.handleChange(event.target.value);
              model.form.setFieldValue("modelId", "");
            }}
          >
            <option value={defaultSource}>
              {models === "missing"
                ? "Instance default — not connected"
                : "Instance default model"}
            </option>
            {keys.map((key) => (
              <option key={key.keyId} value={key.keyId}>
                {key.label} ({providerLabel(providers, key.provider)})
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <model.form.Subscribe selector={(state) => state.values.source}>
        {(source) => {
          const key = keys.find((item) => item.keyId === source);
          if (key === undefined) return null;
          const available = catalogs[key.provider] ?? [];
          return (
            <FormField
              form={model.form}
              name="modelId"
              label="Model"
              description="Choose tools for work in Apps. Other models may not use tools. Newest releases first in each group. Prices show input and output in USD per million tokens."
            >
              {(choice) => (
                <Select
                  name="modelId"
                  value={
                    choice.state.value ||
                    (available.find((item) => item.tools)?.id ?? "")
                  }
                  onChange={(event) => {
                    choice.handleChange(event.target.value);
                  }}
                >
                  {available.length === 0 ? (
                    <option value="">No supported models available</option>
                  ) : null}
                  {available.length > 0 &&
                  !available.some((item) => item.tools) ? (
                    <option value="">Choose a model</option>
                  ) : null}
                  {[true, false].map((tools) => {
                    const group = available.filter(
                      (item) => item.tools === tools,
                    );
                    return group.length === 0 ? null : (
                      <optgroup
                        key={String(tools)}
                        label={
                          tools ? "Tools" : "Other models (may not use tools)"
                        }
                      >
                        {group.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} · {tools ? "tools" : "chat only"} · $
                            {item.input} / ${item.output}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </Select>
              )}
            </FormField>
          );
        }}
      </model.form.Subscribe>
    </SchemaForm>
  );
}

function Secrets({
  port,
  view,
  notice,
  refresh,
}: {
  port: VaultPort;
  view: VaultView;
  notice: Notice;
  refresh: () => Promise<void>;
}) {
  const secrets = view.credentials.filter((item) => item.kind === "secret");
  const [formKey, setFormKey] = useState(0);
  return (
    <SettingsGroup
      title="Secrets"
      note="A key or token that is sent only to the sites you name, for the Agents and Computers you choose."
    >
      <DataList density="compact" aria-label="Secrets">
        {secrets.length === 0 ? (
          <SettingsEmpty>No secrets yet.</SettingsEmpty>
        ) : null}
        {secrets.map((credential) => (
          <CredentialRow
            key={credential.connectionId}
            port={port}
            view={view}
            credential={credential}
            notice={notice}
            refresh={refresh}
          />
        ))}
      </DataList>
      {view.role.manageTeam ? (
        <AddDisclosure
          key={formKey}
          label="Add secret"
          empty={secrets.length === 0}
        >
          {(close) => (
            <AddSecret
              notice={notice}
              onCancel={close}
              onAdd={async (draft) => {
                await port.addSecret(draft);
                await refresh();
                notice.done(
                  `${draft.label ?? draft.name} was stored. Choose who may use it.`,
                );
                setFormKey((current) => current + 1);
              }}
            />
          )}
        </AddDisclosure>
      ) : (
        <p className="tourtois-settings-note">
          Only Team owners and admins can add or change secrets.
        </p>
      )}
    </SettingsGroup>
  );
}

function ConnectionCredentials({
  port,
  view,
  notice,
  refresh,
}: {
  port: VaultPort;
  view: VaultView;
  notice: Notice;
  refresh: () => Promise<void>;
}) {
  const connections = view.credentials.filter((item) => item.kind !== "secret");
  return (
    <SettingsGroup
      title="Connection credentials"
      note="Values your Connections signed in with or were given. Rotate or revoke them here."
    >
      <DataList density="compact" aria-label="Connection credentials">
        {connections.length === 0 ? (
          <SettingsEmpty>No Connection holds a credential yet.</SettingsEmpty>
        ) : null}
        {connections.map((credential) => (
          <CredentialRow
            key={credential.connectionId}
            port={port}
            view={view}
            credential={credential}
            notice={notice}
            refresh={refresh}
          />
        ))}
      </DataList>
    </SettingsGroup>
  );
}

const credentialText = {
  value: "Pasted value",
  "sign-in": "Sign-in",
  none: "No credential",
} as const;
const stateText = {
  active: "",
  pending: " · Waiting for sign-in",
  reconnect_required: " · Sign in again",
} as const;

function CredentialRow({
  port,
  view,
  credential,
  notice,
  refresh,
}: {
  port: VaultPort;
  view: VaultView;
  credential: VaultCredential;
  notice: Notice;
  refresh: () => Promise<void>;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const secret = credential.kind === "secret";
  const manage = view.role.manageTeam;
  const name = credential.label;
  const toggle = (next: Panel) => {
    setPanel((current) => (current === next ? null : next));
  };
  const placement = placementText(credential.placement);
  return (
    <DataRow>
      <div className="tourtois-vault-item">
        <SettingsItem
          title={name}
          detail={
            <>
              {secret ? (
                <>
                  {(credential.destinations ?? []).map((destination) => (
                    <p
                      key={`${destination.host}${destination.pathPrefix ?? ""}`}
                      className="tourtois-vault-mono"
                    >
                      {destinationText(destination)}
                    </p>
                  ))}
                  <p>
                    {placement === null ? "" : `${placement} · `}
                    {subjectsText(credential.subjects, false)}
                  </p>
                </>
              ) : (
                <>
                  <p className="tourtois-vault-mono">{credential.origin}</p>
                  <p>
                    {credentialText[credential.credential]}
                    {stateText[credential.state]} ·{" "}
                    {subjectsText(credential.subjects, true)}
                  </p>
                </>
              )}
              {unprotected(view, "connection", credential.connectionId) ? (
                <p>
                  <UnprotectedMark />
                </p>
              ) : null}
            </>
          }
          actions={
            <>
              {manage && credential.credential === "value" ? (
                <KeycapButton
                  density="compact"
                  label="Rotate"
                  aria-label={`Rotate ${name}`}
                  aria-expanded={panel === "rotate"}
                  disabled={busy}
                  onClick={() => {
                    toggle("rotate");
                  }}
                />
              ) : null}
              {secret ? (
                <KeycapButton
                  density="compact"
                  label="Scope"
                  aria-label={`Scope ${name}`}
                  aria-expanded={panel === "scope"}
                  disabled={busy}
                  onClick={() => {
                    toggle("scope");
                  }}
                />
              ) : null}
              <KeycapButton
                density="compact"
                label="Usage"
                aria-label={`Usage of ${name}`}
                aria-expanded={panel === "usage"}
                onClick={() => {
                  toggle("usage");
                }}
              />
              {manage && (secret || credential.credential !== "none") ? (
                <KeycapButton
                  density="compact"
                  tone="destructive"
                  label="Revoke"
                  aria-label={`Revoke ${name}`}
                  aria-expanded={panel === "revoke"}
                  disabled={busy}
                  onClick={() => {
                    toggle("revoke");
                  }}
                />
              ) : null}
            </>
          }
        />
        {panel === "rotate" ? (
          <RowPanel label={`Rotating ${name}`}>
            <ReplaceValue
              name={name}
              hint={
                secret
                  ? "Who may use it and where it is sent stay the same. The old value stops working here at once."
                  : "The Connection and its Agents stay the same. The old value stops working here at once."
              }
              notice={notice}
              onCancel={() => {
                setPanel(null);
              }}
              onRotate={async (value) => {
                await port.updateCredential(credential.connectionId, {
                  expectedVersion: credential.version,
                  secret: value,
                });
                setPanel(null);
                notice.done(`${name} now uses the new value.`);
                await refresh();
              }}
            />
          </RowPanel>
        ) : null}
        {panel === "scope" && secret ? (
          <ScopePanel
            port={port}
            view={view}
            credential={credential}
            manage={manage}
            notice={notice}
            refresh={refresh}
          />
        ) : null}
        {panel === "usage" ? (
          <UsagePanel
            name={name}
            queryKey={[...vaultQueryKey, "usage", credential.connectionId]}
            read={() => port.credentialUsage(credential.connectionId)}
            view={view}
          />
        ) : null}
        {panel === "revoke" ? (
          <RevokePanel
            name={name}
            action="Revoke"
            consequence={
              secret
                ? "It is deleted. The next request that needs it is refused, with no restart."
                : "The Connection stays, without its value, until you add a new one."
            }
            disabled={busy}
            onCancel={() => {
              setPanel(null);
            }}
            onConfirm={async () => {
              setBusy(true);
              try {
                await port.revokeCredential(
                  credential.connectionId,
                  credential.version,
                );
                setPanel(null);
                notice.done(`${name} was revoked.`);
                await refresh();
              } catch (cause) {
                console.error("Vault revoke failed", cause);
                notice.error(failure(cause, `${name} could not be revoked.`));
              } finally {
                setBusy(false);
              }
            }}
          />
        ) : null}
      </div>
    </DataRow>
  );
}

/** An inline panel under one row: its own heading and quiet frame. */
function RowPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="tourtois-vault-panel" aria-label={label}>
      {children}
    </section>
  );
}

function RevokePanel({
  name,
  action,
  consequence,
  disabled,
  onCancel,
  onConfirm,
}: {
  name: string;
  action: "Revoke" | "Remove";
  consequence: string;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  return (
    <RowPanel
      label={`${action === "Revoke" ? "Revoking" : "Removing"} ${name}`}
    >
      <p className="tourtois-vault-panel-copy">
        <strong>
          {action} {name}?
        </strong>{" "}
        {consequence}
      </p>
      <FormFooter divider={false}>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Keep it
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          loading={disabled}
          loadingLabel={action === "Revoke" ? "Revoking…" : "Removing…"}
          onClick={() => void onConfirm()}
        >
          {action}
        </Button>
      </FormFooter>
    </RowPanel>
  );
}

const outcomeText = {
  placed: "Sent",
  upstream_status: "Answered",
  refused_destination: "Refused: wrong site",
  refused_grant: "Refused: not allowed",
  failed: "No answer",
} as const;
const outcomeTone = {
  placed: "success",
  upstream_status: "success",
  refused_destination: "error",
  refused_grant: "error",
  failed: "warning",
} as const;

function UsagePanel({
  name,
  queryKey,
  read,
  view,
}: {
  name: string;
  queryKey: readonly unknown[];
  read: () => Promise<readonly VaultUse[]>;
  view: VaultView;
}) {
  const usage = useQuery({ queryKey, queryFn: read, retry: false });
  const subjectName = (subject: VaultSubject | null) => {
    if (subject === null) return "Unknown caller";
    const list =
      subject.kind === "agent"
        ? view.subjects.agents
        : subject.kind === "computer"
          ? view.subjects.computers
          : [];
    const listed = list.find((item) => item.id === subject.id)?.name;
    return (
      listed ??
      (subject.kind === "team-key"
        ? "A Team key"
        : subject.kind === "computer"
          ? "A Computer"
          : "An Agent")
    );
  };
  return (
    <RowPanel label={`History of ${name}`}>
      {usage.isPending ? (
        <p role="status" className="tourtois-settings-empty">
          Loading uses…
        </p>
      ) : null}
      {usage.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <Status glyph="dot" tone="error" size="compact" />
          <p>Uses could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void usage.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {usage.data?.length === 0 ? (
        <p className="tourtois-settings-empty">Not used yet.</p>
      ) : null}
      {usage.data !== undefined && usage.data.length > 0 ? (
        <ul className="tourtois-vault-usage" aria-label={`Uses of ${name}`}>
          {usage.data.map((use) => (
            <li
              key={`${String(use.lastAt)}:${use.subject?.kind ?? ""}:${use.subject?.id ?? ""}:${use.outcome}:${use.host ?? ""}:${use.method ?? ""}:${String(use.status)}`}
              className="tourtois-vault-use"
            >
              <Status
                glyph="dot"
                size="compact"
                tone={outcomeTone[use.outcome]}
                label={
                  outcomeText[use.outcome] +
                  (use.status === null ? "" : ` ${String(use.status)}`)
                }
              />
              <span className="tourtois-vault-use-who">
                {subjectName(use.subject)}
              </span>
              <span className="tourtois-vault-use-where tourtois-vault-mono">
                {[use.method, use.host].filter(Boolean).join(" ")}
              </span>
              <span className="tourtois-vault-use-when">
                {use.count > 1 ? `${String(use.count)}× · ` : ""}
                {timeText(use.lastAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="tourtois-vault-panel-copy">
        Each use is kept for 90 days: who, when, the site and the outcome. Never
        the value, the full path or the reply.
      </p>
    </RowPanel>
  );
}

function ScopePanel({
  port,
  view,
  credential,
  manage,
  notice,
  refresh,
}: {
  port: VaultPort;
  view: VaultView;
  credential: VaultCredential;
  manage: boolean;
  notice: Notice;
  refresh: () => Promise<void>;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const granted = (kind: ScopeKind, id: string) =>
    credential.subjects.some(
      (subject) => subject.kind === kind && subject.id === id,
    );
  const change = async (kind: ScopeKind, id: string, on: boolean) => {
    const subject = { kind, id };
    setPending(`${kind}:${id}`);
    try {
      await (on
        ? port.grant(credential.connectionId, subject)
        : port.ungrant(credential.connectionId, subject));
      await refresh();
    } catch (cause) {
      console.error("Vault grant change failed", cause);
      notice.error(failure(cause, "Who may use it could not be changed."));
    } finally {
      setPending(null);
    }
  };
  const group = (
    kind: ScopeKind,
    legend: string,
    items: VaultView["subjects"]["agents"],
  ) => (
    <FieldSet legend={legend} disabled={!manage}>
      {items.length === 0 ? (
        <p className="tourtois-settings-empty">
          {kind === "agent" ? "No Agents yet." : "No Computers yet."}
        </p>
      ) : (
        <div className="tourtois-vault-choices">
          {items.map((item) => (
            <Choice
              key={item.id}
              label={item.name}
              checked={granted(kind, item.id)}
              disabled={!manage || pending !== null}
              onChange={(event) => {
                void change(kind, item.id, event.currentTarget.checked);
              }}
            />
          ))}
        </div>
      )}
    </FieldSet>
  );
  return (
    <RowPanel label={`Scope of ${credential.label}`}>
      <div className="tourtois-vault-scope">
        {group("agent", "Agents", view.subjects.agents)}
        {group("computer", "Computers", view.subjects.computers)}
        <p className="tourtois-vault-panel-copy">
          Anyone who can run commands on the Computer this Agent works on can
          use this secret while it works, only on the sites you allow.
        </p>
        <p className="tourtois-vault-panel-copy">
          A grant to an Agent never reaches the visitors its channels talk to.
        </p>
        <SitesForm
          key={credential.version}
          initial={credential.destinations ?? []}
          disabled={!manage}
          onSave={async (destinations) => {
            try {
              await port.updateCredential(credential.connectionId, {
                expectedVersion: credential.version,
                destinations,
              });
              notice.done(`${credential.label} now goes only to these sites.`);
              await refresh();
            } catch (cause) {
              console.error("Vault sites change failed", cause);
              notice.error(failure(cause, "The sites could not be saved."));
            }
          }}
          notice={notice}
        />
      </div>
    </RowPanel>
  );
}
