import * as z from "zod";

/** The host's answer: what is left, and what this period started with. */
export const teamCreditSchema = z.strictObject({
  availableUsd: z.number().nonnegative(),
  /** Set aside for work whose final price is not known yet. */
  heldUsd: z.number().nonnegative(),
  /** Null when no credit of the Team belongs to a period. */
  startedUsd: z.number().nonnegative().nullable(),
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
