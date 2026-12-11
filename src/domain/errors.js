// Standard error type for failures caused by application rules or invalid input.
export class DomainError extends Error {
  // A default validation code keeps callers from having to supply a code for
  // ordinary invalid-input errors.
  constructor(message, code = "VALIDATION", details = {}) {
    // Initialize the built-in Error with the human-readable explanation.
    super(message);
    // Make logs identify this as a domain error instead of a generic Error.
    this.name = "DomainError";
    // Store a machine-readable code for branches and future API responses.
    this.code = code;
    this.details = details;
  }
}
