import type { AgentActivityPhase } from "@fungi.computer/agar";
import { Status } from "@fungi.computer/caps/components/status";
import { useReducedMotion } from "@fungi.computer/caps/lib/motion";
import { useEffect, useRef, useState } from "react";
import { AvatarPreview } from "./AvatarPreview.js";
import {
  chatFace,
  unshownChat,
  type ChatFace,
  type FaceTouch,
} from "@fungi.computer/parakeet/agent-mood";
import type { TeamAgentFace } from "./top-bar-agent.js";

/**
 * The phase the bar draws and its face now, from the one clock it has. The
 * face itself decides every pose and gesture; this only wakes it.
 */
function useChatFace(reported: AgentActivityPhase | null) {
  const still = useReducedMotion();
  const state = useRef(unshownChat);
  const wake = useRef<(touch?: FaceTouch) => void>();
  const [face, setFace] = useState<ChatFace | null>(null);
  useEffect(() => {
    let next: ReturnType<typeof setTimeout> | undefined;
    const read = (touch?: FaceTouch) => {
      clearTimeout(next);
      const now = Date.now();
      const drawn = chatFace(state.current, reported, now, { still, touch });
      state.current = drawn.state;
      setFace(drawn);
      // Nobody sees a hidden page: nothing ticks until it is shown again.
      if (drawn.wakeAt !== null && document.visibilityState !== "hidden")
        next = setTimeout(look, drawn.wakeAt - now);
    };
    const look = () => {
      read();
    };
    wake.current = read;
    read();
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(next);
      wake.current = undefined;
      document.removeEventListener("visibilitychange", look);
    };
  }, [reported, still]);
  const touch = (how: FaceTouch) => {
    wake.current?.(how);
  };
  return { face, still, touch };
}

/** What a chat does without needing anyone; a wait or an end is not work. */
const working: ReadonlySet<AgentActivityPhase> = new Set([
  "sending",
  "queued",
  "thinking",
  "compacting",
  "tool",
  "retrying",
  "responding",
]);

/** The status dot a phase wears: at 20px the face alone is easy to miss. */
function dotFor(phase: AgentActivityPhase | null) {
  if (phase === "waiting")
    return { tone: "warning", says: "Waiting for you" } as const;
  if (phase === "failed") return { tone: "error", says: "Failed" } as const;
  if (phase !== null && working.has(phase))
    return { tone: "info", says: "Working" } as const;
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
  const { face, still, touch } = useChatFace(chat.phase);
  const phase = face?.state.shown ?? null;
  const mood = face?.mood;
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
      data-gesture={face?.performance.gesture?.name}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") touch("hover");
      }}
      onClick={() => {
        touch("press");
        onOpen();
      }}
    >
      <AvatarPreview
        className="tourtois-quick-chat-avatar"
        avatar={chat.agent?.avatar ?? null}
        {...(face && { performance: face.performance })}
        {...mood}
      />
      {dot ? (
        <Status
          aria-hidden="true"
          className="tourtois-quick-chat-dot"
          data-breathes={(dot.tone === "info" && !still) || undefined}
          size="compact"
          tone={dot.tone}
        />
      ) : null}
    </button>
  );
}
