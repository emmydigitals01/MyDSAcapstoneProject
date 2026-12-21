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
    shortId: booking.reference,
    eventId: booking.eventId,
    status: booking.status,
    checkedInAt: booking.checkedInAt,
  };
}

export function createCheckinService(repository, options = {}) {
  const clock = options.clock ?? systemClock;
  const tokenOptions = { secret: options.secret };

  function shortId(reference) {
    return typeof reference === "string" ? reference.trim().toUpperCase() : "";
  }

  async function resolveReference(code, eventId) {
    if (typeof code !== "string" || code.trim() === "") {
      throw invalidTicket();
    }
    const payload = verifyTicketToken(code.trim(), tokenOptions);
    if (payload) return payload.bookingReference;

    const candidate = shortId(code);
    if (!/^[A-Z0-9]{6,16}$/i.test(candidate)) {
      throw invalidTicket();
    }
    const bookings =
      typeof repository.listBookings === "function"
        ? await repository.listBookings()
        : [];
    const matches = bookings.filter((booking) =>
      booking.eventId === eventId &&
      shortId(booking.reference) === candidate,
    );
    if (matches.length !== 1) throw invalidTicket();
    return matches[0].reference;
  }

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
    const reference = await resolveReference(code, eventId);

    const checkedInAt = new Date(timestamp(clock)).toISOString();
    const checkedIn = await repository.checkInBooking(
      reference,
      eventId,
      staffId,
      checkedInAt,
    );
    if (checkedIn) return checkinResult(checkedIn);

    const current = await repository.getBooking(reference);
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

  async function listAttendees(eventId) {
    if (typeof eventId !== "string" || eventId.trim() === "") {
      throw new DomainError("eventId must be a non-empty string", "VALIDATION");
    }
    const bookings =
      typeof repository.listBookings === "function"
        ? await repository.listBookings()
        : [];
    const output = [];
    for (const booking of bookings) {
      if (booking.eventId !== eventId) continue;
      const [attendee, tier] = await Promise.all([
        repository.getUser(booking.userId),
        repository.getTier(booking.tierId),
      ]);
      output.push({
        reference: booking.reference,
        shortId: shortId(booking.reference),
        status: booking.status,
        quantity: booking.quantity,
        totalCents: booking.totalCents,
        createdAt: booking.createdAt,
        checkedInAt: booking.checkedInAt ?? null,
        checkedInBy: booking.checkedInBy ?? null,
        cancellationReason: booking.cancellationReason ?? null,
        tier: tier ? { id: tier.id, name: tier.name } : null,
        attendee: attendee
          ? {
              id: attendee.id,
              name: attendee.name ?? attendee.username,
              username: attendee.username,
              email: attendee.email,
              accountStatus: attendee.accountStatus ?? attendee.status ?? "active",
            }
          : null,
      });
    }
    return output;
  }

  return { issueTicketCode, checkIn, listAttendees };
}
