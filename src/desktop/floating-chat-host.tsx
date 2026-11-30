import { useCallback, useEffect, useRef, useState } from "react";
import type { AppStatusAction } from "@fungi.computer/agar";
import type { AgentRecord } from "../agent-record.js";
import type { DesktopGill, DesktopLayout } from "../desktop-layout.js";
import type { WorkbenchDirectory } from "@fungi.computer/nacre/workbench-directory";
import {
  chatStatusFrom,
  quietChatStatus,
  type ChatStatus,
} from "./chat-status.js";
import { FloatingChat } from "./floating-chat.js";
import {
  SurfaceGill,
  type SurfaceHandle,
  type SurfaceMount,
} from "./surface-gill.js";

/**
 * The chat widget's App frame, mounted the way its tile mounts it, with the
 * floating panel and button around it. The Agent the frame selects names the
 * Sprite and the header, read from the host's directory; the frame's status
 * items drive its activity, the dot and the header's actions. A collapsed panel
 * tells the frame it is hidden, so only an open chat counts as seen.
 */
export function FloatingChatHost({
  item,
  catalog,
  apps,
  mount,
  bar,
  panel,
  phone,
  open,
  onOpenChange,
  readAgent,
  onPin,
}: {
  item: DesktopLayout["items"][number];
  catalog: readonly DesktopGill[];
  apps: WorkbenchDirectory["apps"];
  mount: SurfaceMount;
  bar: HTMLElement | null;
  panel: HTMLElement | null;
  phone: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** One Agent from the host's directory; absent on a host that has none. */
  readAgent?: ((agentId: string) => Promise<AgentRecord | null>) | undefined;
  onPin: () => void;
}) {
  const [status, setStatus] = useState<ChatStatus>(quietChatStatus);
  const [handle, setHandle] = useState<SurfaceHandle | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentRecord | null>(null);
  // The Agent of the conversation the chat selected, else the one Grove names
  // while setup has no conversation open, so the button is never empty.
  const agentId = selectedId ?? status.agentId;
  // The directory has answered for this Agent, with a record, none or a failure.
  // Until then the Sprite waits, so a seeded look never swaps for the chosen one.
  const [settled, setSettled] = useState(false);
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
  // Hidden while collapsed, so Grove does not take a collapsed reply as seen.
  useEffect(() => {
    void handle?.setVisibility?.(open ? "visible" : "hidden");
  }, [handle, open]);
  const events = useRef({
    onStatusItems: (items: Parameters<typeof chatStatusFrom>[0]) => {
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
  const app = apps.find((entry) => entry.surfaceId === item.surfaceId);
  const declaration = app?.gills.find((entry) => entry.id === item.gillId);
  const gill = catalog.find(
    (entry) =>
      entry.surfaceId === item.surfaceId && entry.gillId === item.gillId,
  );
  if (!app || declaration?.view !== "surface" || !gill) return null;
  return (
    <FloatingChat
      bar={bar}
      panel={panel}
      phone={phone}
      open={open}
      onOpenChange={onOpenChange}
      agent={agent}
      agentId={agentId}
      agentSettled={settled}
      status={status}
      onPin={onPin}
      onAction={act}
    >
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
    </FloatingChat>
  );
}
