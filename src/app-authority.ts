import * as z from "zod";
import {
  appAuthorityEnforcementSchema,
  type AppAddress,
} from "@fungi.computer/nacre/app-directory";

/**
 * One owner save of an App's grants: the changes Oyster reduced from the
 * owner's edit and the digests the owner read them against. The host rejects
 * a save whose Release artifact or declared operations have since changed.
 */
export type AppGrantsSave<Change extends object> = Readonly<{
  changes: readonly Change[];
  artifactDigest: string;
  declaredOperationsDigest: string;
}>;

/** The App commands a member's own page sends. */
export type AppCommand =
  | Readonly<{ kind: "reset" | "disable" | "enable" }>
  | Readonly<{
      kind: "select";
      appId: string;
      releaseId: string;
      surfaceRoute: string | null;
    }>
  | (Readonly<{ kind: "set-grants" }> & AppGrantsSave<object>)
  | Readonly<{
      kind: "accept-update";
      releaseId: string;
      state: "waiting" | "declined";
      declaredOperationsDigest: string;
      asksDigest: string;
    }>
  | Readonly<{
      kind: "decline-update";
      releaseId: string;
      state: "waiting" | "declined";
    }>;

/** One App command under the authority version the person read. */
export function appCommandRequest(
  teamId: string,
  requestId: string,
  address: AppAddress,
  expectedAuthorityVersion: number,
  command: AppCommand,
) {
  return {
    url: "/api/teams/" + encodeURIComponent(teamId) + "/apps",
    init: {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Origin: window.location.origin,
        "X-Request-Id": requestId,
      },
      body: JSON.stringify({
        target: address,
        expectedVersion: expectedAuthorityVersion,
        command,
      }),
    } satisfies RequestInit,
  };
}

export function appGrantsMutationRequest<Change extends object>(
  teamId: string,
  requestId: string,
  address: AppAddress,
  expectedAuthorityVersion: number,
  save: AppGrantsSave<Change>,
) {
  return appCommandRequest(
    teamId,
    requestId,
    address,
    expectedAuthorityVersion,
    {
      kind: "set-grants",
      changes: save.changes,
      artifactDigest: save.artifactDigest,
      declaredOperationsDigest: save.declaredOperationsDigest,
    },
  );
}

export type AppMutationRequest = ReturnType<typeof appCommandRequest>;

const heldReceiptSchema = z.object({
  kind: z.literal("held"),
  state: z.enum(["waiting", "declined"]),
});

/** Whether an accepted change kept the running version and waits for a person. */
export const heldUpdateState = (
  receipt: unknown,
): "waiting" | "declined" | null =>
  heldReceiptSchema.safeParse(receipt).data?.state ?? null;

/** What to tell the person whose selection is waiting for their answer. */
export const heldUpdateMessage =
  "This version asks for more access, so the current one keeps running. Review the update in the App's permissions.";

export const appMutationResponseSchema = z.strictObject({
  kind: z.literal("accepted"),
  receipt: z.unknown(),
  enforcement: appAuthorityEnforcementSchema.nullable(),
});
