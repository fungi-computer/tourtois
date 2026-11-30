import * as z from "zod";
import type { WhistleJsonValue } from "@fungi.computer/whistle";
import { avatarEnvelopeSchema } from "@fungi.computer/sprite/avatar";

/** An Agent as the host's directory records it: what the shell draws of it. */
const agentRecordSchema = z.object({
  agentId: z.string().min(1),
  name: z.string().min(1),
  avatar: avatarEnvelopeSchema,
});
export type AgentRecord = z.infer<typeof agentRecordSchema>;

/** Decode the host-granted Agent record; `null` when the host has no such Agent. */
export const parseAgentRecord = (value: WhistleJsonValue): AgentRecord | null =>
  agentRecordSchema.nullable().parse(value);
