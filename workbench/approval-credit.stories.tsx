import { useCallback, useEffect, useRef, useState } from "react";
import type { StoryDefault } from "@ladle/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { approvals } from "@fungi.computer/agar/approvals";
import { createQueryClient } from "@fungi.computer/agar/query";
import { connectAppHost, type AppHost } from "@fungi.computer/agar/host";
import { connectApp } from "@fungi.computer/agar-browser";
import type { AppRoot } from "@fungi.computer/agar";
import { AppApprovalsHandle } from "@fungi.computer/oyster/approvals";
import { GroveApp } from "../../grove/src/grove-app.js";
import { createApprovalsFixture } from "../../grove/workbench/approvals-fixture.js";
import { useWorkbenchWindowChrome } from "../../grove/workbench/window-chrome.fixture.js";
import { ApprovalPreviews } from "../../hub/src/app-surface/approval-preview.js";
import { teamCreditSchema } from "../src/team-credit.js";
import { TeamCreditSource } from "../src/team-credit-meter.js";
import { DesktopMenuBar } from "../src/DesktopMenuBar.js";
import { TourtoisLayers } from "../src/layers.js";
import "@fungi.computer/parakeet/styles.css";

export default { title: "Approval credit" } satisfies StoryDefault;

function approvalHost() {
  const paths = {
    list: "list",
    get: "get",
    answer: "answer",
    setAutoApprove: "set-auto-approve",
    getFullAccess: "get-full-access",
    setFullAccess: "set-full-access",
  } as const;
  return new AppApprovalsHandle((method, input, { signal }) =>
    fetch(
      "/api/teams/quote-proof/apps/default/grove/approvals/" + paths[method],
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal,
      },
    ),
  );
}

/** A real App frame and maintained SDK transport; the proof owns HTTP only. */
export function ExactQuote() {
  const [client] = useState(createQueryClient);
  const [previews] = useState(() => new ApprovalPreviews());
  const watchCredit = useCallback(
    (listener: () => void) => previews.watch(listener),
    [previews],
  );
  const [open, setOpen] = useState(true);
  const [failure, setFailure] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const theme =
    new URLSearchParams(window.location.search).get("theme") ?? "light";
  useEffect(() => {
    const child = frame.current?.contentWindow;
    if (!open || !child) return;
    const controller = new AbortController();
    const authority = approvalHost();
    const slot = previews.mount(({ recordId }) =>
      authority.get({
        recordId,
        readsFingerprint: true,
        readsPrice: true,
      }),
    );
    let mounted: AppHost | undefined;
    void connectAppHost({
      appWindow: child,
      hostWindow: window,
      expectedAppOrigin: window.location.origin,
      signal: controller.signal,
      launch: {
        capabilities: [{ ...approvals, handle: approvalHost() }],
        identity: {
          appId: "grove",
          releaseId: "quote-proof",
          surfaceId: "main",
        },
        context: {
          version: 0,
          value: {
            computerId: null,
            focus: { editing: false, surface: null },
            openRequest: null,
            visibility: "visible",
          },
        },
        lifecycle: { version: 0, value: "connected" },
        reservedChords: { version: 0, value: [] },
        theme: { version: 0, value: theme },
      },
      handlers: {
        invokeReservedChord: () => Promise.resolve(),
        onDisconnect: () => {
          slot.close();
          return Promise.resolve();
        },
        openNavigation: () => Promise.resolve(),
        registerCommands: () =>
          Promise.resolve({
            update: () => undefined,
            dispose: () => undefined,
          }),
        reportFocus: () => Promise.resolve(),
        reportAgentSessionSelection: () => Promise.resolve(),
        reportApprovalPreview: async (reference, receive) => {
          await slot.report(reference, receive);
        },
        notify: () => Promise.resolve(),
        clearNotice: () => Promise.resolve(),
      },
    }).then(
      (host) => {
        mounted = host;
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) setFailure(String(cause));
      },
    );
    return () => {
      slot.close();
      controller.abort();
      mounted?.dispose();
    };
  }, [open, previews, theme]);
  return (
    <QueryClientProvider client={client}>
      <TourtoisLayers>
        <TeamCreditSource
          teamId="quote-proof"
          read={() =>
            previews.readCredit(async () => {
              const response = await fetch(
                "/api/teams/quote-proof/billing/balance",
              );
              if (response.status === 403) return null;
              if (!response.ok) throw new Error("Fixture credit read failed");
              const credit = teamCreditSchema.parse(await response.json());
              return credit;
            })
          }
          watch={watchCredit}
          openBilling={() => undefined}
        >
          <div
            className="flex flex-col"
            style={{ height: "100dvh" }}
            data-grove-window
          >
            <DesktopMenuBar
              phone={window.innerWidth < 600}
              teamName="Garden"
              focusedId={null}
              title="Grove"
              appBar={null}
              tiled={false}
              onOpenSettings={() => undefined}
            />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
              }}
            >
              Close App
            </button>
            {failure === "" ? null : <p role="alert">{failure}</p>}
            {open ? (
              <iframe
                ref={frame}
                title="Grove approval frame"
                className="min-h-0 flex-1 border-0"
                src={
                  window.location.origin +
                  "/?story=approval-credit--card-app&mode=preview&theme=" +
                  theme
                }
              />
            ) : null}
          </div>
        </TeamCreditSource>
      </TourtoisLayers>
    </QueryClientProvider>
  );
}

/** The inner frame uses the same member-bound approval capability as production. */
export function CardApp() {
  const [client] = useState(createQueryClient);
  const [fixture] = useState(createApprovalsFixture);
  const chrome = useWorkbenchWindowChrome();
  const [connection, setConnection] = useState<AppRoot | null>(null);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let connected: AppRoot | undefined;
    void connectApp({ host: "parent", signal: controller.signal }).then(
      (root) => {
        connected = root;
        if (controller.signal.aborted) {
          root.dispose();
          return;
        }
        fixture.capabilities.provide(
          approvals,
          root.capabilities.require(approvals),
        );
        if (fixture.connection)
          setConnection({
            ...fixture.connection,
            ui: root.ui,
            window: {
              ...fixture.connection.window,
              navigation: chrome.navigation,
            },
          });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) setFailure(String(cause));
      },
    );
    return () => {
      controller.abort();
      connected?.dispose();
    };
  }, [fixture, chrome.navigation]);
  return (
    <QueryClientProvider client={client}>
      {failure === "" ? null : <p role="alert">{failure}</p>}
      <div
        className="flex flex-col"
        style={{ height: "100dvh" }}
        data-grove-window
      >
        {chrome.header}
        <GroveApp connection={connection} services={fixture.services} />
      </div>
    </QueryClientProvider>
  );
}
