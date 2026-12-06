import type { Story, StoryDefault } from "@ladle/react";
import { Toaster } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES } from "../src/app-toast.js";
import { useEffect, useRef, useState } from "react";
import {
  AppAccessConsent,
  type AppAccessRequest,
} from "../src/AppAccessConsent.js";

export default { title: "Desktop / App Consent" } satisfies StoryDefault;

function consent(
  resource: "agents" | "computers" | "both" | "create",
  outcome: "ready" | "saving" | "failed" = "ready",
): Story {
  const Story: Story = () => {
    const [open, setOpen] = useState(true);
    const attempted = useRef(false);
    useEffect(() => {
      if (outcome === "ready") return;
      const attempt = () => {
        if (attempted.current) return true;
        const buttons = document.querySelectorAll<HTMLButtonElement>(
          '[role="dialog"] button',
        );
        const allow = [...buttons].find(
          (button) => button.textContent.trim() === "Approve",
        );
        if (!allow || allow.disabled) return false;
        attempted.current = true;
        allow.click();
        return true;
      };
      const observer = new MutationObserver(() => {
        if (attempt()) observer.disconnect();
      });
      if (!attempt())
        observer.observe(document.body, { childList: true, subtree: true });
      return () => {
        observer.disconnect();
      };
    }, []);
    const request: AppAccessRequest = {
      appName:
        resource === "agents"
          ? "Grove"
          : resource === "computers"
            ? "Inkcap"
            : resource === "create"
              ? "Shed"
              : "Prints",
      agents:
        resource === "computers" || resource === "create"
          ? []
          : ["agent.list", "agent.manage", "agent.read", "agent.send"],
      computers:
        resource === "agents"
          ? []
          : resource === "create"
            ? [
                "computer.list",
                "computer.readFile",
                "computer.execute",
                "computer.create",
              ]
            : ["computer.list", "computer.readFile", "computer.writeFile"],
      // A refused save resolves false and declines; only a rejected save keeps
      // the dialog open and toasts why it could not be saved.
      allow: () =>
        outcome === "saving"
          ? new Promise<boolean>(() => undefined)
          : outcome === "failed"
            ? Promise.reject(new Error("Your Team did not answer"))
            : Promise.resolve(true),
      settle: () => {
        setOpen(false);
      },
    };
    return (
      <>
        <AppAccessConsent request={open ? request : null} />
        <Toaster id={WORKBENCH_NOTICES} closeButton />
      </>
    );
  };
  return Story;
}

export const AgentAccess = consent("agents");
export const ComputerAccess = consent("computers");
/** Shed asks to read, run commands, and create billed Computers. */
export const CreateComputersAccess = consent("create");
export const CombinedAccess = consent("both");
export const SavingAccess = consent("both", "saving");
export const FailedAccess = consent("both", "failed");
