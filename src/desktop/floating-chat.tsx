import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Ellipsis, Pin } from "lucide-react";
import { seededAvatar } from "@fungi.computer/sprite/avatar";
import type { AppStatusAction } from "@fungi.computer/agar";
import { Button } from "@fungi.computer/caps/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { MaosaicoRank, useLayer } from "@fungi.computer/maosaico";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import { AvatarPreview } from "../AvatarPreview.js";
import type { AgentRecord } from "../agent-record.js";
import { chatStatusIds, type ChatStatus } from "./chat-status.js";

/** How long the Sprite speaks after a reply lands in a collapsed chat. */
const replySpeakMs = 4_000;

/**
 * The desktop's chat as a floating panel above the windows, so opening an App
 * never covers it. The live Sprite lives in the round button, the one avatar in
 * the chat: it sits at the right end of the shell's top bar, so a collapsed
 * chat covers nothing, and the panel opens from the top-right corner just
 * below the bar. Clicking the Sprite toggles the panel. On a phone the open
 * panel is a bottom sheet and the toggle stays in the top bar. The chat stays
 * mounted while collapsed, so nothing typed or scrolled is lost.
 *
 * The button and the panel are drawn inside the top bar, in that order of its
 * visual layout: the button, the bar's right-hand controls, then the panel. So
 * Tab reaches the panel after them and before the windows. Kept in a layer root
 * at the end of the shell, the panel came last in the page's tab order, and Tab
 * out of the last window then wrapped past the top bar, which left the account
 * menu unreachable from the keyboard. Its CSS lifts it out of the bar, over the
 * windows. Because the bar is the "Application menu bar" landmark, the panel
 * carries a landmark of its own (a complementary region named for the Agent),
 * so a screen reader does not read the conversation as a menu-bar item.
 */
export function FloatingChat({
  bar,
  panel,
  phone,
  open,
  onOpenChange,
  agent,
  agentId,
  agentSettled,
  status,
  onPin,
  onAction,
  children,
}: {
  /** The top bar's end slot, which holds the button. */
  bar: HTMLElement | null;
  /** The top bar's last slot, which holds the open panel. */
  panel: HTMLElement | null;
  phone: boolean;
  /** Whether the panel is open; the member's last choice is kept with their windows. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The Agent this chat belongs to, as the host's directory records it. */
  agent: AgentRecord | null;
  /** Its id as soon as the chat selects a conversation, before the record loads. */
  agentId: string | null;
  /** The directory has answered for that Agent: only then may its seed stand in. */
  agentSettled: boolean;
  /** What the chat frame reports: the Agent's activity, unread flag and actions. */
  status: ChatStatus;
  onPin: () => void;
  /** Use one of the frame's own actions, such as Open in Grove. */
  onAction: (action: AppStatusAction) => void;
  children: ReactNode;
}) {
  // A turn that settles while the panel is collapsed raises Grove's own unread
  // flag, a reply or a failure alike. It makes the Sprite speak for a moment, so
  // the person sees it answered without opening the chat.
  const unread = !open && status.unread;
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!unread) return;
    setSpeaking(true);
    const timer = setTimeout(() => {
      setSpeaking(false);
    }, replySpeakMs);
    return () => {
      clearTimeout(timer);
    };
  }, [unread]);
  // The Agent's own Sprite, from the directory record. While that loads nothing
  // is drawn, so a seeded look never swaps for the chosen one; the seed stands in
  // only once the directory has answered with no record or failed.
  const avatar =
    agent?.avatar ??
    (agentId === null || !agentSettled ? null : seededAvatar(agentId));
  const activity =
    speaking && unread && status.activity === "idle"
      ? "speaking"
      : status.activity;
  const panelId = useId();
  const popover = useLayer("popover");
  if (bar === null || panel === null) return null;
  const toggle = (
    <button
      type="button"
      className="btn btn-circle btn-ghost tourtois-floating-chat-button"
      aria-label={
        open
          ? "Collapse chat"
          : unread
            ? "Open chat, new messages"
            : "Open chat"
      }
      aria-expanded={open}
      aria-controls={panelId}
      title={open ? "Collapse chat" : "Open chat"}
      data-activity={activity}
      data-avatar={avatar === null ? undefined : JSON.stringify(avatar)}
      onClick={() => {
        onOpenChange(!open);
      }}
    >
      {avatar === null ? null : (
        <AvatarPreview
          avatar={avatar}
          activity={activity}
          className="tourtois-floating-chat-avatar"
        />
      )}
      {unread ? (
        <span
          className="tourtois-floating-chat-dot"
          role="status"
          aria-label="New messages"
        />
      ) : null}
    </button>
  );
  return (
    <>
      {createPortal(toggle, bar)}
      {createPortal(
        <MaosaicoRank
          layer="chrome"
          className="tourtois-floating-chat"
          data-floating-chat
          data-open={open ? "true" : "false"}
          data-sheet={phone ? "true" : undefined}
        >
          <section
            id={panelId}
            role="complementary"
            aria-label={agent?.name ?? "Chat"}
            className="tourtois-floating-chat-panel"
            hidden={!open}
          >
            <header className="tourtois-floating-chat-header">
              {/* The Agent's name, as Grove's own header showed it; "Chat" until it is known. */}
              <span className="tourtois-floating-chat-title">
                {agent?.name ?? "Chat"}
              </span>
              <span className="tourtois-floating-chat-actions">
                {status.openInGrove === null ? null : (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={status.openInGrove.disabled}
                    onClick={() => {
                      onAction({ itemId: chatStatusIds.openInGrove });
                    }}
                  >
                    Open in Grove
                  </Button>
                )}
                {status.options.length === 0 ? null : (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <IconButton
                          aria-label="Conversation options"
                          icon={<Ellipsis />}
                        />
                      }
                    />
                    <DropdownMenuContent align="end" container={popover}>
                      {status.options.map((option) => (
                        <DropdownMenuItem
                          key={option.id}
                          disabled={option.disabled}
                          onSelect={() => {
                            onAction({
                              itemId: chatStatusIds.options,
                              optionId: option.id,
                            });
                          }}
                        >
                          {option.text}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {phone ? null : (
                  <IconButton
                    aria-label="Pin to desktop"
                    title="Pin to desktop"
                    icon={<Pin />}
                    onClick={onPin}
                  />
                )}
              </span>
            </header>
            <div className="tourtois-floating-chat-body">{children}</div>
          </section>
        </MaosaicoRank>,
        panel,
      )}
    </>
  );
}
