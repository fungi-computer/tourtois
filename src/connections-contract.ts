import * as z from "zod";
import type { ComponentType } from "react";
import type { ConnectorsTarget, Navigate } from "./settings-sections.js";

/** What an Agent may do with one connection: everything, only reads, or named tools. */
const connectionAccessSchema = z.union([
  z.literal("all"),
  z.literal("read"),
  z.array(z.string().min(1).max(256)).max(256),
]);
export type ConnectionAccess = z.output<typeof connectionAccessSchema>;

/** The connections an owner holds, with who may use each. No secret ever appears. */
export const connectionsViewSchema = z.strictObject({
  /** The redirect URL to register when bringing your own OAuth app; null when the host has no sign-in. */
  callbackUrl: z.string().min(1).nullable(),
  /**
   * What Agents may do with a connection here: nothing yet, or only read.
   * Absent on a host that sets no limit.
   */
  agentUse: z.enum(["off", "read-only"]).optional(),
  agents: z.array(
    z.strictObject({ agentId: z.string().min(1), name: z.string() }),
  ),
  connections: z.array(
    z.strictObject({
      connectionId: z.string().min(1),
      name: z.string().min(1),
      label: z.string().min(1),
      kind: z.enum(["mcp", "openapi"]),
      url: z.string().min(1),
      auth: z.enum(["none", "token", "oauth"]),
      state: z.enum(["connected", "pending", "reconnect_required"]),
      grants: z.array(
        z.strictObject({
          agentId: z.string().min(1),
          access: connectionAccessSchema,
          /** Ended until an admin allows it again; a host with one owner has none. */
          ended: z.boolean().optional(),
        }),
      ),
    }),
  ),
});
export type ConnectionsView = z.output<typeof connectionsViewSchema>;
export type ConnectionRecord = ConnectionsView["connections"][number];

export type ConnectionToolReview = Readonly<{
  name: string;
  /** The service's own word for it. */
  suggested: "read" | "write";
  confirmed: boolean;
}>;

export const connectionToolsSchema = z.strictObject({
  tools: z.array(z.string().min(1)).max(1_024),
});

/**
 * The one Settings port for connections, on every host: who holds what, who
 * may use it, and the owner's controls. A host with kinds of its own mounts
 * them beside the shared list through `hostSections`.
 */
export type ConnectionsPort = Readonly<{
  /**
   * Whether this person may connect, share and remove. Without it the page
   * only reads; the host refuses the writes itself either way.
   */
  canManage: boolean;
  list(): Promise<ConnectionsView>;
  /**
   * Have the host take the address and token in its own window, so no token
   * reaches this page.
   */
  addInHost(): Promise<void>;
  /** Give one Agent access, or change what it has. */
  grant(input: {
    connectionId: string;
    agentId: string;
    access: ConnectionAccess;
  }): Promise<void>;
  ungrant(connectionId: string, agentId: string): Promise<void>;
  remove(connectionId: string): Promise<void>;
  /** The tool names an MCP server offers, for choosing a narrower grant. */
  tools(connectionId: string): Promise<readonly string[]>;
  /** Each tool an MCP server offers, and whether it counts as reading. */
  reads(connectionId: string): Promise<readonly ConnectionToolReview[]>;
  /** Replace which tools count as reading. */
  confirmReads(connectionId: string, names: readonly string[]): Promise<void>;
  /** Where the host edits a connection it has its own editor for, or null. */
  editor?(connection: ConnectionRecord): ConnectorsTarget | null;
  /**
   * The host's own kind of connector (an App or repository), offered beside a
   * remote MCP server under the one Add connection key.
   */
  hostAdd?: Readonly<{ label: string; target: ConnectorsTarget }>;
  /** The host's own connector editors (Apps, Git, importing a spec), shown beside the list. */
  hostSections?: ComponentType<{
    target: ConnectorsTarget;
    onNavigate: Navigate;
  }>;
}>;
