import { runEngine } from '../engine';
import type { WorkerRequest, WorkerResponse } from './protocol';

/** Runs the engine off the UI thread. Cancellation = the page terminates this worker. */
const scope = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

scope.onmessage = (event) => {
  if (event.data.type !== 'run') return;
  try {
    const result = runEngine(event.data.input, { onProgress: (progress) => scope.postMessage({ type: 'progress', progress }) });
    scope.postMessage({ type: 'result', result });
  } catch (e) {
    const err = e instanceof Error ? e : new Error(String(e));
    scope.postMessage({ type: 'error', name: err.name, message: err.message });
  }
};
