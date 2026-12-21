import { DomainError } from "../domain/errors.js";
import { newId, newReference } from "../domain/ids.js";
import { assertTransition } from "../domain/bookingStateMachine.js";
import { calculateRefund } from "../domain/refundPolicy.js";
import { systemClock } from "../lib/clock.js";
import { offerNextWaitlistPerson } from "./waitlistService.js";

export const HOLD_TIME_MS = 10 * 60 * 1000;

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

async function uniqueReference(repository) {
  let reference;
  do {
    reference = newReference();
  } while (await repository.getBooking(reference));
  return reference;
}

export async function bookTickets(repository, input = {}) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new DomainError("Booking input must be an object", "VALIDATION");
  }

  const eventId = requireText(input.eventId, "eventId");
  const tierId = requireText(input.tierId, "tierId");
  const userId = requireText(input.userId, "userId");
  const quantity = input.quantity ?? input.ticketCount;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new DomainError("quantity must be a whole number between 1 and 10", "VALIDATION");
  }

  const event = await repository.getEvent(eventId);
  if (!event) throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
  if (!event.published) throw new DomainError("Event is not available for bookings", "NOT_FOUND");

  const tier = await repository.getTier(tierId);
  if (!tier || tier.eventId !== eventId) {
    throw new DomainError(`Tier ${tierId} was not found`, "NOT_FOUND");
  }
  const reserved = await repository.reserveTierSeats(tierId, quantity);
  if (reserved === 0) {
    throw new DomainError("Not enough seats remain", "SOLD_OUT");
  }

  const reference = await uniqueReference(repository);
  return repository.createBooking({
    id: newId(),
    reference,
    eventId,
    tierId,
    userId,
    quantity,
    totalCents: tier.priceCents * quantity,
    status: "pending",
    createdAt: input.createdAt ?? new Date().toISOString(),
  });
}

export async function payBooking(repository, paymentGateway, reference, userId, options = {}) {
  reference = requireText(reference, "reference");
  userId = requireText(userId, "userId");
  const booking = await repository.getBooking(reference);
  if (!booking) throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  if (booking.userId !== userId) {
    throw new DomainError("Only the booking owner may pay this booking", "FORBIDDEN");
  }
  if (booking.expiredAt || booking.cancellationReason === "expired") {
    throw new DomainError("The booking hold has expired", "BOOKING_EXPIRED");
  }
  if (booking.status === "pending") {
    const createdAt = booking.createdAt ?? booking.created_at;
    const clockNow = options.now instanceof Date
      ? options.now.getTime()
      : typeof options.now === "number"
        ? options.now
        : systemClock.now();
    if (createdAt && clockNow - Date.parse(createdAt) > HOLD_TIME_MS) {
      throw new DomainError("The booking hold has expired", "BOOKING_EXPIRED");
    }
  }

  assertTransition(booking.status, "paid");
  const payment = await paymentGateway.charge({
    amountCents: booking.totalCents,
    decline: options.decline === true,
  });
  if (!payment || payment.success !== true) {
    throw new DomainError("The mock card was declined", "PAYMENT_DECLINED");
  }

  if (typeof repository.compareAndSetBookingStatus === "function") {
    const paid = await repository.compareAndSetBookingStatus(
      reference,
      "pending",
      "paid",
    );
    if (!paid) {
      const current = await repository.getBooking(reference);
      if (current?.cancellationReason === "expired") {
        throw new DomainError("The booking hold has expired", "BOOKING_EXPIRED");
      }
      throw new DomainError("Booking is no longer pending", "INVALID_TRANSITION");
    }
    return paid;
  }
  booking.status = "paid";
  return repository.updateBooking(booking);
}

export async function cancelBooking(
  repository,
  reference,
  userId,
  options = {},
) {
  reference = requireText(reference, "reference");
  userId = requireText(userId, "userId");
  const booking = await repository.getBooking(reference);
  if (!booking) throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  if (booking.userId !== userId) {
    throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  }

  if (booking.status === "pending") {
    assertTransition(booking.status, "cancelled");
    const cas = await (repository.compareAndSetBookingStatus
      ? repository.compareAndSetBookingStatus(reference, "pending", "cancelled")
      : null);
    if (!cas) {
      throw new DomainError("Booking has already been cancelled", "INVALID_TRANSITION");
    }
    if (typeof repository.releaseTierSeats === "function") {
      await repository.releaseTierSeats(booking.tierId, booking.quantity);
    } else {
      const tier = await repository.getTier(booking.tierId);
      if (tier) {
        tier.seatsLeft += booking.quantity;
        await repository.updateTier(tier);
      }
    }
    if (options.waitlistService) {
      await options.waitlistService.offerNext({
        tierId: booking.tierId,
        eventId: booking.eventId,
        quantity: booking.quantity,
      });
    } else {
      await offerNextWaitlistPerson(repository, options.clock ?? systemClock, {
        tierId: booking.tierId,
        eventId: booking.eventId,
        quantity: booking.quantity,
      });
    }
    return cas;
  }

  if (booking.status !== "paid") {
    throw new DomainError("Booking has already been cancelled or refunded", "INVALID_TRANSITION");
  }

  assertTransition("paid", "refunded");
  const event = await repository.getEvent(booking.eventId);
  const now = options.now instanceof Date
    ? options.now
    : typeof options.now === "number"
      ? new Date(options.now)
      : options.clock?.now
        ? options.clock.now()
        : systemClock.now();
  const refundCents = calculateRefund({
    amountCents: booking.totalCents,
    startsAt: event?.date,
    now,
  });
  const cas = await (repository.compareAndSetBookingStatus
    ? repository.compareAndSetBookingStatus(reference, "paid", "refunded")
    : null);
  if (!cas) {
    throw new DomainError("Booking has already been cancelled or refunded", "INVALID_TRANSITION");
  }

  if (options.paymentGateway?.refund) {
    await options.paymentGateway.refund({
      amountCents: refundCents,
      reference,
    });
  } else if (options.gateway?.refund) {
    await options.gateway.refund({
      amountCents: refundCents,
      reference,
    });
  }

  if (typeof repository.releaseTierSeats === "function") {
    await repository.releaseTierSeats(booking.tierId, booking.quantity);
  } else {
    const tier = await repository.getTier(booking.tierId);
    if (tier) {
      tier.seatsLeft += booking.quantity;
      await repository.updateTier(tier);
    }
  }
  if (options.waitlistService) {
    await options.waitlistService.offerNext({
      tierId: booking.tierId,
      eventId: booking.eventId,
      quantity: booking.quantity,
    });
  } else {
    await offerNextWaitlistPerson(repository, options.clock ?? systemClock, {
      tierId: booking.tierId,
      eventId: booking.eventId,
      quantity: booking.quantity,
    });
  }
  cas.refundCents = refundCents;
  return cas;
}

export async function getBookingForUser(repository, reference, userId) {
  reference = requireText(reference, "reference");
  const booking = await repository.getBooking(reference);
  if (!booking || booking.userId !== userId) {
    throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  }
  return booking;
}

export async function quoteRefund(repository, reference, userId, options = {}) {
  const booking = await getBookingForUser(repository, reference, userId);
  if (booking.status !== "paid") {
    throw new DomainError("Only paid bookings have a refund quote", "INVALID_TRANSITION");
  }
  const event = await repository.getEvent(booking.eventId);
  const now = options.now instanceof Date
    ? options.now
    : typeof options.now === "number"
      ? new Date(options.now)
      : options.clock?.now
        ? options.clock.now()
        : systemClock.now();
  return {
    reference,
    amountCents: calculateRefund({
      amountCents: booking.totalCents,
      startsAt: event?.date,
      now,
    }),
  };
}

export async function listBookingsForUser(repository, userId) {
  userId = requireText(userId, "userId");
  if (typeof repository.listBookingsByUser === "function") {
    return repository.listBookingsByUser(userId);
  }
  const bookings = await repository.listBookings();
  return bookings.filter((booking) => booking.userId === userId);
}

export function createBookingService(repository, paymentGateway, options = {}) {
  return {
    bookTickets: (input) => {
      const now = options.clock?.now?.() ?? systemClock.now();
      const createdAt = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
      return bookTickets(repository, { ...input, createdAt: input.createdAt ?? createdAt });
    },
    payBooking: (reference, userId, options) =>
      payBooking(repository, paymentGateway, reference, userId, options),
    cancelBooking: (reference, userId) =>
      cancelBooking(repository, reference, userId, {
        paymentGateway,
        clock: options.clock,
        now: options.now,
        waitlistService: options.waitlistService,
      }),
    getBookingForUser: (reference, userId) =>
      getBookingForUser(repository, reference, userId),
    quoteRefund: (reference, userId) =>
      quoteRefund(repository, reference, userId, {
        clock: options.clock,
        now: options.now,
      }),
    listBookingsForUser: (userId) =>
      listBookingsForUser(repository, userId),
  };
}
