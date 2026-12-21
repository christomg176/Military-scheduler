import { describe, expect, it } from 'vitest';
import { runEngine } from '../index';
import { randomScenario } from './scenarios';
import { validateSchedule } from './validator';

describe('engine: randomized scenarios', () => {
  for (const seed of [11, 22, 33, 44, 55]) {
    it(`seed ${seed}: every hard rule holds`, () => {
      const input = randomScenario(seed, 30, 6, 21);
      const result = runEngine(input);
      expect(validateSchedule(input, result)).toEqual([]);
      expect(result.coverage.filled).toBeGreaterThan(0);
      // Every unfilled slot is explained.
      for (const u of result.unfilled) expect(u.message.length).toBeGreaterThan(10);
    });
  }

  it('is deterministic on a messy scenario', () => {
    const a = runEngine(randomScenario(7, 25, 5, 14));
    const b = runEngine(randomScenario(7, 25, 5, 14));
    expect(b.assignments).toEqual(a.assignments);
  });
});
