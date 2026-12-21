import { EngineCancelledError, runEngine, type EngineInput, type EngineProgress, type EngineResult } from '../engine';
import type { WorkerRequest, WorkerResponse } from '../workers/protocol';

export interface SchedulerRun {
  promise: Promise<EngineResult>;
  cancel: () => void;
}

/** Extra time the worker gets beyond the engine's own limit before it is killed. */
const HARD_TIMEOUT_MARGIN_MS = 15000;

/**
 * Runs the engine in a Web Worker so the page stays responsive. Falls back to
 * the main thread where workers do not exist (tests, very old browsers).
 */
export function startScheduler(input: EngineInput, onProgress?: (p: EngineProgress) => void): SchedulerRun {
  if (typeof Worker === 'undefined') return runInline(input, onProgress);

  const worker = new Worker(new URL('../workers/scheduler.worker.ts', import.meta.url), { type: 'module' });
  let settle: { resolve: (r: EngineResult) => void; reject: (e: Error) => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    clearTimeout(timer);
    worker.terminate();
    settle = null;
  };

  const promise = new Promise<EngineResult>((resolve, reject) => {
    settle = { resolve, reject };
    timer = setTimeout(() => {
      settle?.reject(new Error('Η δημιουργία ξεπέρασε το χρονικό όριο και διακόπηκε.'));
      finish();
    }, input.options.timeLimitMs + HARD_TIMEOUT_MARGIN_MS);
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress') onProgress?.(msg.progress);
      else if (msg.type === 'result') {
        settle?.resolve(msg.result);
        finish();
      } else {
        const err = new Error(msg.message);
        err.name = msg.name;
        settle?.reject(err);
        finish();
      }
    };
    worker.onerror = (event) => {
      settle?.reject(new Error(event.message || 'Σφάλμα κατά τη δημιουργία του προγράμματος.'));
      finish();
    };
    worker.postMessage({ type: 'run', input } satisfies WorkerRequest);
  });

  return {
    promise,
    cancel: () => {
      settle?.reject(new EngineCancelledError());
      finish();
    },
  };
}

function runInline(input: EngineInput, onProgress?: (p: EngineProgress) => void): SchedulerRun {
  let cancelled = false;
  const promise = new Promise<EngineResult>((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(runEngine(input, { onProgress, shouldCancel: () => cancelled }));
      } catch (e) {
        reject(e);
      }
    }, 0);
  });
  return { promise, cancel: () => (cancelled = true) };
}
