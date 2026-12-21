import { DomainError } from "../domain/errors.js";
import { systemClock } from "../lib/clock.js";
import { signTicketToken, verifyTicketToken } from "../lib/ticketToken.js";

function timestamp(clock) {
  const value = clock?.now?.() ?? systemClock.now();
  return value instanceof Date ? value.getTime() : Number(value);
}

function invalidTicket(message = "Ticket code is invalid") {
  return new DomainError(message, "INVALID");
}

function checkinResult(booking) {
  return {
    reference: booking.reference,
    eventId: booking.eventId,
    status: booking.status,
    checkedInAt: booking.checkedInAt,
  };
}

export function createCheckinService(repository, options = {}) {
  const clock = options.clock ?? systemClock;
  const tokenOptions = { secret: options.secret };

  async function issueTicketCode(reference, userId) {
    const booking = await repository.getBooking(reference);
    if (!booking || booking.userId !== userId) {
      throw new DomainError("Booking was not found", "NOT_FOUND");
    }
    if (booking.status !== "paid") {
      throw new DomainError("Only paid bookings have a check-in code", "INVALID_TRANSITION");
    }
    return signTicketToken(
      {
        bookingReference: booking.reference,
        issuedAt: Math.floor(timestamp(clock) / 1000),
      },
      tokenOptions,
    );
  }

  async function checkIn({ code, eventId, staffId }) {
    const payload = verifyTicketToken(code, tokenOptions);
    if (!payload) throw invalidTicket();

    const checkedInAt = new Date(timestamp(clock)).toISOString();
    const checkedIn = await repository.checkInBooking(
      payload.bookingReference,
      eventId,
      staffId,
      checkedInAt,
    );
    if (checkedIn) return checkinResult(checkedIn);

    const current = await repository.getBooking(payload.bookingReference);
    if (!current) throw invalidTicket();
    if (current.eventId !== eventId) {
      throw new DomainError("Ticket belongs to a different event", "WRONG_EVENT");
    }
    if (current?.status === "checked_in") {
      throw new DomainError(
        `Ticket was already checked in at ${current.checkedInAt}`,
        "DUPLICATE",
        { checkedInAt: current.checkedInAt },
      );
    }
    if (current.status === "cancelled" || current.status === "refunded") {
      throw invalidTicket("Cancelled or refunded tickets cannot be checked in");
    }
    throw invalidTicket();
  }

  return { issueTicketCode, checkIn };
}
