import { DomainError } from "./errors.js";

export const STATES = Object.freeze([
  "pending",
  "paid",
  "cancelled",
  "refunded",
  "checked_in",
]);

export const BOOKING_STATES = STATES;

export const ALLOWED_TRANSITIONS = Object.freeze({
  pending: Object.freeze(["paid", "cancelled"]),
  paid: Object.freeze(["checked_in", "refunded", "cancelled"]),
  cancelled: Object.freeze([]),
  refunded: Object.freeze([]),
  checked_in: Object.freeze([]),
});

export function canTransition(from, to) {
  const allowed = ALLOWED_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError(
      `Illegal booking transition: ${from} -> ${to}`,
      "INVALID_TRANSITION",
    );
  }
  return to;
}
