import { Button } from "@fungi.computer/caps/components/button";
import { LiquidProgress } from "@fungi.computer/caps/components/liquid-progress";
import { Status } from "@fungi.computer/caps/components/status";
import { toast } from "@fungi.computer/caps/components/toaster";
import { failureMessage } from "@fungi.computer/agar/errors";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { tourtoisQueryKeys } from "./queries.js";
import { approvalCreditAfter } from "@fungi.computer/approvals/text";
import { creditFill, creditSpend, type TeamCredit } from "./team-credit.js";

/** How often the bar asks again; no credit feed reaches the desktop. */
const refreshMs = 15_000;
/** And how often while the answer stays the same, or does not come. */
const quietRefreshMs = 60_000;

/** The host's credit read and the way to its Billing page. */
export type TeamCreditPort = Readonly<{
  teamId: string;
  read: (() => Promise<TeamCredit | null>) | undefined;
  watch?: ((onChanged: () => void) => () => void) | undefined;
  openBilling: () => void;
}>;
const TeamCreditContext = createContext<TeamCreditPort | null>(null);

/** Give the menu bar the host's credit read, when the host has one. */
export function TeamCreditSource({
  children,
  ...source
}: TeamCreditPort & Readonly<{ children: ReactNode }>) {
  return (
    <TeamCreditContext.Provider value={source}>
      {children}
    </TeamCreditContext.Provider>
  );
}

export function TeamCreditMeter({ phone }: Readonly<{ phone: boolean }>) {
  const source = useContext(TeamCreditContext);
  return source?.read === undefined ? null : (
    <Meter source={source} read={source.read} phone={phone} />
  );
}

/** It informs only: nothing here refuses or delays any work. */
function Meter({
  source,
  read,
  phone,
}: Readonly<{
  source: TeamCreditPort;
  read: () => Promise<TeamCredit | null>;
  phone: boolean;
}>) {
  const last = useRef("");
  const quiet = useRef(false);
  const client = useQueryClient();
  const queryKey = tourtoisQueryKeys.teamCredit(source.teamId);
  const credit = useQuery({
    queryKey,
    queryFn: async () => {
      const answer = await read();
      const said = JSON.stringify(answer);
      quiet.current = said === last.current;
      last.current = said;
      return answer;
    },
    // A member who may not see it is not asked again and again.
    refetchInterval: (query) => {
      if (query.state.data === null) return false;
      return quiet.current || query.state.status === "error"
        ? quietRefreshMs
        : refreshMs;
    },
    refetchOnWindowFocus: true,
  });
  useEffect(
    () =>
      source.watch?.(() => {
        // Reset, not merely invalidate: a changed or answered card must disappear
        // while reading again. Reset also cancels an older in-flight answer.
        void client.resetQueries({
          queryKey: tourtoisQueryKeys.teamCredit(source.teamId),
          exact: true,
        });
      }),
    [client, source.teamId, source.watch],
  );
  const quote = credit.data?.approvalQuote;
  useEffect(() => {
    if (quote == null) return;
    const remaining = quote.expiresAt - Date.now();
    // A freshly read expired quote (including clock skew) stays hidden,
    // without starting a zero-delay re-read loop.
    if (remaining <= 0) return;
    const timer = setTimeout(
      () => {
        void client.resetQueries({
          queryKey: tourtoisQueryKeys.teamCredit(source.teamId),
          exact: true,
        });
      },
      Math.min(2_147_483_647, remaining),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [client, source.teamId, quote]);
  // One toast an outage: polls that keep failing say nothing more.
  const told = useRef(false);
  const { error, isSuccess } = credit;
  useEffect(() => {
    if (isSuccess && told.current) {
      told.current = false;
      toast.dismiss("team-credit-unread");
    }
    if (error === null || told.current) return;
    told.current = true;
    toast.error(failureMessage("Could not read the Team's credit", error), {
      id: "team-credit-unread",
      toasterId: WORKBENCH_NOTICES,
    });
  }, [error, isSuccess]);
  const failed = error;
  if (credit.data === null) return null;
  const shown = credit.data && creditFill(credit.data);
  const amount = shown?.label ?? (failed ? "Credit unread" : "Reading credit");
  // The whole-job ceiling makes the after-this amount a conservative lower bound.
  const pending =
    !credit.isFetching &&
    !failed &&
    quote != null &&
    quote.expiresAt > Date.now()
      ? quote
      : undefined;
  const spend =
    pending !== undefined && credit.data
      ? creditSpend(credit.data, pending.priceMilliunits / 100_000)
      : undefined;
  const words =
    pending === undefined || !credit.data
      ? amount
      : approvalCreditAfter(credit.data.availableUsd, pending.priceMilliunits);
  return (
    <Button
      size="menubar"
      variant="ghost"
      className="tourtois-credit"
      data-phone={phone || undefined}
      aria-label={`Team credit: ${words}. Open Billing`}
      title={pending === undefined ? undefined : words}
      aria-busy={shown === undefined && !failed}
      onClick={source.openBilling}
    >
      {shown ? (
        <LiquidProgress
          aria-hidden
          tone={spend?.tone ?? "info"}
          className="tourtois-credit-bar"
          value={shown.percent}
          preview={spend && shown.percent * spend.remaining}
          max={100}
        />
      ) : (
        <span className="tourtois-credit-bar tourtois-credit-empty" />
      )}
      {shown === undefined && failed ? <Status tone="error" /> : null}
      {phone && shown ? null : (
        <span className="tourtois-credit-label">{words}</span>
      )}
    </Button>
  );
}
