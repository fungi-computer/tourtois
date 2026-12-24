import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { SettingsSectionHead } from "./settings-item.js";
import { AppError } from "@fungi.computer/agar";
import {
  readComputerFailure,
  describeComputerRefusal,
} from "@fungi.computer/agar/computer";
import {
  computerIdleSleepAfterText,
  computerRestartConfirmationText,
} from "@fungi.computer/agar/computer-contracts";
import {
  computerCreateInputSchema,
  computerQueueNotice,
  computerSizeCatalog,
  computerSizeOrder,
  computerSizeResourcesText,
  type ComputerCreditNeed,
} from "@fungi.computer/agar/computer-contracts";
import { optimisticMutation } from "@fungi.computer/agar/query";
import { SectionHeading } from "@fungi.computer/caps/blocks/section-heading";
import { Button } from "@fungi.computer/caps/components/button";
import { DataList, DataRow } from "@fungi.computer/caps/components/data-list";
import { Field, FormFooter } from "@fungi.computer/caps/components/field";
import { KeycapButton } from "@fungi.computer/caps/components/keycap";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { Status } from "@fungi.computer/caps/components/status";
import { toast } from "@fungi.computer/caps/components/toaster";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { Switch } from "@fungi.computer/caps/components/switch";
import {
  SchemaForm,
  field,
  useSchemaForm,
  type SubmitResult,
} from "@fungi.computer/caps/form";
import { Sigil } from "@fungi.computer/sigils";
import { SettingsItem } from "./settings-item.js";
import {
  teamComputerDirectorySchema,
  teamComputerSchema,
  type TeamComputer,
} from "@fungi.computer/nacre/workbench";
import { workbenchDirectorySchema } from "@fungi.computer/nacre/workbench-directory";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import * as z from "zod";
import { requestIds } from "./team-directory.js";
import { tourtoisQueryKeys } from "./queries.js";

/** A Computer's size: its vCPUs and memory, chosen once at creation. */
export type ComputerSize = TeamComputer["size"];
/** What a size gives, with its price when the host bills for it. */
const sizeDetail = (
  size: ComputerSize,
  prices: OysterComputersPort["sizePrices"],
) =>
  [computerSizeResourcesText(size), prices?.[size]]
    .filter((part) => part !== undefined)
    .join(", ");

/** What to create: the owner's choices and the identity a retry reuses. */
export type ComputerCreateInput = Readonly<{
  name: string | undefined;
  size: ComputerSize;
  requestId: string;
}>;

/** One owner-fleet page returned by the public Computer controls port. */
export type ComputerPage = z.output<typeof teamComputerDirectorySchema>;

/** Host-supplied owner controls over the existing fleet, not a second inventory. */
export type OysterComputersPort = Readonly<{
  list(offset: number): Promise<ComputerPage>;
  create(input: ComputerCreateInput): Promise<TeamComputer>;
  /**
   * Hosts that bill a Computer by size say what each costs, such as
   * "$0.03 an hour". Hosts that do not bill omit it.
   */
  sizePrices?: Readonly<Record<ComputerSize, string>>;
  /** Hosts that bill say when the Team cannot pay for a new Computer. */
  creditNeeded?(): Promise<ComputerCreditNeed | null>;
  start(computerId: string): Promise<void>;
  /**
   * Hosts whose owner may stop a running Computer supply this. Durable
   * workspace files are kept; the next start brings them back.
   */
  stop?(computerId: string): Promise<void>;
  restart?(computerId: string, runtimeId: string): Promise<void>;
  /** Hosts that can stop a Computer also read whether it is running. */
  state?(computerId: string): Promise<ComputerRunReading>;
  internetAccess(computerId: string): Promise<boolean>;
  setInternetAccess(computerId: string, enabled: boolean): Promise<boolean>;
  keepAwake(computerId: string): Promise<boolean>;
  setKeepAwake(computerId: string, enabled: boolean): Promise<boolean>;
  /** Hosts that bill a running Computer's idle time say so beside Keep awake. */
  idleMetered?: true;
  /** Only hosts with a persisted default for new Apps supply selection. */
  selection?: Readonly<{
    selected(): Promise<string | null>;
    select(computerId: string): Promise<TeamComputer>;
  }>;
  /** Operator policy readback, when the host exposes it. Unknown locks writes. */
  egressPolicy?(): Promise<"enabled" | "globally-disabled" | "team-disabled">;
}>;

/** Whether a Computer's runtime is up, as the host reads it without waking it. */
export type ComputerRunState =
  "running" | "sleeping" | "starting" | "queued" | "start_failed";
/** A failed start says why when its host knows; older hosts send no reason. */
export type ComputerRunReading = Readonly<{
  state: ComputerRunState;
  runtimeId?: string | undefined;
  unresponsive?: boolean | undefined;
  reason?: string | undefined;
  /** For a queued start: its place in the host's queue, 1 being the next. */
  position?: number | undefined;
}>;
const computerRunStateSchema = z.object({
  runtimeId: z.string().min(1).max(128).optional(),
  unresponsive: z.boolean().optional(),
  state: z.enum(["running", "sleeping", "starting", "queued", "start_failed"]),
  reason: z.string().min(1).max(1_024).optional(),
  position: z.number().int().positive().optional(),
});

/** The durable per-Computer switches an owner manages. */
export type ComputerSwitchSetting = "internet-access" | "keep-awake";
const missingRuntime = z.strictObject({ error: z.literal("no_runtime") });
const switchUnavailable = z.strictObject({ error: z.literal("unavailable") });
/** The Team already runs its limit of Computers; `reason` says what lifts it. */
const capacityRefusal = z.looseObject({
  error: z.literal("capacity"),
  reason: z.string().min(1).max(1_024),
});

/**
 * The host answered that this Computer has no such switch (a local trial's
 * own machine has no sleep or egress policy). Unlike a failed check, there
 * is nothing to retry, so Settings draws no row for it.
 */
export class SwitchUnavailable extends Error {
  constructor() {
    super("This Computer does not have that setting.");
    this.name = "SwitchUnavailable";
  }
}
const computerSwitchSchema = z.strictObject({ enabled: z.boolean() });

async function request(url: URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
  if (
    response.status === 503 &&
    missingRuntime.safeParse(await response.clone().json()).success
  ) {
    const message =
      "This Computer has no runtime. Use the workspace Computer supplied by oyster try, or attach a runtime.";
    throw new AppError(message, {
      code: "COMPUTER_REFUSED",
      reason: "computer_refused",
      retryable: false,
      detail: message,
    });
  }
  if (
    response.status === 409 &&
    switchUnavailable.safeParse(await response.clone().json()).success
  )
    throw new SwitchUnavailable();
  if (response.status === 429) {
    const refused = capacityRefusal.safeParse(await response.clone().json());
    if (refused.success)
      throw new AppError(refused.data.reason, {
        code: "COMPUTER_REFUSED",
        reason: "computer_refused",
        retryable: false,
        detail: refused.data.reason,
      });
  }
  if (!response.ok) throw await readComputerFailure(response);
  return response;
}

/** Bind owner-admitted fleet controls to this trusted shell's host origin. */
export function createOysterComputersPort(origin: URL): OysterComputersPort {
  const read = (path: string, init?: RequestInit) =>
    request(new URL(path, origin), init);
  const switchPath = (computerId: string, setting: ComputerSwitchSetting) =>
    `/api/computers/${encodeURIComponent(computerId)}/${setting}`;
  const readSwitch = async (
    computerId: string,
    setting: ComputerSwitchSetting,
  ) => {
    const response = await read(switchPath(computerId, setting));
    return computerSwitchSchema.parse(await response.json()).enabled;
  };
  const writeSwitch = async (
    computerId: string,
    setting: ComputerSwitchSetting,
    enabled: boolean,
  ) => {
    const response = await read(switchPath(computerId, setting), {
      method: "PUT",
      body: JSON.stringify({ enabled }),
    });
    return computerSwitchSchema.parse(await response.json()).enabled;
  };
  return {
    list: async (offset) => {
      const response = await read(
        `/api/computers?${new URLSearchParams({ limit: "100", offset: String(offset) })}`,
      );
      return teamComputerDirectorySchema.parse(await response.json());
    },
    create: async ({ name, size, requestId }) => {
      const response = await read("/api/computers", {
        method: "POST",
        body: JSON.stringify(
          name === undefined ? { requestId, size } : { requestId, name, size },
        ),
      });
      return teamComputerSchema.parse(await response.json());
    },
    start: async (computerId) => {
      // Success acknowledges this start, not a durable or polled health state.
      const response = await read(
        `/api/computers/${encodeURIComponent(computerId)}/start`,
        {
          method: "POST",
        },
      );
      await response.json();
    },
    restart: async (computerId, runtimeId) => {
      const response = await read(
        `/api/computers/${encodeURIComponent(computerId)}/start`,
        {
          method: "POST",
          body: JSON.stringify({
            operation: "restart",
            runtimeId,
            confirmUnsavedFileLoss: true,
          }),
        },
      );
      await response.json();
    },
    stop: async (computerId) => {
      const response = await read(
        `/api/computers/${encodeURIComponent(computerId)}/stop`,
        { method: "POST" },
      );
      await response.json();
    },
    state: async (computerId) => {
      const response = await read(
        `/api/computers/${encodeURIComponent(computerId)}/state?reason=true`,
      );
      return computerRunStateSchema.parse(await response.json());
    },
    selection: {
      selected: async () => {
        const response = await read("/api/workbench/directory");
        return (
          workbenchDirectorySchema.parse(await response.json()).computer
            ?.computerId ?? null
        );
      },
      select: async (computerId) => {
        const response = await read("/api/computers/selected", {
          method: "PUT",
          body: JSON.stringify({ computerId }),
        });
        return teamComputerSchema.parse(await response.json());
      },
    },
    internetAccess: (computerId) => readSwitch(computerId, "internet-access"),
    setInternetAccess: (computerId, enabled) =>
      writeSwitch(computerId, "internet-access", enabled),
    keepAwake: (computerId) => readSwitch(computerId, "keep-awake"),
    setKeepAwake: (computerId, enabled) =>
      writeSwitch(computerId, "keep-awake", enabled),
  };
}

const computerSettings = {
  "internet-access": { label: "Internet access", sigil: "internet" },
  "keep-awake": { label: "Keep awake", sigil: "schedule" },
} as const;

/**
 * One per-Computer setting row, the same wherever a Computer's switches show:
 * a Sigil and label, help under it, and the control opposite.
 */
export function ComputerSettingRow({
  setting,
  description,
  error,
  children,
}: {
  setting: ComputerSwitchSetting;
  description?: ReactNode;
  error?: ReactNode;
  /** The setting's Switch, or a retry key while it cannot be read. */
  children: ReactElement;
}) {
  const { label, sigil } = computerSettings[setting];
  return (
    <DataRow>
      <Field
        orientation="horizontal"
        icon={<Sigil name={sigil} />}
        label={label}
        description={description}
        error={error}
      >
        {children}
      </Field>
    </DataRow>
  );
}

/** One durable per-Computer switch: same read, save, retry and error shape. */
function ComputerSwitch({
  setting,
  description,
  computer,
  queryKey,
  read,
  write,
  locked,
}: {
  setting: ComputerSwitchSetting;
  description?: string | undefined;
  computer: TeamComputer;
  queryKey: readonly unknown[];
  read: () => Promise<boolean>;
  write: (enabled: boolean) => Promise<boolean>;
  locked: boolean;
}) {
  const { label } = computerSettings[setting];
  const current = useQuery({ queryKey, queryFn: read });
  const update = useMutation(
    optimisticMutation({
      queryKey,
      apply: (_previous: boolean, enabled: boolean) => enabled,
      mutationFn: write,
    }),
  );
  if (current.error instanceof SwitchUnavailable) return null;
  return (
    <ComputerSettingRow
      setting={setting}
      description={description}
      error={
        current.isError
          ? `Could not check ${label} for ${computer.name}.`
          : update.isError
            ? `Could not save ${label} for ${computer.name}.`
            : undefined
      }
    >
      {current.isError ? (
        <Button
          size="sm"
          variant="outline"
          aria-label={`Retry ${label}`}
          onClick={() => {
            void current.refetch();
          }}
        >
          Retry
        </Button>
      ) : (
        <Switch
          aria-label={`${label} for ${computer.name}`}
          checked={current.data ?? false}
          disabled={locked || current.data === undefined || update.isPending}
          onCheckedChange={(enabled) => {
            update.mutate(enabled);
          }}
        />
      )}
    </ComputerSettingRow>
  );
}

const lockedReason = {
  enabled: undefined,
  "globally-disabled": "Internet access is locked by the global off switch.",
  "team-disabled": "Internet access is locked for this Team.",
  unavailable: undefined,
} as const;

function InternetAccess({
  teamId,
  computer,
  port,
  policy,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
  policy: "enabled" | "globally-disabled" | "team-disabled" | "unavailable";
}) {
  return (
    <ComputerSwitch
      setting="internet-access"
      description={lockedReason[policy]}
      computer={computer}
      queryKey={tourtoisQueryKeys.oysterInternetAccess(
        teamId,
        computer.computerId,
      )}
      read={() => port.internetAccess(computer.computerId)}
      write={(enabled) => port.setInternetAccess(computer.computerId, enabled)}
      locked={policy !== "enabled"}
    />
  );
}

function KeepAwake({
  teamId,
  computer,
  port,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
}) {
  return (
    <ComputerSwitch
      setting="keep-awake"
      computer={computer}
      queryKey={tourtoisQueryKeys.oysterKeepAwake(teamId, computer.computerId)}
      read={() => port.keepAwake(computer.computerId)}
      write={(enabled) => port.setKeepAwake(computer.computerId, enabled)}
      locked={false}
      description={keepAwakeHelp(port.idleMetered === true)}
    />
  );
}

/** Keep awake's help; hosts that bill idle time say so. */
export const keepAwakeHelp = (idleMetered: boolean) =>
  `${
    idleMetered
      ? "Stays on when idle, and idle time is charged."
      : "Stays on when idle."
  } Off, it sleeps after ${computerIdleSleepAfterText()} idle.`;

/**
 * The shared create input (`computerCreateInputSchema`: name and size), with
 * this form's labels. Shed's New Computer form reads the same schema.
 */
const createComputerSchema = (prices: OysterComputersPort["sizePrices"]) =>
  z.object({
    name: computerCreateInputSchema.shape.name.meta(
      field({
        label: "Name",
        icon: <Sigil name="computer" />,
        placeholder: "Leave blank for a generated name",
        maxLength: 256,
      }),
    ),
    size: computerCreateInputSchema.shape.size.meta(
      field({
        label: "Size",
        kind: "select",
        icon: <Sigil name="computer" />,
        options: Object.fromEntries(
          computerSizeOrder.map((size) => [
            size,
            `${computerSizeCatalog[size].label}: ${sizeDetail(size, prices)}`,
          ]),
        ),
        help: "Fixed when the Computer is created.",
      }),
    ),
  });

const stateDisplay = {
  running: { label: "Running", tone: "success" },
  sleeping: { label: "Sleeping", tone: "neutral" },
  starting: { label: "Starting", tone: "info" },
  queued: { label: "Queued", tone: "info" },
  start_failed: { label: "Start failed", tone: "error" },
} as const;

/** The runtime state of one Computer; polled while it is changing. */
function useComputerRunState(
  teamId: string,
  computer: TeamComputer,
  port: OysterComputersPort,
) {
  const read = port.state;
  return useQuery({
    queryKey: tourtoisQueryKeys.oysterComputerState(
      teamId,
      computer.computerId,
    ),
    enabled: read !== undefined,
    queryFn: () =>
      read === undefined
        ? Promise.reject(new Error("This host cannot read Computer state"))
        : read(computer.computerId),
    refetchInterval: (query) =>
      query.state.data?.state === "starting" ||
      query.state.data?.state === "queued"
        ? 2000
        : false,
  });
}

/** The state beside a Computer's name: a dot and one word. */
function ComputerRunStatus({
  teamId,
  computer,
  port,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
}) {
  const run = useComputerRunState(teamId, computer, port).data;
  const failure = run?.state === "start_failed" ? (run.reason ?? "") : null;
  const recovered = run?.state === "running" ? run.reason : undefined;
  useEffect(() => {
    if (!recovered) return;
    toast.warning(`${computer.name}: ${recovered}`, {
      toasterId: WORKBENCH_NOTICES,
      id: `computer-recovered:${computer.computerId}:${run?.runtimeId ?? recovered}`,
    });
  }, [recovered, computer.name, computer.computerId, run?.runtimeId]);
  const stopped = run?.state === "sleeping" ? run.reason : undefined;
  useEffect(() => {
    if (stopped === undefined) return;
    toast.error(`${computer.name} stopped: ${stopped}`, {
      toasterId: WORKBENCH_NOTICES,
      id: `computer-stopped:${computer.computerId}:${stopped}`,
    });
  }, [stopped, computer.name, computer.computerId]);
  useEffect(() => {
    if (failure === null) return;
    // One toast per failure: its id holds while the state is re-read.
    toast.error(
      failure === ""
        ? `${computer.name} didn't start. Start it again.`
        : `${computer.name} didn't start: ${failure}. Start it again.`,
      {
        toasterId: WORKBENCH_NOTICES,
        id: `start-failed:${computer.computerId}:${failure}`,
      },
    );
  }, [failure, computer.name, computer.computerId]);
  if (run === undefined) return null;
  const { label, tone } = run.unresponsive
    ? { label: "Not answering", tone: "error" as const }
    : stateDisplay[run.state];
  return (
    <Status
      size="compact"
      tone={tone}
      label={label}
      motion={
        run.state === "starting" || run.state === "queued" ? "pulse" : "none"
      }
    />
  );
}

/** One line under a queued Computer saying how many starts are ahead of it. */
function ComputerQueueNotice({
  teamId,
  computer,
  port,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
}) {
  const run = useComputerRunState(teamId, computer, port).data;
  if (run?.state !== "queued" || run.position === undefined) return null;
  return (
    <Status
      role="status"
      size="compact"
      tone="info"
      motion="pulse"
      className="tourtois-computer-queue min-h-8 min-w-0"
      label={computerQueueNotice(run.position)}
    />
  );
}

/**
 * A frozen guest needs explicit confirmation before its runtime is discarded.
 * Capture its ID when opening the dialog so a refresh cannot retarget it.
 */
export function ComputerStopButton({
  name,
  restart,
  busy,
  disabled = false,
  onConfirm,
}: {
  name: string;
  restart: string | undefined;
  busy: boolean;
  disabled?: boolean;
  onConfirm: (runtimeId?: string) => void;
}) {
  const [confirmation, setConfirmation] = useState<{
    runtimeId?: string;
  } | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const action = restart ? "Restart" : "Stop";
  const subject = confirmation?.runtimeId ? "Restart" : "Stop";
  return (
    <>
      <KeycapButton
        density="compact"
        label={busy && restart ? "Restarting…" : action}
        icon={<Sigil name={restart ? "run" : "stop"} />}
        aria-label={`${action} ${name}`}
        disabled={disabled || busy}
        onClick={() => {
          setConfirmation(restart ? { runtimeId: restart } : {});
        }}
      />
      <Dialog
        open={confirmation !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmation(null);
        }}
      >
        <DialogContent forceBackdrop initialFocus={cancel}>
          <DialogHeader>
            <DialogTitle>
              {subject} {name}?
            </DialogTitle>
            <DialogDescription>
              {confirmation?.runtimeId
                ? computerRestartConfirmationText
                : "Running commands end; files are kept."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose ref={cancel} render={<Button variant="ghost" />}>
              Cancel
            </DialogClose>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (!confirmation) return;
                const id = confirmation.runtimeId;
                setConfirmation(null);
                onConfirm(id);
              }}
            >
              {subject}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ComputerLifecycleKeys({
  teamId,
  computer,
  port,
  disabled,
  busy,
  onStart,
  onStop,
  onRestart,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
  disabled: boolean;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: (runtimeId: string) => void;
}) {
  const run = useComputerRunState(teamId, computer, port);
  const runId = run.data?.runtimeId;
  const restart =
    port.restart && run.data?.unresponsive && runId ? runId : undefined;
  const canStop = port.stop !== undefined && port.state !== undefined;
  if (canStop && run.data?.state === "running") {
    return (
      <ComputerStopButton
        name={computer.name}
        restart={restart}
        busy={busy}
        disabled={disabled}
        onConfirm={(id) => {
          if (id) onRestart(id);
          else onStop();
        }}
      />
    );
  }
  return (
    <KeycapButton
      density="compact"
      label="Start"
      icon={<Sigil name="run" />}
      aria-label={`Start ${computer.name}`}
      disabled={
        disabled ||
        busy ||
        run.data?.state === "starting" ||
        run.data?.state === "queued"
      }
      onClick={onStart}
    />
  );
}

type Action =
  | Readonly<{ kind: "create" } & ComputerCreateInput>
  | Readonly<{ kind: "restart"; computerId: string; runtimeId: string }>
  | Readonly<{ kind: "start" | "stop" | "select"; computerId: string }>;

/** Owner Settings over the host's existing inventory and optional default. */
export function OysterComputers({
  teamId,
  port,
  onChanged,
}: {
  teamId: string;
  port: OysterComputersPort;
  onChanged: () => void;
}) {
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const intent = useRef<Extract<Action, { kind: "create" }> | null>(null);
  const inventoryKey = tourtoisQueryKeys.oysterComputers(teamId);
  const selectionKey = tourtoisQueryKeys.oysterSelectedComputer(teamId);
  const selection = port.selection;
  const inventory = useQuery({
    queryKey: tourtoisQueryKeys.oysterComputerPage(teamId, offset),
    queryFn: () => port.list(offset),
  });
  const selected = useQuery({
    queryKey: selectionKey,
    enabled: selection !== undefined,
    queryFn: () =>
      selection === undefined
        ? Promise.reject(new Error("This host has no default Computer"))
        : selection.selected(),
  });
  const policy = useQuery({
    queryKey: tourtoisQueryKeys.oysterEgressPolicy(teamId),
    enabled: port.egressPolicy !== undefined,
    queryFn: () =>
      port.egressPolicy === undefined
        ? Promise.reject(new Error("This host has no egress policy readback"))
        : port.egressPolicy(),
  });
  const action = useMutation({
    mutationFn: async (input: Action) => {
      switch (input.kind) {
        case "create":
          await port.create(input);
          return;
        case "start":
          await port.start(input.computerId);
          return;
        case "restart":
          if (!port.restart)
            throw new Error("This host cannot restart a Computer");
          await port.restart(input.computerId, input.runtimeId);
          return;
        case "stop":
          if (port.stop === undefined)
            throw new Error("This host cannot stop a Computer");
          await port.stop(input.computerId);
          return;
        case "select":
          if (selection === undefined)
            throw new Error("This host has no default Computer");
          await selection.select(input.computerId);
      }
    },
    onError: (cause, input) => {
      if (
        input.kind === "restart" ||
        input.kind === "stop" ||
        input.kind === "start"
      )
        void client.invalidateQueries({
          queryKey: tourtoisQueryKeys.oysterComputerState(
            teamId,
            input.computerId,
          ),
        });
      let message =
        cause instanceof AppError
          ? describeComputerRefusal(cause).message
          : cause.message;
      if (
        port.restart &&
        cause instanceof AppError &&
        cause.code === "COMPUTER_UNRESPONSIVE"
      )
        message =
          input.kind === "restart"
            ? "Restart failed because the Computer stopped responding. Try Restart again. Restarting loses unsaved files."
            : "The Computer stopped responding. Use Restart. Restarting loses unsaved files.";
      toast.error(message, { toasterId: WORKBENCH_NOTICES });
    },
    onSuccess: async (_result, input) => {
      if (input.kind === "create") {
        intent.current = null;
        setOffset(0);
      }
      if (input.kind !== "create") {
        const name =
          inventory.data?.computers.find(
            (row) => row.computerId === input.computerId,
          )?.name ?? "The Computer";
        toast.success(
          input.kind === "start"
            ? `Starting ${name}…`
            : input.kind === "restart"
              ? `Restart requested for ${name}.`
              : input.kind === "stop"
                ? `${name} stopped. Your files are kept.`
                : `${name} is now the default for new Apps.`,
          { toasterId: WORKBENCH_NOTICES },
        );
        await client.invalidateQueries({
          queryKey: tourtoisQueryKeys.oysterComputerStates(teamId),
        });
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: inventoryKey }),
        ...(selection === undefined
          ? []
          : [client.invalidateQueries({ queryKey: selectionKey })]),
      ]);
      onChanged();
    },
  });
  const credit = useQuery({
    queryKey: tourtoisQueryKeys.oysterCreditNeed(teamId),
    enabled: port.creditNeeded !== undefined,
    queryFn: () => port.creditNeeded?.() ?? Promise.resolve(null),
  });
  useEffect(() => {
    if (credit.error)
      toast.error(credit.error.message, {
        id: "computer-credit-unknown",
        toasterId: WORKBENCH_NOTICES,
      });
  }, [credit.error]);
  const needsCredit = credit.data ?? null;
  const unavailable =
    inventory.isError ||
    (selection !== undefined && selected.isError) ||
    inventory.isFetching ||
    (selection !== undefined && selected.isFetching) ||
    action.isPending;
  const createSchema = useMemo(
    () => createComputerSchema(port.sizePrices),
    [port.sizePrices],
  );
  const create = useSchemaForm({
    schema: createSchema,
    defaultValues: { name: "", size: "default" },
    failure: "Could not create the Computer.",
    onSubmit: async ({
      name,
      size,
    }): Promise<SubmitResult<{ name: string; size: ComputerSize }>> => {
      const requestedName =
        name === undefined || name === "" ? undefined : name;
      // A retried create keeps its request identity until the host confirms it.
      if (
        intent.current === null ||
        intent.current.name !== requestedName ||
        intent.current.size !== size
      )
        intent.current = {
          kind: "create",
          name: requestedName,
          size,
          requestId: requestIds.request.generate(),
        };
      try {
        await action.mutateAsync(intent.current);
      } catch {
        // The mutation already names the cause once in a toast; keep the draft.
        return { kind: "refused" };
      }
      return { kind: "saved", values: { name: "", size } };
    },
  });
  const policyStatus =
    port.egressPolicy === undefined
      ? "enabled"
      : (policy.data ?? "unavailable");

  const computers = inventory.data?.computers ?? [];
  const paged = offset > 0 || inventory.data?.nextOffset != null;
  return (
    <section className="tourtois-settings-stack" aria-label="Computers">
      <SectionHeading>Computers</SectionHeading>
      <p className="tourtois-settings-lede">
        {selection === undefined
          ? "Manage your Team's Computers."
          : "Choose the default Computer used for new App configurations."}
      </p>
      {port.egressPolicy !== undefined && policyStatus === "unavailable" ? (
        <div role="alert" className="tourtois-settings-notice">
          <p>Internet access policy is unavailable; switches are locked.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void policy.refetch()}
          >
            Retry policy
          </Button>
        </div>
      ) : null}
      {inventory.isPending ? <p role="status">Loading Computers…</p> : null}
      {inventory.isError || (selection !== undefined && selected.isError) ? (
        <div role="alert" className="tourtois-settings-notice">
          <p>Computer inventory or selection could not be loaded.</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void inventory.refetch();
              if (selection !== undefined) void selected.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {inventory.isSuccess && computers.length === 0 ? (
        <EmptyState
          variant="quiet"
          headingLevel={3}
          title={
            offset === 0 ? "No Computers yet" : "No Computers on this page"
          }
          description={
            offset === 0
              ? "Create one below."
              : "Go back to see the earlier Computers."
          }
        />
      ) : null}
      {computers.map((computer) => {
        const isDefault =
          selection !== undefined &&
          selected.isSuccess &&
          selected.data === computer.computerId;
        return (
          <section
            key={computer.computerId}
            className="tourtois-computer"
            aria-label={computer.name}
          >
            <SettingsItem
              icon={<Sigil name="computer" />}
              title={
                <>
                  {computer.name}{" "}
                  <ComputerRunStatus
                    teamId={teamId}
                    computer={computer}
                    port={port}
                  />
                </>
              }
              detail={`${computerSizeCatalog[computer.size].label}: ${sizeDetail(computer.size, port.sizePrices)}`}
              actions={
                <>
                  <ComputerLifecycleKeys
                    teamId={teamId}
                    computer={computer}
                    port={port}
                    disabled={unavailable}
                    busy={
                      action.isPending &&
                      action.variables.kind !== "create" &&
                      action.variables.kind !== "select" &&
                      action.variables.computerId === computer.computerId
                    }
                    onStart={() => {
                      action.mutate({
                        kind: "start",
                        computerId: computer.computerId,
                      });
                    }}
                    onRestart={(runtimeId) => {
                      action.mutate({
                        kind: "restart",
                        computerId: computer.computerId,
                        runtimeId,
                      });
                    }}
                    onStop={() => {
                      action.mutate({
                        kind: "stop",
                        computerId: computer.computerId,
                      });
                    }}
                  />
                  {isDefault ? (
                    <Status
                      size="compact"
                      tone="success"
                      label="Default for new Apps"
                    />
                  ) : selection !== undefined ? (
                    <KeycapButton
                      density="compact"
                      label="Use for new Apps"
                      icon={<Sigil name="allApps" />}
                      aria-label={`Use ${computer.name} for new Apps`}
                      disabled={unavailable}
                      onClick={() => {
                        action.mutate({
                          kind: "select",
                          computerId: computer.computerId,
                        });
                      }}
                    />
                  ) : null}
                </>
              }
            />
            <ComputerQueueNotice
              teamId={teamId}
              computer={computer}
              port={port}
            />
            <DataList
              density="compact"
              aria-label={`${computer.name} settings`}
            >
              <InternetAccess
                teamId={teamId}
                computer={computer}
                port={port}
                policy={policyStatus}
              />
              <KeepAwake teamId={teamId} computer={computer} port={port} />
            </DataList>
          </section>
        );
      })}
      {paged ? (
        <div className="tourtois-settings-notice" aria-label="Computer pages">
          <Button
            size="sm"
            variant="outline"
            disabled={unavailable || offset === 0}
            onClick={() => {
              setOffset(Math.max(0, offset - 100));
            }}
          >
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={unavailable || inventory.data?.nextOffset == null}
            onClick={() => {
              const next = inventory.data?.nextOffset;
              if (next != null) setOffset(next);
            }}
          >
            Next
          </Button>
        </div>
      ) : null}
      <SettingsSectionHead title="New Computer" />
      <SchemaForm
        model={create}
        layout="columns"
        aria-label="Create Computer"
        disabled={unavailable}
        footer={
          <FormFooter
            divider={false}
            error={create.error}
            status={needsCredit?.message}
          >
            {needsCredit ? (
              <Button
                onClick={() => {
                  globalThis.location.assign(needsCredit.billingUrl);
                }}
              >
                Add credit
              </Button>
            ) : (
              <Button type="submit" disabled={unavailable}>
                Create Computer
              </Button>
            )}
          </FormFooter>
        }
      />
    </section>
  );
}
