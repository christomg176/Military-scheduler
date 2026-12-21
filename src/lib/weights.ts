import type { FairnessSetting } from '../validation/schemas';

/** Share of the total weight, in percent, for each enabled criterion. */
export function weightShares(rows: FairnessSetting[]): Map<string, number> {
  const sum = rows.reduce((s, r) => s + (r.enabled ? r.weight : 0), 0);
  return new Map(rows.map((r) => [r.id, sum > 0 && r.enabled ? (100 * r.weight) / sum : 0]));
}
