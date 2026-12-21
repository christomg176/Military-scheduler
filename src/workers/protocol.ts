import type { EngineInput, EngineProgress, EngineResult } from '../engine/types';

export type WorkerRequest = { type: 'run'; input: EngineInput };

export type WorkerResponse =
  | { type: 'progress'; progress: EngineProgress }
  | { type: 'result'; result: EngineResult }
  | { type: 'error'; name: string; message: string };
