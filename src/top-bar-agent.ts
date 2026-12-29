import type { AgentActivity, AppOpenRequest } from "@fungi.computer/agar";
import { avatarEnvelopeSchema } from "@fungi.computer/sprite/avatar";
import * as z from "zod";

const facesSchema = z.object({
  agents: z.array(
    z.object({
      agentId: z.string().min(1).max(256),
      name: z.string().min(1).max(256),
      avatar: avatarEnvelopeSchema,
    }),
  ),
});
/** What the top bar draws and names of one Agent. */
export type TeamAgentFace = z.output<typeof facesSchema>["agents"][number];

export function parseTeamAgentFaces(value: unknown): readonly TeamAgentFace[] {
  return facesSchema.parse(value).agents;
}

export const lastChatSchema = z.object({
  agentId: z.string().min(1).max(256),
  sessionId: z.string().min(1).max(256),
});
/** The chat this person last had open in this Team. */
export type LastChat = z.output<typeof lastChatSchema>;

/** The Agent the top bar shows, and the chat of theirs it opens. */
export type TopBarAgent = Readonly<{
  /** Null while the host has not said who the Team's Agents are. */
  agent: TeamAgentFace | null;
  agentId: string | null;
  sessionId: string | null;
}>;

/**
 * Whose face the top bar wears and which chat it opens: the Agent of the chat
 * last opened, else the Team's first Agent with a new chat. With no list of
 * Agents to check against, the last chat is still the one to open.
 */
export function topBarAgent(
  agents: readonly TeamAgentFace[],
  last: LastChat | null,
): TopBarAgent {
  if (agents.length === 0)
    return {
      agent: null,
      agentId: last?.agentId ?? null,
      sessionId: last?.sessionId ?? null,
    };
  const opened = agents.find((agent) => agent.agentId === last?.agentId);
  const agent = opened ?? agents[0] ?? null;
  return {
    agent,
    agentId: agent?.agentId ?? null,
    sessionId: opened ? (last?.sessionId ?? null) : null,
  };
}

/** What Grove is asked for: this chat, a new one with this Agent, or any. */
export function quickChatRequest(
  chat: Readonly<{ agentId: string | null; sessionId: string | null }>,
  requestId: string,
): AppOpenRequest {
  if (chat.agentId === null) return { kind: "compose", requestId, text: "" };
  return {
    kind: "navigate",
    requestId,
    params: [
      { key: "agent", value: chat.agentId },
      ...(chat.sessionId === null
        ? []
        : [{ key: "session", value: chat.sessionId }]),
      { key: "focus", value: "composer" },
    ],
  };
}

/** What the chat in one window says it is doing. */
export function reportedChat(
  windows: readonly Readonly<{
    windowId: string;
    agentActivity: AgentActivity | null;
  }>[],
  windowId: string | null,
): AgentActivity | null {
  return (
    windows.find((window) => window.windowId === windowId)?.agentActivity ??
    null
  );
}
