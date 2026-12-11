import { mockEvents, mockBookings } from "./mockData.js";

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

function clone(value) {
  return structuredClone(value);
}

function fail(code, message) {
  throw new ApiError(code, message);
}

function cheapestPrice(event) {
  const prices = event.tiers.map((tier) => tier.priceCents).filter(Number.isInteger);
  return prices.length ? Math.min(...prices) : null;
}

export async function listEvents(criteria = {}) {
  await Promise.resolve();
  const q = typeof criteria.q === "string" ? criteria.q.trim().toLowerCase() : "";
  const city = typeof criteria.city === "string" ? criteria.city.trim().toLowerCase() : "";
  let maxPriceCents;
  if (criteria.maxPriceCents !== undefined && criteria.maxPriceCents !== "") {
    maxPriceCents = Number(criteria.maxPriceCents);
    if (!Number.isInteger(maxPriceCents) || maxPriceCents < 0) {
      fail("VALIDATION", "Maximum price must be a whole number");
    }
  }

  const results = mockEvents.filter((event) => {
    if (!event.published) return false;
    if (q) {
      const haystack = `${event.title} ${event.venue}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (city && event.city.toLowerCase() !== city) return false;
    if (maxPriceCents !== undefined) {
      const price = cheapestPrice(event);
      if (price === null || price > maxPriceCents) return false;
    }
    return true;
  });

  const sort = criteria.sort ?? "date";
  if (!["date", "price", "availability"].includes(sort)) {
    fail("VALIDATION", "Unknown sort option");
  }

  results.sort((left, right) => {
    if (sort === "price") {
      const a = cheapestPrice(left);
      const b = cheapestPrice(right);
      if (a !== b) return a - b;
    } else if (sort === "availability") {
      const a = left.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);
      const b = right.tiers.reduce((sum, tier) => sum + tier.seatsLeft, 0);
      if (a !== b) return b - a;
    } else {
      const dateDifference = Date.parse(left.date) - Date.parse(right.date);
      if (dateDifference !== 0) return dateDifference;
    }
    return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
  });

  return clone(results);
}

export async function getEvent(eventId) {
  await Promise.resolve();
  const event = mockEvents.find((item) => item.id === eventId && item.published);
  if (!event) fail("NOT_FOUND", "Event was not found");
  return clone(event);
}

export async function createBooking(input = {}) {
  await Promise.resolve();
  const event = mockEvents.find((item) => item.id === input.eventId);
  if (!event || !event.published) fail("NOT_FOUND", "Event was not found");
  const tier = event.tiers.find((item) => item.id === input.tierId);
  if (!tier) fail("NOT_FOUND", "Tier was not found");
  const quantity = input.quantity;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    fail("VALIDATION", "Quantity must be a whole number from 1 to 10");
  }
  if (quantity > tier.seatsLeft) fail("SOLD_OUT", "Not enough seats remain");

  tier.seatsLeft -= quantity;
  const reference = `TKT${String(Date.now()).slice(-8)}`;
  const booking = {
    id: `booking-${mockBookings.length + 1}`,
    reference,
    eventId: event.id,
    tierId: tier.id,
    userId: "attendee-1",
    quantity,
    totalCents: tier.priceCents * quantity,
    status: "pending",
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
  mockBookings.push(booking);
  return clone(booking);
}

export async function pay(reference, options = {}) {
  await Promise.resolve();
  const booking = mockBookings.find((item) => item.reference === reference);
  if (!booking) fail("NOT_FOUND", "Booking was not found");
  if (booking.status === "cancelled") fail("INVALID_TRANSITION", "Cancelled bookings cannot be paid");
  if (booking.status === "paid") fail("INVALID_TRANSITION", "Booking is already paid");
  if (options.decline === true) fail("PAYMENT_DECLINED", "The mock card was declined");
  booking.status = "paid";
  return clone(booking);
}
