// Kept apart from triage.js so the report adapters can throw it without a cycle.
export class TriageError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
