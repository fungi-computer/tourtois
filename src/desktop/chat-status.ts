import { CHAT_STATUS_ITEM_IDS, type AppStatusItem } from "@fungi.computer/agar";

/**
 * What the chat frame tells the shell through the status items every App
 * already reports, each in an item of its own with a fixed id and a plain value
 * (agar's `parseStatusItems` has already checked the text). Grove writes them
 * (`apps/grove/src/floating-chat.ts`); both sides take the ids from agar's
 * `CHAT_STATUS_ITEM_IDS`, and each tests its half against agar's schema. The Agent's name and avatar never travel here: the shell reads them
 * from the host's directory by id, the id of the Agent Session the frame selects
 * or, while setup leaves no conversation open, the one Grove names as the chat's.
 */
export const chatStatusIds = CHAT_STATUS_ITEM_IDS;

export type ChatActivity = "idle" | "thinking" | "speaking";

export type ChatStatus = Readonly<{
  /** The Agent the chat is for before a conversation selects one, as Grove names it. */
  agentId: string | null;
  activity: ChatActivity;
  /** The open conversation has a settled turn the person has not seen. */
  unread: boolean;
  openInGrove: { disabled: boolean } | null;
  options: readonly { id: string; text: string; disabled: boolean }[];
}>;

/** No frame is reporting: no activity, no actions, nothing to be unread. */
export const quietChatStatus: ChatStatus = {
  agentId: null,
  activity: "idle",
  unread: false,
  openInGrove: null,
  options: [],
};

function activityOf(text: string): ChatActivity {
  return text === "thinking" || text === "speaking" ? text : "idle";
}

/** The chat's readouts from the frame's declared items; anything else is ignored. */
export function chatStatusFrom(items: readonly AppStatusItem[]): ChatStatus {
  let status = quietChatStatus;
  for (const item of items) {
    if (item.id === chatStatusIds.agent && item.kind === "text")
      status = { ...status, agentId: item.text };
    else if (item.id === chatStatusIds.activity && item.kind === "text")
      status = { ...status, activity: activityOf(item.text) };
    else if (item.id === chatStatusIds.unread && item.kind === "text")
      status = { ...status, unread: item.text === "yes" };
    else if (item.id === chatStatusIds.openInGrove && item.kind === "button")
      status = { ...status, openInGrove: { disabled: item.disabled === true } };
    else if (item.id === chatStatusIds.options && item.kind === "menu")
      status = {
        ...status,
        options: item.options.map((option) => ({
          id: option.id,
          text: option.text,
          disabled: option.disabled === true,
        })),
      };
  }
  return status;
}
