import { describe, expect, it } from 'vitest';
import { runEngine } from '../index';
import { randomScenario } from './scenarios';
import { validateSchedule } from './validator';

describe('engine: performance', () => {
  it('150 soldiers × 20 duties × 31 days finishes within the time limit', () => {
    const input = randomScenario(2026, 150, 20, 31);
    const t0 = performance.now();
    const result = runEngine(input);
    const ms = performance.now() - t0;
    expect(validateSchedule(input, result)).toEqual([]);
    expect(ms).toBeLessThan(input.options.timeLimitMs + 5000);
    console.info(`perf: ${result.assignments.length} assignments, ${result.stats.passes} passes, ${result.stats.improvements} improvements, ${Math.round(ms)} ms, timedOut=${result.stats.timedOut}, score=${result.fairnessScore}`);
  }, 60000);
});
