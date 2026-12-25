import { EmptyState } from "@fungi.computer/caps/blocks/empty-state";
import { AppError } from "@fungi.computer/agar";
import {
  readComputerFailure,
  describeComputerRefusal,
} from "@fungi.computer/agar/computer";
import {
  computerIdleSleepAfterText,
  computerMadeRoomNotice,
  computerRestartConfirmationText,
} from "@fungi.computer/agar/computer-contracts";
import {
  computerCreateInputSchema,
  computerQueueNotice,
  computerSizeCatalog,
  computerSizeOrder,
  computerSizeResourcesText,
  computerUnsavedFilesSchema,
  type ComputerUnsavedFiles,
} from "@fungi.computer/agar/computer-contracts";
import { optimisticMutation } from "@fungi.computer/agar/query";
import { Button } from "@fungi.computer/caps/components/button";
import { DataList } from "@fungi.computer/caps/components/data-list";
import { FormFooter } from "@fungi.computer/caps/components/field";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@fungi.computer/caps/components/dialog";
import { ScrollArea } from "@fungi.computer/caps/components/scroll-area";
import { Status } from "@fungi.computer/caps/components/status";
import { toast } from "@fungi.computer/caps/components/toaster";
import { failureMessage } from "@fungi.computer/agar/errors";
import { WORKBENCH_NOTICES } from "./app-toast.js";
import { Switch } from "@fungi.computer/caps/components/switch";
import {
  SchemaForm,
  field,
  useSchemaForm,
  type SubmitResult,
} from "@fungi.computer/caps/form";
import { Sigil } from "@fungi.computer/sigils";
import {
  SettingsGroup,
  SettingsPageHead,
  SettingsRow,
} from "./settings-item.js";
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

/** Only after a refusal, and only when the person confirms that loss. */
export type RestartOptions = Readonly<{
  /** After `unsaved`: lose every change since the last save. */
  withoutSaving?: true;
  /** After `loses-files`: its confirmation, for exactly those files. */
  losingFiles?: string;
  /** After a `repeated` one: and anything else that cannot be saved. */
  losingOthers?: true;
}>;
/** Restart or Stop needs the person's word first; the Computer still runs. */
export type RestartRefusal =
  /** `lastSavedAt` is null when no save of this Computer is recorded. */
  | Readonly<{ kind: "unsaved"; lastSavedAt: number | null }>
  /** Everything else is saved; these files cannot be. */
  | Readonly<{
      kind: "loses-files";
      unsavedFiles: ComputerUnsavedFiles;
      confirmation: string;
      /** The list changed after it was confirmed, so it may never hold still. */
      repeated: boolean;
    }>;
export type RestartOutcome = Readonly<{ kind: "requested" }> | RestartRefusal;
const restartRefusal = z.discriminatedUnion("error", [
  z.looseObject({
    error: z.literal("save_failed"),
    lastSavedAt: z.number().int().nullable(),
  }),
  z.looseObject({
    error: z.literal("unsaved_files"),
    unsavedFiles: computerUnsavedFilesSchema,
    confirmation: z.string().min(1),
    repeated: z.boolean(),
  }),
]);
/** Read a host's Restart answer; the caller still checks any other failure. */
export async function restartOutcome(
  response: Response,
): Promise<RestartOutcome> {
  if (response.status !== 503 && response.status !== 409)
    return { kind: "requested" };
  const refused = restartRefusal.safeParse(await response.clone().json());
  if (!refused.success) return { kind: "requested" };
  return refused.data.error === "save_failed"
    ? { kind: "unsaved", lastSavedAt: refused.data.lastSavedAt }
    : {
        kind: "loses-files",
        unsavedFiles: refused.data.unsavedFiles,
        confirmation: refused.data.confirmation,
        repeated: refused.data.repeated,
      };
}

/** The owner's answer to a Stop refused for files that cannot be saved. */
export type StopAgreement = Readonly<{
  runtimeId: string;
  losingFiles: string;
  losingOthers?: true;
}>;
const stopRefusal = z.looseObject({
  error: z.literal("unsaved_files"),
  runtimeId: z.string().min(1),
  unsavedFiles: computerUnsavedFilesSchema,
  confirmation: z.string().min(1),
  repeated: z.boolean(),
});
/** Stop is refused only for files its save left behind. */
export type StopOutcome =
  | Readonly<{ kind: "stopped" }>
  | (Extract<RestartRefusal, { kind: "loses-files" }> &
      Readonly<{ runtimeId: string }>);
/** Read a host's Stop answer; null leaves any other refusal to the caller. */
export async function stopOutcome(
  response: Response,
): Promise<StopOutcome | null> {
  if (response.ok) return { kind: "stopped" };
  if (response.status !== 409) return null;
  const body = await response.clone().text();
  if (body === "") return null;
  const refused = stopRefusal.safeParse(JSON.parse(body));
  if (!refused.success) return null;
  const { runtimeId, unsavedFiles, confirmation, repeated } = refused.data;
  return {
    kind: "loses-files",
    runtimeId,
    unsavedFiles,
    confirmation,
    repeated,
  };
}
/** Stop's query: empty, or the owner's answer. */
export const stopQuery = (agreed: StopAgreement | undefined) =>
  agreed === undefined
    ? ""
    : `?${new URLSearchParams(
        Object.entries(agreed).map(([key, value]) => [key, String(value)]),
      ).toString()}`;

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
  credit?: Readonly<{
    /** Why it can't, or null when it can. */
    missing(): Promise<string | null>;
    /** Take the person to where credit is added. */
    add(): void;
  }>;
  start(computerId: string): Promise<void>;
  /**
   * Hosts whose owner may stop a running Computer supply this. Durable
   * workspace files are kept; the next start brings them back.
   */
  stop?(computerId: string, agreed?: StopAgreement): Promise<StopOutcome>;
  /** Saves first. A refusal means something would be lost; it still runs. */
  restart?(
    computerId: string,
    runtimeId: string,
    options?: RestartOptions,
  ): Promise<RestartOutcome>;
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
  /** Files not saved: at risk while it runs, gone once it sleeps. */
  unsavedFiles?: ComputerUnsavedFiles | undefined;
  /** For a queued start: its place in the host's queue, 1 being the next. */
  position?: number | undefined;
}>;
const computerRunStateSchema = z.object({
  runtimeId: z.string().min(1).max(128).optional(),
  unresponsive: z.boolean().optional(),
  state: z.enum(["running", "sleeping", "starting", "queued", "start_failed"]),
  reason: z.string().min(1).max(1_024).optional(),
  unsavedFiles: computerUnsavedFilesSchema.optional(),
  position: z.number().int().positive().optional(),
});

/** The durable per-Computer switches an owner manages. */
export type ComputerSwitchSetting = "internet-access" | "keep-awake";
const missingRuntime = z.strictObject({ error: z.literal("no_runtime") });
const switchUnavailable = z.strictObject({ error: z.literal("unavailable") });
/** Credit does not cover one more running Computer; `reason` says what helps. */
const capacityRefusal = z.looseObject({
  error: z.literal("capacity"),
  reason: z.string().min(1).max(1_024),
});

/** The Team's credit doesn't cover a start; the message says what helps. */
export class ComputerCreditRefused extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ComputerCreditRefused";
  }
}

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

function send(url: URL, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
}

async function request(url: URL, init?: RequestInit): Promise<Response> {
  return await checked(await send(url, init));
}

/** The response, or the host's refusal as the failure a person reads. */
async function checked(response: Response): Promise<Response> {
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
  if (response.status === 402) {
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
    restart: async (computerId, runtimeId, options = {}) => {
      const response = await send(
        new URL(
          `/api/computers/${encodeURIComponent(computerId)}/start`,
          origin,
        ),
        {
          method: "POST",
          body: JSON.stringify({
            operation: "restart",
            runtimeId,
            confirmUnsavedFileLoss: true,
            ...options,
          }),
        },
      );
      const outcome = await restartOutcome(response);
      if (outcome.kind === "requested") await (await checked(response)).json();
      return outcome;
    },
    stop: async (computerId, agreed) => {
      const response = await send(
        new URL(
          `/api/computers/${encodeURIComponent(computerId)}/stop${stopQuery(agreed)}`,
          origin,
        ),
        { method: "POST" },
      );
      const outcome = await stopOutcome(response);
      if (outcome !== null) return outcome;
      await checked(response);
      return { kind: "stopped" };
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
 * its label, help under it, and the control opposite.
 */
export function ComputerSettingRow({
  setting,
  description,
  children,
}: {
  setting: ComputerSwitchSetting;
  description?: ReactNode;
  /** The setting's Switch, or a retry key while it cannot be read. */
  children: ReactElement;
}) {
  const { label, sigil } = computerSettings[setting];
  return (
    <SettingsRow
      icon={<Sigil name={sigil} size={16} />}
      title={label}
      detail={description}
      end={children}
    />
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
  const readError =
    current.error instanceof SwitchUnavailable ? null : current.error;
  useEffect(() => {
    if (readError === null) return;
    toast.error(
      failureMessage(
        `${label} for ${computer.name} could not be read`,
        readError,
      ),
      {
        toasterId: WORKBENCH_NOTICES,
        id: `computer-switch-read:${setting}:${computer.computerId}`,
      },
    );
  }, [readError, label, setting, computer.name, computer.computerId]);
  if (current.error instanceof SwitchUnavailable) return null;
  return (
    <ComputerSettingRow setting={setting} description={description}>
      {current.isError ? (
        <Button
          size="xs"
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
            update.mutate(enabled, {
              onError: (cause) => {
                toast.error(
                  failureMessage(
                    `${label} for ${computer.name} could not be saved`,
                    cause,
                  ),
                  { toasterId: WORKBENCH_NOTICES },
                );
              },
            });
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
  `Off: sleeps after ${computerIdleSleepAfterText()}. On: ${idleMetered ? "idle is charged" : "never sleeps"}.`;

/**
 * The shared create input (`computerCreateInputSchema`: name and size), with
 * this form's labels. Shed's New Computer form reads the same schema.
 */
const createComputerSchema = (prices: OysterComputersPort["sizePrices"]) =>
  z.object({
    name: computerCreateInputSchema.shape.name.meta(
      field({
        label: "Name",
        placeholder: "Leave blank for a generated name",
        maxLength: 256,
      }),
    ),
    size: computerCreateInputSchema.shape.size.meta(
      field({
        label: "Size",
        kind: "select",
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

/** The runtime state of one Computer; polled while it runs or is changing. */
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
        : query.state.data?.state === "running"
          ? 10_000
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
    // Put to sleep for a paying Team is nobody's fault: news, not an error.
    const tell = stopped.startsWith(computerMadeRoomNotice)
      ? toast.info
      : toast.error;
    tell(`${computer.name} stopped: ${stopped}`, {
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
        : /add credit|suspended/iu.test(failure)
          ? // Starting again fails the same way until that is solved.
            `${computer.name} didn't start: ${failure}.`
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

/** Why a sleeping Computer stopped, when Fungi ended it, on its own card. */
function ComputerSleepNotice({
  teamId,
  computer,
  port,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
}) {
  const run = useComputerRunState(teamId, computer, port).data;
  if (run?.state !== "sleeping" || run.reason === undefined) return null;
  return (
    <p
      role="status"
      className="tourtois-sleep-notice m-0 text-xs text-(--stipe-fg-muted)"
    >
      {`Stopped: ${run.reason}`}
    </p>
  );
}

/** What the person can still do about files this Computer failed to store. */
const fullDiskHint =
  "Its disk may be full: delete files you don't need there, or copy out what you need.";

function failedFilesText({ total }: ComputerUnsavedFiles): string {
  const [them, lost] =
    total === 1
      ? ["it", "this file is lost"]
      : ["them", "these files are lost"];
  return `This Computer couldn't save ${them}, so it stays on for now. ${fullDiskHint} When it ends, ${lost}.`;
}

/** Files only their size, kind or a conflict keeps out: they end with the Computer, asleep too. */
const skippedFilesText = (count: number) =>
  `${count === 1 ? "It" : "They"} will be lost when this Computer stops or goes to sleep. Files of 2 GiB or more, files it can't read, and files changed in two places at once are not saved.`;

/** Where the files stand: still on the Computer, or lost when it stopped. */
const unsavedFilesHeading = (count: number, lost: boolean) => {
  const files = count === 1 ? "1 file" : `${String(count)} files`;
  if (lost)
    return `${files} could not be saved and ${count === 1 ? "is" : "are"} gone`;
  return `${files} can't be saved`;
};

/**
 * One path on one line. A narrow one gives up its outer folders first, then the
 * file's own folder, and its name last; a press shows all of it.
 */
function UnsavedFilePath({ path }: { path: string }) {
  const [whole, setWhole] = useState(false);
  const name = path.lastIndexOf("/");
  const folder = Math.max(0, path.lastIndexOf("/", name - 1));
  return (
    <li>
      <button
        type="button"
        className="tourtois-unsaved-path"
        title={path}
        aria-expanded={whole}
        onClick={() => {
          setWhole(!whole);
        }}
      >
        <span>{path.slice(0, folder)}</span>
        <span>
          <span>{path.slice(folder, name)}</span>
          <span>{path.slice(name)}</span>
        </span>
      </button>
    </li>
  );
}

/** Every name a Computer reported, and how many more there are. */
function UnsavedFileNames({ files }: { files: ComputerUnsavedFiles }) {
  const more = files.total - files.paths.length;
  const rows = files.paths.length + (more > 0 ? 1 : 0);
  return (
    <ScrollArea
      className="tourtois-unsaved-files"
      style={{ blockSize: `${String(Math.min(rows, 6) * 1.5)}rem` }}
    >
      <ul
        aria-label="Files that are not saved"
        className="tourtois-unsaved-paths"
      >
        {files.paths.map((path) => (
          <UnsavedFilePath key={path} path={path} />
        ))}
        {more > 0 ? <li>{`and ${String(more)} more`}</li> : null}
      </ul>
    </ScrollArea>
  );
}

/** How many paths a Computer's own row shows before its list opens apart. */
const SHOWN_UNSAVED_PATHS = 3;

/** The first few paths, and a quiet button to the rest. */
function UnsavedFilesPreview({
  files,
  heading,
}: {
  files: ComputerUnsavedFiles;
  heading: string;
}) {
  return (
    <>
      <ul
        aria-label="Files that are not saved"
        className="tourtois-unsaved-paths"
      >
        {files.paths.slice(0, SHOWN_UNSAVED_PATHS).map((path) => (
          <UnsavedFilePath key={path} path={path} />
        ))}
      </ul>
      {files.total > SHOWN_UNSAVED_PATHS ? (
        <Dialog>
          <DialogTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="tourtois-unsaved-all"
              />
            }
          >
            {`Show all ${String(files.total)}`}
          </DialogTrigger>
          <DialogContent forceBackdrop>
            <DialogTitle>{heading}</DialogTitle>
            <UnsavedFileNames files={files} />
            <DialogFooter>
              <DialogClose render={<Button variant="ghost" />}>
                Close
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

/**
 * The files a Computer could not save. While it runs they can still be copied
 * out or made smaller; once it stopped they are gone.
 */
export function ComputerUnsavedFilesNotice({
  files,
  lost,
}: {
  files: ComputerUnsavedFiles;
  lost: boolean;
}) {
  const heading = unsavedFilesHeading(files.total, lost);
  return (
    <div className="tourtois-unsaved-notice" data-unsaved-files>
      <Status
        role="status"
        size="compact"
        tone={lost ? "error" : "warning"}
        label={heading}
      />
      {lost ? null : (
        <p className="m-0 text-xs text-(--stipe-fg-muted)">
          {files.failed === undefined
            ? skippedFilesText(files.total)
            : failedFilesText(files)}
        </p>
      )}
      <UnsavedFilesPreview files={files} heading={heading} />
    </div>
  );
}

function ComputerUnsaved({
  teamId,
  computer,
  port,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
}) {
  const run = useComputerRunState(teamId, computer, port).data;
  if (run?.unsavedFiles === undefined) return null;
  return (
    <ComputerUnsavedFilesNotice
      files={run.unsavedFiles}
      lost={run.state !== "running"}
    />
  );
}

/** Stop and Restart say the same of the files they would lose. */
const losesFiles = ({ total, failed }: ComputerUnsavedFiles) => ({
  files: total === 1 ? "1 file" : `${String(total)} files`,
  // Making a file smaller helps only one that is too large.
  body: (when: string) =>
    `${total === 1 ? "This file can't be saved and will be" : "These files can't be saved and will be"} gone${when}. An earlier saved version may come back. ${failed === undefined ? "Copy out or shrink what you need first." : "Copy out what you need first."}`,
});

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
      <Button
        size="xs"
        variant="outline"
        aria-label={`${action} ${name}`}
        disabled={disabled || busy}
        onClick={() => {
          setConfirmation(restart ? { runtimeId: restart } : {});
        }}
      >
        {busy && restart ? "Restarting…" : action}
      </Button>
      <Dialog
        open={confirmation !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmation(null);
        }}
      >
        <DialogContent forceBackdrop initialFocus={cancel}>
          <DialogHeader>
            <DialogTitle>{`${subject} ${name}?`}</DialogTitle>
            <DialogDescription>
              {confirmation?.runtimeId
                ? computerRestartConfirmationText
                : "It saves its files first, and asks you before any are lost. Running commands end."}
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

/** A refused Restart or Stop, waiting for the person to keep or lose what is not saved. */
export type RefusedAction = Readonly<{
  computerId: string;
  name: string;
  runtimeId: string;
  /** What was refused, and what a press on the question tries again. */
  action: "restart" | "stop";
  refusal: RestartRefusal;
}>;

/** The question a refusal asks, or null when the Computer did as it was told. */
export function refusedAction(
  computerId: string,
  name: string,
  result: RestartOutcome | StopOutcome | null,
  asked: Readonly<{ runtimeId?: string | undefined }>,
): RefusedAction | null {
  if (
    result === null ||
    result.kind === "requested" ||
    result.kind === "stopped"
  )
    return null;
  if ("runtimeId" in result)
    return {
      computerId,
      name,
      runtimeId: result.runtimeId,
      action: "stop",
      refusal: result,
    };
  return asked.runtimeId === undefined
    ? null
    : {
        computerId,
        name,
        runtimeId: asked.runtimeId,
        action: "restart",
        refusal: result,
      };
}

/** What a press on that question sends: the same action, with the answer. */
export const losingAnswer = (
  { action, runtimeId }: RefusedAction,
  options: RestartOptions,
):
  | Readonly<{ kind: "stop"; agreed: StopAgreement }>
  | Readonly<{
      kind: "restart";
      runtimeId: string;
      options: RestartOptions;
    }> =>
  action === "stop"
    ? {
        kind: "stop",
        agreed: { runtimeId, losingFiles: "", ...options },
      }
    : { kind: "restart", runtimeId, options };

const savedTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** What the person reads, and what their press sends back, for each refusal. */
function refusedQuestion({ name, action, refusal }: RefusedAction) {
  if (refusal.kind === "loses-files") {
    const { files, body } = losesFiles(refusal.unsavedFiles);
    const options = { losingFiles: refusal.confirmation };
    const [verb, when] =
      action === "stop"
        ? ["Stop", " after it stops"]
        : ["Restart", " after the restart"];
    if (refusal.repeated)
      return {
        title: `${verb} ${name} and lose files?`,
        body: `The files that can't be saved keep changing. This is the newest list, and more may be gone${when}. An earlier saved version may come back. Copy out what you need first.`,
        action: `${verb} and lose ${
          refusal.unsavedFiles.total === 1 ? "this file" : "these files"
        }, and anything else that can't be saved`,
        options: { ...options, losingOthers: true as const },
      };
    // The server refuses only after a save that took all the other files.
    const saved = "Everything else is saved.";
    return {
      title: `${verb} ${name} and lose ${files}?`,
      body: `${saved} ${body(when)}`,
      action: `${verb} and lose ${files}`,
      options,
    };
  }
  return {
    title: `Restart ${name} without saving?`,
    body: `${name} is still running because its files could not be saved. If you restart it now, ${
      refusal.lastSavedAt === null
        ? "you may lose every file change made since it started: no save is recorded."
        : `every file change since the last save, ${savedTime.format(refusal.lastSavedAt)}, will be lost.`
    }`,
    action: "Restart without saving",
    options: { withoutSaving: true as const },
  };
}

/**
 * Asked only after a Restart or Stop was refused because something would be lost. Keep
 * running has the focus; losing files takes its own press.
 */
export function ComputerRefusedDialog({
  refused,
  busy,
  onKeep,
  onLose,
}: {
  refused: RefusedAction | null;
  busy: boolean;
  onKeep: () => void;
  onLose: (refused: RefusedAction, options: RestartOptions) => void;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  const question = refused === null ? null : refusedQuestion(refused);
  return (
    <Dialog
      open={refused !== null}
      onOpenChange={(next) => {
        if (!next) onKeep();
      }}
    >
      {refused === null || question === null ? null : (
        <DialogContent forceBackdrop initialFocus={keep}>
          <DialogHeader>
            <DialogTitle>{question.title}</DialogTitle>
            <DialogDescription>{question.body}</DialogDescription>
          </DialogHeader>
          {refused.refusal.kind === "loses-files" ? (
            <UnsavedFileNames files={refused.refusal.unsavedFiles} />
          ) : null}
          <DialogFooter className="tourtois-refused-actions">
            <DialogClose ref={keep} render={<Button variant="ghost" />}>
              Keep running
            </DialogClose>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                onLose(refused, question.options);
              }}
            >
              {question.action}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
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
  onCancel,
  onRestart,
}: {
  teamId: string;
  computer: TeamComputer;
  port: OysterComputersPort;
  disabled: boolean;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
  onCancel: () => void;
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
  // A start that waits for a free server costs nothing and can be taken back.
  if (canStop && run.data?.state === "queued")
    return (
      <Button
        size="xs"
        variant="outline"
        aria-label={`Cancel starting ${computer.name}`}
        disabled={disabled || busy}
        onClick={onCancel}
      >
        Cancel
      </Button>
    );
  return (
    <Button
      size="xs"
      variant="outline"
      aria-label={`Start ${computer.name}`}
      disabled={
        disabled ||
        busy ||
        run.data?.state === "starting" ||
        run.data?.state === "queued"
      }
      onClick={onStart}
    >
      Start
    </Button>
  );
}

type Action =
  | Readonly<{ kind: "create" } & ComputerCreateInput>
  | Readonly<{
      kind: "restart";
      computerId: string;
      runtimeId: string;
      options?: RestartOptions;
    }>
  | Readonly<{ kind: "stop"; computerId: string; agreed?: StopAgreement }>
  | Readonly<{ kind: "start" | "cancel" | "select"; computerId: string }>;

/** Owner Settings over the host's existing inventory and optional default. */
const deletingRefetchMs = 5_000;

/** A Computer on its way out: nothing can be done with it, only watched. */
function DeletingComputer({ computer }: { computer: TeamComputer }) {
  const problem = computer.deleting?.problem;
  return (
    <SettingsGroup
      title={computer.name}
      className="tourtois-computer"
      aside={<Status size="compact" tone="warning" label="Deleting" />}
    >
      <DataList density="compact" aria-label={`${computer.name} deletion`}>
        <SettingsRow
          icon={<Sigil name="computer" size={16} />}
          title={
            problem === undefined
              ? "Its files are being erased"
              : "Not deleted yet"
          }
          detail={problem ?? "The name is free once they are gone."}
        />
      </DataList>
    </SettingsGroup>
  );
}

export function OysterComputers({
  teamId,
  port,
  onChanged,
  details,
}: {
  teamId: string;
  port: OysterComputersPort;
  onChanged: () => void;
  /** What else this host knows about a Computer, under its settings. */
  details?: (computer: TeamComputer) => ReactNode;
}) {
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [unsaved, setUnsaved] = useState<RefusedAction | null>(null);
  const intent = useRef<Extract<Action, { kind: "create" }> | null>(null);
  const inventoryKey = tourtoisQueryKeys.oysterComputers(teamId);
  const selectionKey = tourtoisQueryKeys.oysterSelectedComputer(teamId);
  const selection = port.selection;
  const inventory = useQuery({
    queryKey: tourtoisQueryKeys.oysterComputerPage(teamId, offset),
    queryFn: () => port.list(offset),
    // A delete finishes on the host's own time; the page follows it.
    refetchInterval: (query) =>
      query.state.data?.computers.some((computer) => computer.deleting)
        ? deletingRefetchMs
        : false,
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
    mutationFn: async (
      input: Action,
    ): Promise<RestartOutcome | StopOutcome | null> => {
      switch (input.kind) {
        case "create":
          await port.create(input);
          return null;
        case "start":
          await port.start(input.computerId);
          return null;
        case "restart":
          if (!port.restart)
            throw new Error("This host cannot restart a Computer");
          return await port.restart(
            input.computerId,
            input.runtimeId,
            input.options ?? {},
          );
        case "stop":
        case "cancel":
          if (port.stop === undefined)
            throw new Error("This host cannot stop a Computer");
          return await port.stop(
            input.computerId,
            input.kind === "stop" ? input.agreed : undefined,
          );
        case "select":
          if (selection === undefined)
            throw new Error("This host has no default Computer");
          await selection.select(input.computerId);
          return null;
      }
    },
    onError: (cause, input) => {
      if (
        input.kind === "restart" ||
        input.kind === "stop" ||
        input.kind === "cancel" ||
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
            ? "Restart failed because the Computer stopped responding. Try Restart again."
            : "The Computer stopped responding. Use Restart.";
      const addCredit = port.credit?.add;
      if (cause instanceof ComputerCreditRefused && addCredit !== undefined)
        toast.error(message, {
          toasterId: WORKBENCH_NOTICES,
          action: {
            label: "Add credit",
            onClick: () => {
              addCredit();
            },
          },
        });
      else toast.error(message, { toasterId: WORKBENCH_NOTICES });
    },
    onSuccess: async (result, input) => {
      if (input.kind === "create") {
        intent.current = null;
        setOffset(0);
      }
      if (input.kind !== "create") {
        const name =
          inventory.data?.computers.find(
            (row) => row.computerId === input.computerId,
          )?.name ?? "The Computer";
        const refused = refusedAction(input.computerId, name, result, {
          runtimeId: input.kind === "restart" ? input.runtimeId : undefined,
        });
        if (refused !== null) {
          setUnsaved(refused);
          return;
        }
        toast.success(
          input.kind === "start"
            ? `Starting ${name}…`
            : input.kind === "restart"
              ? `Restart requested for ${name}.`
              : input.kind === "cancel"
                ? `${name} no longer waits to start.`
                : input.kind === "stop"
                  ? `${name} stopped.`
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
    enabled: port.credit !== undefined,
    queryFn: () => port.credit?.missing() ?? Promise.resolve(null),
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
      <SettingsPageHead
        title="Computers"
        intro="Choose each Computer's outside access. Apps and Agents still need their own permissions."
      />
      <ComputerRefusedDialog
        refused={unsaved}
        busy={action.isPending}
        onKeep={() => {
          setUnsaved(null);
        }}
        onLose={(refused, options) => {
          setUnsaved(null);
          action.mutate({
            ...losingAnswer(refused, options),
            computerId: refused.computerId,
          });
        }}
      />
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
      <div className="tourtois-settings-columns">
        {computers.map((computer) => {
          const isDefault =
            selection !== undefined &&
            selected.isSuccess &&
            selected.data === computer.computerId;
          if (computer.deleting !== undefined)
            return (
              <DeletingComputer key={computer.computerId} computer={computer} />
            );
          return (
            <SettingsGroup
              key={computer.computerId}
              title={computer.name}
              className="tourtois-computer"
              aside={
                <ComputerRunStatus
                  teamId={teamId}
                  computer={computer}
                  port={port}
                />
              }
            >
              <ComputerQueueNotice
                teamId={teamId}
                computer={computer}
                port={port}
              />
              <ComputerSleepNotice
                teamId={teamId}
                computer={computer}
                port={port}
              />
              <ComputerUnsaved
                teamId={teamId}
                computer={computer}
                port={port}
              />
              <DataList
                density="compact"
                aria-label={`${computer.name} settings`}
              >
                <SettingsRow
                  icon={<Sigil name="computer" size={16} />}
                  title={computerSizeCatalog[computer.size].label}
                  detail={sizeDetail(computer.size, port.sizePrices)}
                  end={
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
                      onCancel={() => {
                        action.mutate({
                          kind: "cancel",
                          computerId: computer.computerId,
                        });
                      }}
                      onStop={() => {
                        action.mutate({
                          kind: "stop",
                          computerId: computer.computerId,
                        });
                      }}
                    />
                  }
                />
                <InternetAccess
                  teamId={teamId}
                  computer={computer}
                  port={port}
                  policy={policyStatus}
                />
                <KeepAwake teamId={teamId} computer={computer} port={port} />
                {selection === undefined ? null : (
                  <SettingsRow
                    icon={<Sigil name="allApps" size={16} />}
                    title="New Apps"
                    detail="The Computer a new App starts on"
                    end={
                      isDefault ? (
                        <Status
                          size="compact"
                          tone="success"
                          label="Default for new Apps"
                        />
                      ) : (
                        <Button
                          size="xs"
                          variant="outline"
                          aria-label={`Use ${computer.name} for new Apps`}
                          disabled={unavailable}
                          onClick={() => {
                            action.mutate({
                              kind: "select",
                              computerId: computer.computerId,
                            });
                          }}
                        >
                          Use for new Apps
                        </Button>
                      )
                    }
                  />
                )}
              </DataList>
              {details?.(computer)}
            </SettingsGroup>
          );
        })}
      </div>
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
      <SettingsGroup title="New Computer" padded>
        <SchemaForm
          model={create}
          layout="columns"
          aria-label="Create Computer"
          disabled={unavailable}
          footer={
            <FormFooter
              divider={false}
              error={create.error}
              status={needsCredit}
            >
              {needsCredit ? (
                <Button
                  size="xs"
                  onClick={() => {
                    port.credit?.add();
                  }}
                >
                  Add credit
                </Button>
              ) : (
                <Button type="submit" size="xs" disabled={unavailable}>
                  Create Computer
                </Button>
              )}
            </FormFooter>
          }
        />
      </SettingsGroup>
    </section>
  );
}
