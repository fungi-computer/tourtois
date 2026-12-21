import * as z from "zod";

export const vaultMethods = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;
const methodSchema = z.enum(vaultMethods);
export type VaultMethod = z.output<typeof methodSchema>;

/** One site a secret is bound to: an exact host, a path and its methods. */
const destinationSchema = z.strictObject({
  host: z.string().min(1).max(253),
  pathPrefix: z.string().max(2048).optional(),
  methods: z.array(methodSchema).min(1).max(7),
});
export type VaultDestination = z.output<typeof destinationSchema>;
/** Where the value goes on the way out. The host places it; nobody reads it. */
const placementSchema = z.union([
  z.literal("bearer"),
  z.literal("basic"),
  z.strictObject({ header: z.string().min(1).max(64) }),
  z.strictObject({ query: z.string().min(1).max(64) }),
]);
export type VaultPlacement = z.output<typeof placementSchema>;

/** Who may use a stored value: the broker's principal vocabulary. */
const subjectSchema = z.strictObject({
  kind: z.enum(["agent", "computer", "app", "team-key"]),
  id: z.string().min(1),
});
export type VaultSubject = z.output<typeof subjectSchema>;
/** One stored credential as the owner lists it. No value, ever. */
const credentialSchema = z.strictObject({
  connectionId: z.string().min(1),
  name: z.string().min(1),
  label: z.string().min(1),
  /** A secret bound to destinations, or the Connection that holds it. */
  kind: z.enum(["secret", "mcp", "openapi"]),
  origin: z.string(),
  destinations: z.array(destinationSchema).nullable(),
  /** A pasted value, a sign-in's tokens, or nothing yet. */
  credential: z.enum(["value", "sign-in", "none"]),
  placement: placementSchema.nullable(),
  state: z.enum(["pending", "active", "reconnect_required"]),
  version: z.number().int().positive(),
  subjects: z.array(subjectSchema),
});
export type VaultCredential = z.output<typeof credentialSchema>;

/** One stored model key as the owner lists it. The key never comes back. */
const modelKeySchema = z.strictObject({
  keyId: z.string().min(1),
  provider: z.string().min(1),
  label: z.string().min(1),
  /** A Team key, or a key that serves only the member who added it. */
  scope: z.enum(["user", "team"]),
  createdAt: z.number().nonnegative(),
  /** The server an OpenAI-compatible key calls; null for a named provider. */
  baseUrl: z.string().nullable(),
});
export type VaultModelKey = z.output<typeof modelKeySchema>;

/** A provider the host offers; the host owns the list. */
const providerSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  /** Cloudflare Workers AI needs the account its token belongs to. */
  accountId: z.boolean(),
  /** An OpenAI-compatible server names where it runs. */
  baseUrl: z.boolean(),
});

/**
 * Everything one owner holds, as the page shows it: model keys and
 * Connection credentials together, what the viewer may manage, and the
 * Agents and Computers a secret can be scoped to. No value appears.
 */
export const vaultViewSchema = z.strictObject({
  /** The host's Vault authority, for display; the server still decides. */
  role: z.strictObject({
    /** Team secrets, Connection credentials and Team model keys. */
    manageTeam: z.boolean(),
    /** The viewer's own model keys. */
    managePersonal: z.boolean(),
  }),
  /** Stored values Sessions cannot scrub yet; rotating one protects it. */
  coverage: z.discriminatedUnion("state", [
    z.strictObject({ state: z.literal("complete") }),
    z.strictObject({
      state: z.literal("incomplete"),
      missing: z.array(
        z.strictObject({
          kind: z.enum(["model-key", "connection"]),
          id: z.string().min(1),
        }),
      ),
    }),
  ]),
  providers: z.array(providerSchema).min(1),
  /** The model-key scopes this host offers. */
  scopes: z.array(z.enum(["user", "team"])).min(1),
  modelKeys: z.array(modelKeySchema),
  credentials: z.array(credentialSchema),
  subjects: z.strictObject({
    agents: z.array(
      z.strictObject({ id: z.string().min(1), name: z.string() }),
    ),
    computers: z.array(
      z.strictObject({ id: z.string().min(1), name: z.string() }),
    ),
  }),
});
export type VaultView = z.output<typeof vaultViewSchema>;

/** One audited use: who, where and how it went. Never the value or path. */
export type VaultUse = Readonly<{
  subject: VaultSubject | null;
  /** The bound host the request went to; null for a model call. */
  host: string | null;
  method: string | null;
  outcome:
    | "placed"
    | "refused_destination"
    | "refused_grant"
    | "upstream_status"
    | "failed";
  status: number | null;
  count: number;
  lastAt: number;
}>;

/** A new secret: its name, the sites it is bound to and its value. */
export type VaultSecretDraft = Readonly<{
  name: string;
  label?: string;
  destinations: readonly VaultDestination[];
  placement: VaultPlacement;
  secret: string;
}>;
/** A write-only change to a stored credential. */
export type VaultCredentialChange = Readonly<{
  expectedVersion: number;
  label?: string;
  destinations?: readonly VaultDestination[];
  secret?: string;
}>;
/** What the owner submits to store one model key. */
export type VaultModelKeyDraft = Readonly<{
  provider: string;
  scope: "user" | "team";
  label: string;
  apiKey: string;
  /** Only for a provider that asks for one. */
  accountId: string | undefined;
  /** Only for a provider that runs on the owner's own server. */
  baseUrl: string | undefined;
}>;

/** An Agent model and source reference supplied by its host. */
export const agentChoiceSchema = z.strictObject({
  retirement: z
    .strictObject({
      code: z.literal("model_retired"),
      modelId: z.string().min(1),
      reason: z.enum(["retired", "missing"]),
    })
    .optional(),
  keySource: z.enum(["workers-ai", "ai-gateway", "byok"]),
  keyId: z.string().min(1).optional(),
  model: z.strictObject({
    providerId: z.string().min(1),
    modelId: z.string().min(1),
    reasoning: z.string().optional(),
  }),
});
/** Every Agent with its persisted model choice, and the models each key offers. */
export const agentModelsViewSchema = z.strictObject({
  models: z.enum(["ready", "missing", "unknown"]),
  catalogs: z.partialRecord(
    z.string().min(1),
    z.array(
      z.strictObject({
        id: z.string().min(1),
        name: z.string().min(1),
        input: z.number().nonnegative(),
        output: z.number().nonnegative(),
        tools: z.boolean(),
      }),
    ),
  ),
  agents: z.array(
    z.strictObject({
      agentId: z.string().min(1),
      name: z.string(),
      choice: agentChoiceSchema.nullable(),
    }),
  ),
});
export type AgentModelsView = z.output<typeof agentModelsViewSchema>;
/** The Agent's next model: the instance default, or a stored key's provider. */
export type AgentModelChoiceDraft =
  | Readonly<{ keyId: null }>
  | Readonly<{ keyId: string; provider: string; modelId: string }>;

/**
 * The host's owner door for everything it holds in custody. Values travel in
 * on these calls and never come back out. Methods a host lacks are absent and
 * the page offers no control for them; the server still decides each call.
 */
export type VaultPort = Readonly<{
  read(): Promise<VaultView>;
  addSecret(draft: VaultSecretDraft): Promise<void>;
  updateCredential(
    connectionId: string,
    change: VaultCredentialChange,
  ): Promise<void>;
  /** A secret is revoked whole; a Connection only loses its value. */
  revokeCredential(
    connectionId: string,
    expectedVersion: number,
  ): Promise<void>;
  grant(connectionId: string, subject: VaultSubject): Promise<void>;
  ungrant(connectionId: string, subject: VaultSubject): Promise<void>;
  credentialUsage(connectionId: string): Promise<readonly VaultUse[]>;
  modelKeys: Readonly<{
    add(draft: VaultModelKeyDraft): Promise<void>;
    remove(keyId: string): Promise<void>;
    /** Replace a key's value in place; its Agent choices stay. */
    rotate?(keyId: string, apiKey: string): Promise<void>;
    usage?(keyId: string): Promise<readonly VaultUse[]>;
  }>;
  /** Which model each Agent runs on, where this host lets the page choose. */
  agentModels?: Readonly<{
    read(): Promise<AgentModelsView>;
    choose(agentId: string, draft: AgentModelChoiceDraft): Promise<void>;
  }>;
}>;

/**
 * A host's refusal, already a sentence the owner can act on. Anything else a
 * port throws is shown as the page's own fallback, never as host detail.
 */
export class VaultRefusal extends Error {
  constructor(sentence: string, options?: ErrorOptions) {
    super(sentence, options);
    this.name = "VaultRefusal";
  }
}
