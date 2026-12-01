import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { seededAvatar } from "@fungi.computer/sprite/avatar";
import type { AppStatusAction } from "@fungi.computer/agar";
import { Button } from "@fungi.computer/caps/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@fungi.computer/caps/components/dropdown-menu";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  WindowActions,
  WindowBody,
  WindowFrame,
  WindowHeader,
} from "@fungi.computer/caps/components/window";
import {
  useLayer,
  useMaosaicoItem,
  useMaosaicoLayout,
} from "@fungi.computer/maosaico";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import { AvatarPreview } from "../AvatarPreview.js";
import type { AgentRecord } from "../agent-record.js";
import type { DesktopGill, DesktopLayout } from "../desktop-layout.js";
import { useWindowMotion } from "../use-window-motion.js";
import type { ChatWindow } from "../window-session.js";
import {
  chatStatusFrom,
  chatStatusIds,
  quietChatStatus,
  type ChatStatus,
} from "./chat-status.js";
import { FloatToggle } from "./float-toggle.js";
import {
  SurfaceGill,
  type SurfaceHandle,
  type SurfaceMount,
} from "./surface-gill.js";

/** How long the Sprite speaks after a reply lands in a minimized chat. */
const replySpeakMs = 4_000;
const chatId = "chat";
const minima = { width: 320, height: 240 };

/** Where the chat floats until it is moved: bottom right, clear of tile bars. */
function defaultFrame(bounds: { width: number; height: number }) {
  const width = Math.min(380, bounds.width);
  const height = Math.max(minima.height, Math.min(600, bounds.height - 64));
  return {
    x: Math.max(0, bounds.width - width - 16),
    y: Math.max(0, bounds.height - height - 16),
    width,
    height,
  };
}

/**
 * The desktop's chat as an ordinary window: the same frame, header, drag and
 * stacking as an App's window, around the chat's App frame. It floats over the
 * tiles or tiles with the rest; Minimize leaves only the Sprite in the top bar,
 * which brings it back. On a phone it is a bottom sheet with no drag or float
 * control. The Agent the frame selects names the header and draws the Sprite
 * (read from the host's directory); until it is known the Sprite is Shiitake
 * the mascot, thinking, the header says "Your Agent" and the body says it is
 * getting ready, so the first paint is never an empty box.
 */
export function ChatPane(props: Parameters<typeof ChatPaneBody>[0]) {
  // Its first frame is placed against the measured workspace, and its motion
  // starts with the element, so the window is not registered until the
  // workspace has a size and both the windows layer and the top bar's slot exist.
  const { bounds } = useMaosaicoLayout();
  if (
    props.layer === null ||
    props.bar === null ||
    bounds.width === 0 ||
    bounds.height === 0
  )
    return null;
  return <ChatPaneBody {...props} />;
}

function ChatPaneBody({
  item,
  catalog,
  apps,
  mount,
  bar,
  layer,
  phone,
  chat,
  onChange,
  readAgent,
}: {
  item: DesktopLayout["items"][number];
  catalog: readonly DesktopGill[];
  apps: WorkbenchDirectory["apps"];
  mount: SurfaceMount;
  /** The top bar's end slot, which holds the Sprite button. */
  bar: HTMLElement | null;
  /** The windows layer the pane is drawn in. */
  layer: HTMLElement | null;
  phone: boolean;
  /** The member's chat window: float or tile, frame, minimized, last Agent. */
  chat: ChatWindow;
  onChange: (change: Partial<ChatWindow>) => void;
  /** One Agent from the host's directory; absent on a host that has none. */
  readAgent?: ((agentId: string) => Promise<AgentRecord | null>) | undefined;
}) {
  const [status, setStatus] = useState<ChatStatus>(quietChatStatus);
  // The frame has reported once: Grove has loaded and drawn its own state, so
  // the shell's stand-in body gives way to it.
  const [reported, setReported] = useState(false);
  const [handle, setHandle] = useState<SurfaceHandle | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentRecord | null>(null);
  // The remembered Agent stands in only until the frame names one, and never
  // gets a seeded look: a record the directory does not have is ignored.
  const reportedId = selectedId ?? status.agentId;
  const fromHint = reportedId === null && chat.agentId !== null;
  const agentId = reportedId ?? chat.agentId;
  // The directory has answered for this Agent, with a record, none or a failure.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (reportedId !== null && reportedId !== chat.agentId)
      onChange({ agentId: reportedId });
  }, [reportedId, chat.agentId, onChange]);
  useEffect(() => {
    setAgent(null);
    setSettled(readAgent === undefined);
    if (agentId === null || readAgent === undefined) return;
    let current = true;
    readAgent(agentId).then(
      (record) => {
        if (!current) return;
        setAgent(record);
        setSettled(true);
      },
      (cause: unknown) => {
        console.error("The chat's Agent could not be read", cause);
        if (current) setSettled(true);
      },
    );
    return () => {
      current = false;
    };
  }, [agentId, readAgent]);
  const open = !chat.minimized;
  // Hidden while minimized, so Grove does not take a minimized reply as seen.
  useEffect(() => {
    void handle?.setVisibility?.(open ? "visible" : "hidden");
  }, [handle, open]);
  const events = useRef({
    onStatusItems: (items: Parameters<typeof chatStatusFrom>[0]) => {
      setReported(true);
      setStatus(chatStatusFrom(items));
    },
    onAgentSession: (selection: { agentId: string } | null) => {
      setSelectedId(selection === null ? null : selection.agentId);
    },
    onHandle: (next: SurfaceHandle | null) => {
      setHandle(next);
      // A released or failed frame leaves no dot, Sprite activity or actions
      // behind: nothing would answer them.
      if (next === null) setStatus(quietChatStatus);
    },
  });
  const act = useCallback(
    (action: AppStatusAction) => {
      void handle?.activateStatus?.(action);
    },
    [handle],
  );

  // A turn that settles while the chat is minimized raises Grove's unread
  // flag. It makes the Sprite speak for a moment, so the person sees it
  // answered without opening the chat.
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
  // The Agent's own Sprite, from the directory record. While that loads the
  // button shows Shiitake the mascot (null); the seed stands in only once the
  // directory has answered with no record or failed.
  const settledForSeed = settled && !fromHint;
  const avatar =
    agent?.avatar ??
    (agentId === null || !settledForSeed ? null : seededAvatar(agentId));
  const activity =
    speaking && unread && status.activity === "idle"
      ? "speaking"
      : status.activity;
  // Until the Agent is known and the frame has reported, the header says so,
  // never the bare word "Chat", and the Sprite thinks.
  const waiting =
    !reported && agent === null && !(agentId !== null && settledForSeed);
  const shownActivity = waiting ? "thinking" : activity;

  const layout = useMaosaicoLayout();
  const popover = useLayer("popover");
  const frame = chat.frame ?? defaultFrame(layout.bounds);
  const floats = chat.floats || layout.mode === "floating";
  const binding = useMaosaicoItem(
    { id: chatId, frame, minima },
    { participating: open && !phone, floats: chat.floats },
  );
  const element = useWindowMotion(binding, layout.interacting, layout.bounds);
  const { x, y, width, height } = binding.frame;
  const kept = useRef(chat.frame);
  kept.current = chat.frame;
  // Where it floats is kept with the member's windows; a phone's sheet and a
  // tiled arrangement are not it. The default place is stored only once moved.
  useEffect(() => {
    if (phone || !floats || layout.interacting || !open) return;
    const next = { x, y, width, height };
    const saved = kept.current ?? defaultFrame(layout.bounds);
    if (
      saved.x === next.x &&
      saved.y === next.y &&
      saved.width === next.width &&
      saved.height === next.height
    )
      return;
    onChange({ frame: next });
  }, [
    phone,
    floats,
    layout.interacting,
    layout.bounds,
    open,
    x,
    y,
    width,
    height,
    onChange,
  ]);
  const name = agent?.name ?? (waiting ? "Your Agent" : "Chat");
  const gill = catalog.find(
    (entry) =>
      entry.surfaceId === item.surfaceId && entry.gillId === item.gillId,
  );
  const app = apps.find((entry) => entry.surfaceId === item.surfaceId);
  const declaration = app?.gills.find((entry) => entry.id === item.gillId);
  if (bar === null) return null;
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
      title={open ? "Collapse chat" : "Open chat"}
      data-activity={shownActivity}
      data-avatar={avatar === null ? undefined : JSON.stringify(avatar)}
      onClick={() => {
        onChange({ minimized: open });
        if (!open) binding.focus();
      }}
    >
      <AvatarPreview
        avatar={avatar}
        activity={shownActivity}
        className="tourtois-floating-chat-avatar"
      />
      {unread ? (
        <span
          className="tourtois-floating-chat-dot"
          role="status"
          aria-label="New messages"
        />
      ) : null}
    </button>
  );
  const pane =
    app && declaration?.view === "surface" && gill && layer
      ? createPortal(
          <WindowFrame
            ref={phone ? undefined : element}
            className="tourtois-pane tourtois-chat-pane"
            aria-label={name}
            active={binding.active}
            floating={floats}
            data-chat-pane
            data-sheet={phone ? "true" : undefined}
            data-floats={floats ? "true" : "false"}
            hidden={!open}
            onFocusCapture={() => {
              binding.focus();
            }}
            onPointerDownCapture={() => {
              binding.focus();
            }}
            style={phone ? layout.stackingStyle : binding.stackingStyle}
          >
            <WindowHeader
              title={name}
              density={floats ? "regular" : "compact"}
              handleProps={
                phone ? {} : { ...binding.props, onClick: binding.focus }
              }
              actions={
                <>
                  {status.openInGrove === null ? null : (
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={status.openInGrove.disabled}
                      onClick={() => {
                        act({ itemId: chatStatusIds.openInGrove });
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
                              act({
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
                  <FloatToggle
                    floats={chat.floats}
                    hidden={phone || layout.mode === "floating"}
                    onChange={(next) => {
                      onChange({ floats: next });
                    }}
                  />
                  <WindowActions
                    title={name}
                    onMinimize={() => {
                      onChange({ minimized: true });
                    }}
                  />
                </>
              }
            />
            <WindowBody className="tourtois-pane-body tourtois-chat-pane-body">
              <SurfaceGill
                title={declaration.title}
                appName={app.displayName ?? "App"}
                size={item.size}
                target={{
                  itemId: item.id,
                  surfaceId: item.surfaceId,
                  gillId: item.gillId,
                  floating: true,
                  hidden: !open,
                }}
                releaseId={app.releaseId}
                mount={mount}
                editing={false}
                events={events.current}
              />
              {reported ? null : (
                <div
                  className="tourtois-chat-loading"
                  role="status"
                  data-chat-loading
                >
                  <p>Getting ready…</p>
                </div>
              )}
            </WindowBody>
          </WindowFrame>,
          layer,
        )
      : null;
  return (
    <>
      {createPortal(toggle, bar)}
      {pane}
    </>
  );
}
