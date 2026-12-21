import type { BadgeTone } from '../ui/components/Badge';

/** Badge colour for a 0–100 fairness score. */
export function scoreTone(score: number): BadgeTone {
  return score >= 90 ? 'green' : score >= 70 ? 'amber' : 'red';
}
