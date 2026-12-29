import type { AgentActivity, AgentActivityPhase } from "@fungi.computer/agar";
import type { SessionWork } from "@fungi.computer/agar/inbox";
import { mostPressing } from "@fungi.computer/parakeet/agent-mood";
import { z } from "zod";

/** The run state of the person's conversations, as the host tells it. */
export const sessionWorkSchema = z.array(
  z.object({
    agentId: z.string().min(1),
    sessionId: z.string().min(1),
    state: z.enum(["needs_you", "running", "errored", "done"]),
  }),
);

/** What is running now, and what was seen to end since it was watched. */
export type AgentWorkMemory = Readonly<{
  sessions: readonly SessionWork[];
  ended: ReadonlyMap<string, "done" | "failed">;
}>;

export const noAgentWork: AgentWorkMemory = { sessions: [], ended: new Map() };

/** Take the latest states. An end counts only for work seen under way. */
export function observeAgentWork(
  memory: AgentWorkMemory,
  sessions: readonly SessionWork[],
): AgentWorkMemory {
  const before = new Map(
    memory.sessions.map((session) => [session.sessionId, session.state]),
  );
  const ended = new Map<string, "done" | "failed">();
  for (const { sessionId, state } of sessions) {
    if (state !== "done" && state !== "errored") continue;
    const was = before.get(sessionId);
    const end =
      was === "running" || was === "needs_you"
        ? state === "done"
          ? "done"
          : "failed"
        : memory.ended.get(sessionId);
    if (end) ended.set(sessionId, end);
  }
  return { sessions, ended };
}

/** Grove showed this chat's end itself, and any finished reply before it. */
export function seenByGrove(
  memory: AgentWorkMemory,
  reported: AgentActivity,
): AgentWorkMemory {
  const ended = new Map(
    [...memory.ended].filter(
      ([sessionId, end]) =>
        end === "failed" && sessionId !== reported.sessionId,
    ),
  );
  return ended.size === memory.ended.size ? memory : { ...memory, ended };
}

function storedPhase(
  memory: AgentWorkMemory,
  { sessionId, state }: SessionWork,
): AgentActivityPhase | null {
  if (state === "needs_you") return "waiting";
  if (state === "running") return "thinking";
  return memory.ended.get(sessionId) === "failed" ? "failed" : null;
}

/**
 * The one phase the Agent's face shows, from all of its conversations. Grove's
 * report is finer, so it speaks for the conversation it has open.
 */
export function agentPhase(
  memory: AgentWorkMemory,
  agentId: string | null,
  reported: AgentActivity | null,
): AgentActivityPhase | null {
  const open = reported?.agentId === agentId ? reported : null;
  const mine = memory.sessions.filter(
    (session) =>
      session.agentId === agentId && session.sessionId !== open?.sessionId,
  );
  const stored = mine.flatMap((session) => storedPhase(memory, session) ?? []);
  const [first, ...others] = open ? [open.phase, ...stored] : stored;
  if (first !== undefined) return mostPressing(first, ...others);
  return mine.some((session) => memory.ended.get(session.sessionId) === "done")
    ? "done"
    : null;
}

/**
 * Stop believing what was last heard while nobody listens: only the failures
 * not yet seen are kept.
 */
export function unheard(memory: AgentWorkMemory): AgentWorkMemory {
  return memory.sessions.length === 0
    ? memory
    : { sessions: [], ended: memory.ended };
}
