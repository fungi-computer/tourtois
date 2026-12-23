import type { Story, StoryDefault } from "@ladle/react";
import { useState } from "react";
import { z } from "zod";
import type { AppStatusItem } from "@fungi.computer/agar";
import { StatusBarGrip } from "@fungi.computer/caps/blocks/app-status-bar";
import {
  WindowBody,
  WindowFrame,
  WindowHeader,
} from "@fungi.computer/caps/components/window";
import { WindowStatusBar } from "../src/AppPane.js";
import type { AppWindowProjection } from "../src/app-windows.js";
import "./workbench.css";

export default { title: "Window footer" } satisfies StoryDefault;

const footerCase = z.enum(["grove", "beside", "empty", "attached"]);
const footerWidth = z.enum(["320", "340", "390"]).transform(Number);
const computers = [
  { computerId: "workbench", name: "Workbench" },
  { computerId: "long", name: "Development Computer with a long full name" },
];
const agents = [
  { id: "gardener", text: "Gardener" },
  { id: "long", text: "An Agent with a long full name" },
];

/** Real host footer, including #3138's shared no-Computer picker. */
export const Pickers: Story = () => {
  const query = new URLSearchParams(window.location.search);
  const profile = footerCase.parse(query.get("footerCase") ?? "grove");
  const width = footerWidth.parse(query.get("footerWidth") ?? "340");
  const phone = window.matchMedia("(max-width: 540px)").matches;
  const [container] = useState(() => document.createElement("div"));
  const [computer, setComputer] = useState<string | null>(
    profile === "attached" ? "long" : null,
  );
  const [agent, setAgent] = useState("gardener");
  const [closed, setClosed] = useState(false);
  const [action, setAction] = useState("");
  const title =
    profile === "empty" ? "Shed" : profile === "attached" ? "Inkcap" : "Grove";
  const items: readonly AppStatusItem[] =
    profile === "grove" || profile === "beside"
      ? [
          {
            kind: "picker",
            id: "home-computer",
            text: "Computer",
            plural: "Computers",
            value: computer,
            placeholder: "Choose a Computer",
            options: computers.map((item) => ({
              id: item.computerId,
              text: item.name,
            })),
          },
          {
            kind: "picker",
            id: "conversation-agent",
            text: "Agent",
            plural: "Agents",
            value: agent,
            placeholder: "Choose an Agent",
            options: agents,
          },
          {
            kind: "button",
            id: "navigation",
            text: "Agents and conversations",
            title: "Agents and conversations",
            icon: "folder",
          },
          ...(profile === "beside" && !closed
            ? [
                {
                  kind: "button" as const,
                  id: "close-beside",
                  text: "Close beside",
                },
              ]
            : []),
        ]
      : profile === "attached"
        ? [{ kind: "text", id: "saved", text: "All changes saved", end: true }]
        : [];
  const projection: AppWindowProjection = {
    windowId: `app:${title.toLowerCase()}`,
    container,
    status: "ready",
    generation: 1,
    navigation: null,
    statusItems: items,
    launch: {
      windowId: `app:${title.toLowerCase()}`,
      surfaceId: title.toLowerCase(),
      installationId: null,
      appId: title.toLowerCase(),
      releaseId: "footer-proof",
      title,
      href: `/apps/${title.toLowerCase()}${computer ? `?computerId=${encodeURIComponent(computer)}` : ""}`,
      openRequest: null,
      roles: [],
      commands: [],
      ...(profile === "empty"
        ? { computers: [] }
        : profile === "attached"
          ? { computers }
          : {}),
    },
  };
  return (
    <main
      className="tourtois-study"
      style={{ display: "grid", placeItems: "center" }}
    >
      <WindowFrame
        active
        floating
        data-footer-probe={profile}
        style={{ width, maxWidth: "100%", height: 300 }}
      >
        <WindowHeader title={title} density="compact" />
        <WindowBody style={{ padding: "var(--spacing-lg)" }}>
          <output aria-live="polite" data-footer-action>
            {action}
          </output>
        </WindowBody>
        <WindowStatusBar
          projection={projection}
          windowWidth={width}
          onSelectComputer={setComputer}
          onChooseComputer={() => {
            setAction("Computer permissions requested");
          }}
          onNewComputer={() => {
            setAction("New Computer requested");
          }}
          onAction={(event) => {
            if (event.itemId === "home-computer" && event.optionId)
              setComputer(event.optionId);
            else if (event.itemId === "conversation-agent" && event.optionId)
              setAgent(event.optionId);
            else if (event.itemId === "close-beside") setClosed(true);
            else setAction(event.itemId);
          }}
          grip={phone ? undefined : <StatusBarGrip />}
        />
      </WindowFrame>
    </main>
  );
};
