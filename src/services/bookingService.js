import { DomainError } from "../domain/errors.js";
import { newId, newReference } from "../domain/ids.js";
import { assertTransition } from "../domain/bookingStateMachine.js";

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

  assertTransition(booking.status, "paid");
  const payment = await paymentGateway.charge({
    amountCents: booking.totalCents,
    decline: options.decline === true,
  });
  if (!payment || payment.success !== true) {
    throw new DomainError("The mock card was declined", "PAYMENT_DECLINED");
  }

  booking.status = "paid";
  return repository.updateBooking(booking);
}

export async function cancelBooking(repository, reference, userId) {
  reference = requireText(reference, "reference");
  userId = requireText(userId, "userId");
  const booking = await repository.getBooking(reference);
  if (!booking) throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  if (booking.userId !== userId) {
    throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  }

  if (booking.status !== "pending") {
    throw new DomainError(
      "Only pending unpaid bookings can be cancelled",
      "INVALID_TRANSITION",
    );
  }
  assertTransition(booking.status, "cancelled");

  const tier = await repository.getTier(booking.tierId);
  if (tier) {
    tier.seatsLeft += booking.quantity;
    await repository.updateTier(tier);
  }
  booking.status = "cancelled";
  return repository.updateBooking(booking);
}

export async function getBookingForUser(repository, reference, userId) {
  reference = requireText(reference, "reference");
  const booking = await repository.getBooking(reference);
  if (!booking || booking.userId !== userId) {
    throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  }
  return booking;
}

export async function listBookingsForUser(repository, userId) {
  userId = requireText(userId, "userId");
  if (typeof repository.listBookingsByUser === "function") {
    return repository.listBookingsByUser(userId);
  }
  const bookings = await repository.listBookings();
  return bookings.filter((booking) => booking.userId === userId);
}

export function createBookingService(repository, paymentGateway) {
  return {
    bookTickets: (input) => bookTickets(repository, input),
    payBooking: (reference, userId, options) =>
      payBooking(repository, paymentGateway, reference, userId, options),
    cancelBooking: (reference, userId) =>
      cancelBooking(repository, reference, userId),
    getBookingForUser: (reference, userId) =>
      getBookingForUser(repository, reference, userId),
    listBookingsForUser: (userId) =>
      listBookingsForUser(repository, userId),
  };
}
