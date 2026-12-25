import type {
  ConnectionAccess,
  ConnectionRecord,
  ConnectionsPort,
  ConnectionsView,
} from "./connections-contract.js";
import { Button } from "@fungi.computer/caps/components/button";
import { Checkbox } from "@fungi.computer/caps/components/checkbox";
import { DataList } from "@fungi.computer/caps/components/data-list";
import { Select } from "@fungi.computer/caps/components/select";
import { Status } from "@fungi.computer/caps/components/status";
import { Sigil } from "@fungi.computer/sigils";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Plug } from "lucide-react";
import { Fragment, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import type { ConnectorsTarget, Navigate } from "./settings-sections.js";
import { SettingsConfirm } from "./settings-confirm.js";
import {
  SettingsGroup,
  SettingsEmpty,
  SettingsPageHead,
  SettingsRow,
} from "./settings-item.js";
import { toast } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { failureMessage } from "@fungi.computer/agar/errors";

const queryKey = ["tourtois", "connections"] as const;

const toolsQuery = (port: ConnectionsPort, connectionId: string) =>
  queryOptions({
    queryKey: [...queryKey, "tools", connectionId],
    queryFn: () => port.tools(connectionId),
  });

const authText = {
  none: "No token",
  token: "Token sealed",
  oauth: "Sign-in",
} as const;
const stateStatus = {
  connected: { label: "Connected", tone: "success" },
  pending: { label: "Waiting for sign-in", tone: "warning" },
  reconnect_required: { label: "Sign in again", tone: "warning" },
} as const;
const accessText = (
  kind: ConnectionRecord["kind"],
  access: ConnectionAccess,
) =>
  access === "all"
    ? kind === "mcp"
      ? "All tools"
      : "All operations"
    : access === "read"
      ? "Read only"
      : `${String(access.length)} selected`;

/**
 * Connections: what this instance reaches outside, which Agents may
 * use it, and how much. Secrets stay with the owner, never with an Agent.
 */
export function Connections({
  port,
  target,
  onNavigate,
}: {
  port: ConnectionsPort;
  target: ConnectorsTarget;
  onNavigate: Navigate;
}) {
  const client = useQueryClient();
  const view = useQuery({
    queryKey,
    queryFn: () => port.list(),
    // A sign-in finishes in another tab: look again when the person is back.
    refetchOnWindowFocus: "always",
  });
  const refresh = () => client.invalidateQueries({ queryKey });
  const remove = useMutation({
    mutationFn: (connectionId: string) => port.remove(connectionId),
    // A failed change may have been saved all the same: read what holds now.
    onSettled: refresh,
    onError: (cause) => {
      toast.error(
        failureMessage("The connection could not be removed", cause),
        {
          toasterId: WORKBENCH_NOTICES,
        },
      );
    },
  });
  const agents = view.data?.agents ?? [];
  const connections = view.data?.connections ?? [];
  const [removing, setRemoving] = useState<ConnectionRecord | null>(null);
  const HostSections = port.hostSections;
  const manage = port.canManage;
  const askHost = useMutation({
    mutationFn: () => port.addInHost(),
    onSettled: refresh,
    onError: (cause) => {
      toast.error(failureMessage("The connection could not be added", cause), {
        toasterId: WORKBENCH_NOTICES,
      });
    },
  });
  const startAdding = () => {
    askHost.mutate();
  };
  return (
    <section
      className="tourtois-settings-content tourtois-connectors"
      aria-label="Connections"
    >
      <SettingsPageHead
        title="Connections"
        intro="Connect outside services, then choose which Agents may use them."
        action={
          manage && view.isSuccess ? (
            port.hostAdd ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="primary" size="xs" />}
                >
                  Add connection
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={startAdding}>
                    Remote MCP server
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      if (port.hostAdd)
                        onNavigate({
                          category: "connectors",
                          target: port.hostAdd.target,
                        });
                    }}
                  >
                    {port.hostAdd.label}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button variant="primary" size="xs" onClick={startAdding}>
                Add connection
              </Button>
            )
          ) : undefined
        }
      />
      {view.isPending ? <p role="status">Loading connections…</p> : null}
      {view.isError ? (
        <div role="alert" className="tourtois-settings-notice">
          <p>{failureMessage("Connections could not be loaded", view.error)}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void view.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {view.isSuccess ? (
        <>
          <SettingsGroup
            title="Remote services"
            aside={
              <small>
                {connections.length}{" "}
                {connections.length === 1 ? "connection" : "connections"}
              </small>
            }
          >
            {connections.length === 0 ? (
              <DataList density="compact" aria-label="Remote services">
                <SettingsEmpty>
                  {manage
                    ? "No remote services yet. MCP servers you connect appear here."
                    : "No remote services yet. An owner or admin connects them."}
                </SettingsEmpty>
              </DataList>
            ) : (
              <DataList density="compact" aria-label="Remote services">
                {connections.map((connection) => (
                  <SettingsRow
                    key={connection.connectionId}
                    icon={<Plug size={14} />}
                    title={connection.label}
                    detail={`${connection.url} · ${authText[connection.auth]} · ${usersText(connection, agents)}`}
                    end={
                      <>
                        <Status
                          size="compact"
                          {...stateStatus[connection.state]}
                        />
                        {manage && port.editor?.(connection) ? (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={`Edit ${connection.label}`}
                            onClick={() => {
                              const target = port.editor?.(connection);
                              if (target)
                                onNavigate({ category: "connectors", target });
                            }}
                          >
                            Edit
                          </Button>
                        ) : null}
                        {manage ? (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={`Remove ${connection.label}`}
                            disabled={remove.isPending}
                            onClick={() => {
                              setRemoving(connection);
                            }}
                          >
                            Remove
                          </Button>
                        ) : null}
                      </>
                    }
                  />
                ))}
              </DataList>
            )}
            {manage && view.data.callbackUrl ? (
              <DataList density="compact" aria-label="Sign-in redirect URL">
                <SettingsRow
                  icon={<Sigil name="internet" size={16} />}
                  title="Sign-in redirect URL"
                  detail="Paste it into the service's OAuth app."
                  end={
                    <code title={view.data.callbackUrl}>
                      {view.data.callbackUrl}
                    </code>
                  }
                />
              </DataList>
            ) : null}
          </SettingsGroup>
          {connections.map((connection) => (
            <AgentAccess
              key={connection.connectionId}
              connection={connection}
              agents={agents}
              port={port}
              manage={manage}
              onChanged={refresh}
            />
          ))}
        </>
      ) : null}
      <SettingsConfirm
        open={removing !== null}
        title={`Remove ${removing?.label ?? "this connection"}?`}
        description="Agents using it lose access at once, and its sealed token is deleted. To use it again you connect it again."
        confirmLabel="Remove connection"
        onClose={() => {
          setRemoving(null);
        }}
        onConfirm={() => {
          if (removing !== null) remove.mutate(removing.connectionId);
        }}
      />
      {HostSections ? (
        <HostSections target={target} onNavigate={onNavigate} />
      ) : null}
    </section>
  );
}

/** Which Agents already use a connection, in the row's own words. */
function usersText(
  connection: ConnectionRecord,
  agents: ConnectionsView["agents"],
) {
  const names = agents
    .filter((agent) =>
      connection.grants.some(
        (grant) => grant.agentId === agent.agentId && grant.ended !== true,
      ),
    )
    .map((agent) => agent.name);
  return names.length === 0 ? "no Agents yet" : names.join(", ");
}

/** Who may use one connection, and how much; each change takes effect on the Agent's next call. */
function AgentAccess({
  connection,
  agents,
  port,
  manage,
  onChanged,
}: {
  connection: ConnectionRecord;
  agents: ConnectionsView["agents"];
  port: ConnectionsPort;
  manage: boolean;
  onChanged: () => Promise<void>;
}) {
  const change = useMutation({
    mutationFn: async (next: {
      agentId: string;
      access: ConnectionAccess | null;
    }) => {
      if (next.access === null)
        await port.ungrant(connection.connectionId, next.agentId);
      else
        await port.grant({
          connectionId: connection.connectionId,
          agentId: next.agentId,
          access: next.access,
        });
    },
    onSettled: onChanged,
    onError: (cause) => {
      toast.error(failureMessage("The access could not be changed", cause), {
        toasterId: WORKBENCH_NOTICES,
      });
    },
  });
  const busy = !manage || change.isPending;
  const locked = busy || connection.state !== "connected";
  return (
    <SettingsGroup title={`Who can use ${connection.label}`}>
      {agents.length === 0 ? (
        <DataList
          density="compact"
          aria-label={`Agents using ${connection.label}`}
        >
          <SettingsEmpty>Create an Agent to share this.</SettingsEmpty>
        </DataList>
      ) : (
        <DataList
          density="compact"
          aria-label={`Agents using ${connection.label}`}
        >
          {agents.map((agent) => {
            const grant = connection.grants.find(
              (candidate) => candidate.agentId === agent.agentId,
            );
            return (
              <Fragment key={agent.agentId}>
                <SettingsRow
                  icon={<Sigil name="agent" size={16} />}
                  title={agent.name}
                  detail={
                    grant === undefined
                      ? "No access"
                      : grant.ended === true
                        ? "Access ended: the person who allowed it is no longer an admin."
                        : accessText(connection.kind, grant.access)
                  }
                  end={
                    // Ended access is allowed again or cleared, never ticked.
                    grant?.ended === true ? (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Remove ${agent.name} from ${connection.label}`}
                          // Clearing it asks nothing of the service.
                          disabled={busy}
                          onClick={() => {
                            change.mutate({
                              agentId: agent.agentId,
                              access: null,
                            });
                          }}
                        >
                          Remove
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Allow ${agent.name} to use ${connection.label}`}
                          disabled={locked}
                          onClick={() => {
                            change.mutate({
                              agentId: agent.agentId,
                              access: grant.access,
                            });
                          }}
                        >
                          Allow
                        </Button>
                      </>
                    ) : (
                      <>
                        {grant === undefined ? null : (
                          <AccessMode
                            connection={connection}
                            agentName={agent.name}
                            access={grant.access}
                            disabled={locked}
                            onChoose={(access) => {
                              change.mutate({ agentId: agent.agentId, access });
                            }}
                          />
                        )}
                        <Checkbox
                          aria-label={`${agent.name} can use ${connection.label}`}
                          name={`${connection.connectionId}:${agent.agentId}`}
                          checked={grant !== undefined}
                          disabled={locked}
                          onChange={(event) => {
                            change.mutate({
                              agentId: agent.agentId,
                              access: event.currentTarget.checked
                                ? "all"
                                : null,
                            });
                          }}
                        />
                      </>
                    )
                  }
                />
                {manage &&
                connection.kind === "mcp" &&
                grant !== undefined &&
                grant.ended !== true &&
                Array.isArray(grant.access) ? (
                  <ChooseTools
                    connection={connection}
                    agentName={agent.name}
                    access={grant.access}
                    port={port}
                    disabled={locked}
                    onChoose={(access) => {
                      change.mutate({ agentId: agent.agentId, access });
                    }}
                  />
                ) : null}
              </Fragment>
            );
          })}
        </DataList>
      )}
    </SettingsGroup>
  );
}

/** Narrow one Agent's access: everything, reads only, or the tools you pick. */
function AccessMode({
  connection,
  agentName,
  access,
  disabled,
  onChoose,
}: {
  connection: ConnectionRecord;
  agentName: string;
  access: ConnectionAccess;
  disabled: boolean;
  onChoose: (access: ConnectionAccess) => void;
}) {
  const modes =
    connection.kind === "mcp"
      ? ([
          ["all", "All tools"],
          ["pick", "Selected tools"],
        ] as const)
      : ([
          ["all", "All operations"],
          ["read", "Read only"],
          // Named elsewhere, so it is shown but can't be started here.
          ...(Array.isArray(access)
            ? ([["pick", "Selected operations"]] as const)
            : []),
        ] as const);
  return (
    <span className="tourtois-settings-row-select">
      <Select
        aria-label={`Access for ${agentName}`}
        value={Array.isArray(access) ? "pick" : access}
        disabled={disabled}
        onChange={(event) => {
          const next = event.currentTarget.value;
          onChoose(next === "pick" ? [] : next === "read" ? "read" : "all");
        }}
      >
        {modes.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </Select>
    </span>
  );
}

/** One row per tool the server offers, for an Agent on selected tools. */
function ChooseTools({
  connection,
  agentName,
  access,
  port,
  disabled,
  onChoose,
}: {
  connection: ConnectionRecord;
  agentName: string;
  access: readonly string[];
  port: ConnectionsPort;
  disabled: boolean;
  onChoose: (access: ConnectionAccess) => void;
}) {
  const tools = useQuery(toolsQuery(port, connection.connectionId));
  if (tools.isPending)
    return <SettingsRow title={<span role="status">Loading tools…</span>} />;
  if (tools.isError)
    return (
      <SettingsRow
        title={
          <span role="alert">
            {failureMessage("The tools could not be listed", tools.error)}
          </span>
        }
        end={
          <Button
            size="xs"
            variant="ghost"
            aria-label={`Retry tools for ${agentName}`}
            onClick={() => void tools.refetch()}
          >
            Retry
          </Button>
        }
      />
    );
  return tools.data.map((tool) => (
    <SettingsRow
      key={tool}
      icon={<Sigil name="write" size={16} />}
      title={tool}
      end={
        <Checkbox
          aria-label={`${agentName} can use ${tool}`}
          name={`${connection.connectionId}:${agentName}:${tool}`}
          checked={access.includes(tool)}
          disabled={disabled}
          onChange={(event) => {
            onChoose(
              event.currentTarget.checked
                ? [...access, tool]
                : access.filter((name) => name !== tool),
            );
          }}
        />
      }
    />
  ));
}
