/** Thrown by repositories when input fails validation; carries per-field messages for forms. */
export class ValidationError extends Error {
  constructor(public readonly fieldErrors: Record<string, string>) {
    super(Object.values(fieldErrors)[0] ?? 'Μη έγκυρα δεδομένα');
    this.name = 'ValidationError';
  }
}
