import { VIOLATION_REASONS, type ViolationCode } from '../engine';

/** "Σύγκρουση: Σε άδεια ή απουσία, …" for tooltips and screen readers. */
export function conflictTitle(codes: readonly ViolationCode[] | undefined): string {
  return codes?.length ? `Σύγκρουση: ${codes.map((c) => VIOLATION_REASONS[c]).join(', ')}` : '';
}
