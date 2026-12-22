import type { ImbalanceLevel } from '../../services/statistics';

/** Series colours, readable on both the light and the dark theme. */
export const CHART_COLORS = {
  total: '#437c5a',
  difficult: '#d97706',
  night: '#4f46e5',
  weekend: '#db2777',
  expected: '#0ea5e9',
  muted: '#94a3b8',
} as const;

export type ImbalanceTone = ImbalanceLevel;

export const IMBALANCE_COLORS: Record<ImbalanceTone, string> = {
  none: '#437c5a',
  mild: '#f59e0b',
  high: '#dc2626',
};

/** One bar of a per-soldier chart. */
export interface ChartRow {
  id: string;
  name: string;
  value: number;
  expected?: number | null;
  tone?: ImbalanceTone;
  /** Overrides the tone colour. */
  fill?: string;
}
