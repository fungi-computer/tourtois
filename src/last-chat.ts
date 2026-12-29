import type { AppStorage } from "@fungi.computer/agar/storage";
import { useEffect, useRef, useState } from "react";
import { lastChatSchema, type LastChat } from "./top-bar-agent.js";

/** The member's own storage key for the chat they last had open. */
const lastChatKey = "quick-chat";

/** Keep the chat over whatever is stored: the last one opened wins. */
async function writeLastChat(
  storage: AppStorage,
  chat: LastChat,
): Promise<void> {
  const stored = await storage.read(lastChatKey);
  await storage.write({
    key: lastChatKey,
    scope: "member",
    basedOn: stored.member?.revision ?? null,
    value: chat,
  });
}

/**
 * The chat last opened, remembered for the person in the desktop's own member
 * storage, which is already one per Team. `opened` is the chat in view now.
 */
export function useLastChat(
  storage: AppStorage,
  opened: LastChat | null,
): LastChat | null {
  const [last, setLast] = useState<LastChat | null>(null);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const chosen = useRef(false);
  useEffect(() => {
    let left = false;
    void storage.read(lastChatKey).then(
      (stored) => {
        const parsed = lastChatSchema.safeParse(stored.member?.value);
        // A chat opened before the read returned is newer than the stored one.
        if (!left && !chosen.current && parsed.success) setLast(parsed.data);
      },
      (cause: unknown) => {
        console.warn("The last opened chat could not be read", cause);
      },
    );
    return () => {
      left = true;
    };
  }, [storage]);
  const agentId = opened?.agentId;
  const sessionId = opened?.sessionId;
  useEffect(() => {
    if (agentId === undefined || sessionId === undefined) return;
    const chat = { agentId, sessionId };
    chosen.current = true;
    setLast(chat);
    writes.current = writes.current.then(() =>
      writeLastChat(storage, chat).catch((cause: unknown) => {
        console.warn("The last opened chat could not be saved", cause);
      }),
    );
  }, [storage, agentId, sessionId]);
  return last;
}
