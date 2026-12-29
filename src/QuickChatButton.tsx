import type { AgentActivityPhase } from "@fungi.computer/agar";
import { Status } from "@fungi.computer/caps/components/status";
import { useReducedMotion } from "@fungi.computer/caps/lib/motion";
import { useEffect, useRef, useState } from "react";
import { AvatarPreview } from "./AvatarPreview.js";
import {
  chatFace,
  unshownChat,
  type ChatMood,
} from "@fungi.computer/parakeet/agent-mood";
import type { TeamAgentFace } from "./top-bar-agent.js";

/** The phase the bar draws and its mood now; empty while no chat says anything. */
function useChatFace(reported: AgentActivityPhase | null) {
  const still = useReducedMotion();
  const state = useRef(unshownChat);
  const [face, setFace] = useState<
    Readonly<{ phase: AgentActivityPhase | null; mood: ChatMood | null }>
  >({ phase: null, mood: null });
  useEffect(() => {
    let next: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      clearTimeout(next);
      const now = Date.now();
      const drawn = chatFace(state.current, reported, now, still);
      state.current = drawn.state;
      setFace({ phase: drawn.state.shown, mood: drawn.mood });
      // Nobody sees a hidden page: nothing ticks until it is shown again.
      if (drawn.wakeAt !== null && document.visibilityState !== "hidden")
        next = setTimeout(read, drawn.wakeAt - now);
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => {
      clearTimeout(next);
      document.removeEventListener("visibilitychange", read);
    };
  }, [reported, still]);
  return { ...face, still };
}

/** The status dot a phase wears, over its calm or fallen face. */
function dotFor(phase: AgentActivityPhase | null) {
  if (phase === "waiting")
    return { tone: "warning", says: "Waiting for you" } as const;
  if (phase === "failed") return { tone: "error", says: "Failed" } as const;
  return null;
}

/** What the top bar knows of the Agent it shows. */
export type QuickChatFace = Readonly<{
  /** Null until the host says who the Team's Agents are. */
  agent: TeamAgentFace | null;
  /** What that Agent's chat is doing, if one says. */
  phase: AgentActivityPhase | null;
}>;

/** Quick chat: the Agent's face, moving with its conversation. */
export function QuickChatButton({
  chat,
  onOpen,
}: Readonly<{ chat: QuickChatFace; onOpen: () => void }>) {
  const { phase, mood, still } = useChatFace(chat.phase);
  const dot = dotFor(phase);
  const label = chat.agent ? `Open chat with ${chat.agent.name}` : "Quick chat";
  return (
    <button
      type="button"
      className="btn btn-circle btn-ghost tourtois-quick-chat"
      aria-label={label}
      title={label}
      aria-description={dot?.says}
      data-quick-chat
      data-agent={chat.agent?.agentId}
      data-phase={phase ?? undefined}
      data-still={still || undefined}
      data-face={mood ? `${mood.activity}/${mood.expression}` : undefined}
      onClick={onOpen}
    >
      <AvatarPreview
        className="tourtois-quick-chat-avatar"
        avatar={chat.agent?.avatar ?? null}
        {...(mood && {
          activity: mood.activity,
          expression: mood.expression,
        })}
      />
      {dot ? (
        <Status
          aria-hidden="true"
          className="tourtois-quick-chat-dot"
          size="compact"
          tone={dot.tone}
        />
      ) : null}
    </button>
  );
}
