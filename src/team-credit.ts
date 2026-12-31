import * as z from "zod";

/** The host's answer: what is left, and what this period started with. */
export const teamCreditSchema = z.strictObject({
  availableUsd: z.number().nonnegative(),
  /** Set aside for work whose final price is not known yet. */
  heldUsd: z.number().nonnegative(),
  /** Null when no credit of the Team belongs to a period. */
  startedUsd: z.number().nonnegative().nullable(),
  /** One answerable card's exact host quote, not an estimate of another action. */
  approvalQuote: z
    .strictObject({
      recordId: z.string().min(1),
      revision: z.number().int().positive(),
      expiresAt: z.number().int().nonnegative(),
      priceMilliunits: z.number().int().nonnegative(),
    })
    .nullable()
    .optional(),
});
export type TeamCredit = z.output<typeof teamCreditSchema>;

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
/** How full the bar is, and the few words beside it. */
export function creditFill({ availableUsd, heldUsd, startedUsd }: TeamCredit) {
  if (availableUsd <= 0)
    return { percent: 0, label: heldUsd > 0 ? "All on hold" : "No credit" };
  // Some credit is never written as none.
  const amount =
    availableUsd < 0.01 ? "<$0.01 left" : `${usd.format(availableUsd)} left`;
  // Without a starting amount a share would be made up.
  if (startedUsd === null || startedUsd <= 0)
    return { percent: 100, label: amount };
  const percent = Math.min(100, (availableUsd / startedUsd) * 100);
  const share = percent < 1 ? "<1" : String(Math.round(percent));
  return { percent, label: `${share}% left` };
}

/** Retained #3756 thresholds; a quote never changes the balance itself. */
export function creditSpend({ availableUsd }: TeamCredit, spendUsd: number) {
  const part = availableUsd > 0 ? spendUsd / availableUsd : 1;
  return {
    remaining: availableUsd > 0 ? Math.max(0, 1 - part) : 0,
    tone:
      part >= 1 / 4
        ? ("error" as const)
        : part >= 1 / 6
          ? ("warning" as const)
          : ("info" as const),
  };
}
