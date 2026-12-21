import { DomainError } from "./errors.js";

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new DomainError("amountCents must be a whole number", "VALIDATION");
  }

  const start =
    startsAt instanceof Date
      ? startsAt.getTime()
      : typeof startsAt === "number"
        ? startsAt
        : Date.parse(startsAt);
  const current =
    now instanceof Date
      ? now.getTime()
      : typeof now === "number"
        ? now
        : Date.parse(now);
  if (!Number.isFinite(start) || !Number.isFinite(current)) {
    throw new DomainError("Refund dates must be valid ISO dates", "VALIDATION");
  }
  if (current >= start) {
    throw new DomainError("The event has started", "EVENT_STARTED");
  }

  const milliseconds = start - current;
  const sevenDays = 7 * 24 * 60 * 60 * 1000;
  const twoDays = 2 * 24 * 60 * 60 * 1000;
  if (milliseconds >= sevenDays) return Math.floor(amountCents);
  if (milliseconds >= twoDays) return Math.floor(amountCents / 2);
  return 0;
}

export default calculateRefund;
