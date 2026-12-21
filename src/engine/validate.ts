import { z } from 'zod';
import { isoDate } from '../validation/schemas';
import { dayNumber } from './model';
import { EngineInputError, type EngineInput } from './types';

/** Longest period one run may cover. */
export const MAX_PERIOD_DAYS = 366;

const weight = z.number().finite().min(0).max(100);

const inputSchema = z.object({
  startDate: isoDate,
  endDate: isoDate,
  soldiers: z.array(z.object({ id: z.string().min(1), name: z.string() })),
  duties: z.array(z.object({ id: z.string().min(1), startTime: z.string(), endTime: z.string(), requiredPersonnel: z.number().int().min(1) })),
  dutyIds: z.array(z.string()),
  slotKeys: z.array(z.string()).optional(),
  existing: z.array(z.object({ id: z.string().min(1), soldierId: z.string(), dutyId: z.string(), date: isoDate, start: z.string().min(16), end: z.string().min(16) })),
  weights: z.object({
    total: weight,
    difficult: weight,
    easy: weight,
    night: weight,
    weekend: weight,
    weekday: weight,
    rest: weight,
    rotation: weight,
    consecutiveHard: weight,
    history: weight,
  }),
  options: z.object({
    seed: z.number().int(),
    lookbackDays: z.number().int().min(0).max(3650),
    maxPasses: z.number().int().min(0),
    timeLimitMs: z.number().positive(),
  }),
});

/** Throws `EngineInputError` with Greek messages when the input is unusable. */
export function validateEngineInput(input: EngineInput): void {
  const parsed = inputSchema.safeParse(input);
  const problems = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  if (parsed.success) {
    if (input.startDate > input.endDate) problems.push('Η ημερομηνία έναρξης είναι μετά τη λήξη.');
    else if (dayNumber(input.endDate) - dayNumber(input.startDate) + 1 > MAX_PERIOD_DAYS) problems.push(`Η περίοδος ξεπερνά τις ${MAX_PERIOD_DAYS} ημέρες.`);
    const ids = new Set<string>();
    for (const s of input.soldiers) {
      if (ids.has(s.id)) problems.push(`Διπλός στρατιώτης: ${s.name}`);
      ids.add(s.id);
    }
  }
  if (problems.length) throw new EngineInputError(problems);
}
