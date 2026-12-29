import { useQuery } from "@tanstack/react-query";
import type { AgentActivity } from "@fungi.computer/agar";
import type { AppStorage } from "@fungi.computer/agar/storage";
import type { SessionWork } from "@fungi.computer/agar/inbox";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  agentPhase,
  noAgentWork,
  observeAgentWork,
  seenByGrove,
  unheard,
} from "./agent-work.js";
import {
  appForRole,
  type AppDirectoryApp,
  type AppDirectoryRoles,
} from "./app-launch.js";
import { useLastChat } from "./last-chat.js";
import type { PlatformControls } from "./platform-controls.js";
import { tourtoisQueryKeys } from "./queries.js";
import type { QuickChatFace } from "./QuickChatButton.js";
import {
  reportedChat,
  topBarAgent,
  type TeamAgentFace,
  type TopBarAgent,
} from "./top-bar-agent.js";

/** Follow the run state of the person's conversations; returns the stop. */
export type WorkWatch = (
  listener: (sessions: readonly SessionWork[]) => void,
) => () => void;

export type QuickChat = Readonly<{
  /** The App a press opens, if the Team has one that can open. */
  grove: AppDirectoryApp | undefined;
  quickChat: TopBarAgent;
  quickChatFace: QuickChatFace;
}>;

function subscribeVisibility(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  return () => {
    document.removeEventListener("visibilitychange", changed);
  };
}

/** What the top bar shows, and what a press on it opens. */
export function useQuickChat({
  teamId,
  platform,
  storage,
  agentsReader,
  workWatch,
  windows,
  directory,
  roles,
}: Readonly<{
  teamId: string;
  platform: Pick<PlatformControls, "subscribeChanges">;
  storage: AppStorage;
  agentsReader: () => Promise<readonly TeamAgentFace[]>;
  /** Hear the run state of conversations; absent where no host tells it. */
  workWatch?: WorkWatch | undefined;
  windows: readonly Readonly<{
    windowId: string;
    agentActivity: AgentActivity | null;
  }>[];
  directory: Readonly<{ apps: readonly AppDirectoryApp[] }> | undefined;
  roles: AppDirectoryRoles;
}>): QuickChat {
  const grove = appForRole(directory?.apps ?? [], roles, "inbox");
  const groveChat = reportedChat(
    windows,
    grove ? "app:" + grove.surfaceId : null,
  );
  // Only a chat the person opened is remembered as theirs.
  const lastChat = useLastChat(storage, groveChat?.chosen ? groveChat : null);
  const [work, setWork] = useState(noAgentWork);
  // An open Grove holds the inbox stream and reports its own chat, and nobody
  // sees a hidden page: the host is asked to follow only otherwise.
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "hidden",
  );
  const groveOpen =
    grove !== undefined &&
    windows.some(({ windowId }) => windowId === "app:" + grove.surfaceId);
  const follows = directory !== undefined && !groveOpen && !hidden;
  useEffect(() => {
    if (groveOpen) setWork(unheard);
  }, [groveOpen]);
  useEffect(
    () =>
      follows
        ? workWatch?.((sessions) => {
            setWork((memory) => observeAgentWork(memory, sessions));
          })
        : undefined,
    [workWatch, follows],
  );
  useEffect(() => {
    if (groveChat) setWork((memory) => seenByGrove(memory, groveChat));
  }, [groveChat]);
  const { data: agents, refetch } = useQuery({
    queryKey: tourtoisQueryKeys.teamAgents(teamId),
    queryFn: agentsReader,
  });
  const quickChat = topBarAgent(agents ?? [], lastChat);
  // A chat with an Agent the list does not have yet was just made: read again.
  const unlisted =
    groveChat !== null &&
    agents?.every(({ agentId }) => agentId !== groveChat.agentId);
  useEffect(() => {
    if (unlisted) void refetch();
  }, [unlisted, refetch]);
  useEffect(
    () =>
      platform.subscribeChanges(() => {
        void refetch();
      }),
    [platform, refetch],
  );
  return {
    grove,
    quickChat,
    quickChatFace: {
      agent: quickChat.agent,
      phase: agentPhase(work, quickChat.agentId, groveChat),
    },
  };
}
