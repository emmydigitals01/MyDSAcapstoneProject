import { DomainError } from "./errors.js";
import { newId, newReference } from "./ids.js";
import { Queue } from "./waitlistQueue.js";

function requireISODate(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
  }

  const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
  if (dateOnly.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
    }
    return value;
  }

  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/i;
  const match = iso.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) {
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
  }
  const [year, month, day] = match[1].split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    Number(match[2]) > 23 ||
    Number(match[3]) > 59 ||
    (match[4] !== undefined && Number(match[4]) > 59)
  ) {
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
  }
  return value;
}

// This module is the event-ticket domain core. It stores events, tiers,
// bookings, and waitlists only in memory.

// Reject an invalid store before any domain operation reads or changes state.
function assertStore(store) {
  if (
    store === null ||
    typeof store !== "object" ||
    !(store.events instanceof Map) ||
    !(store.bookings instanceof Map)
  ) {
    throw new DomainError("A valid in-memory store is required", "VALIDATION");
  }
}

// Text fields must contain meaningful text, and surrounding spaces are removed.
function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

// Quantities and prices must be integers no smaller than the supplied minimum.
function requireInteger(value, field, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new DomainError(
      `${field} must be a whole number of at least ${minimum}`,
      "VALIDATION",
    );
  }
  return value;
}

// Map lookups provide average O(1) event and tier retrieval.
function getEvent(store, eventId) {
  const event = store.events.get(eventId);
  if (!event) {
    throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
  }
  return event;
}

// Tiers belong to events, so both IDs are required for lookup.
function getTier(store, eventId, tierId) {
  const event = getEvent(store, eventId);
  const tier = event.tiers.get(tierId);
  if (!tier) {
    throw new DomainError(`Tier ${tierId} was not found`, "NOT_FOUND");
  }
  return tier;
}

// Generate references until the store does not already contain one.
function uniqueReference(store) {
  let reference;
  do {
    reference = newReference();
  } while (store.bookings.has(reference));
  return reference;
}

// Create the in-memory Maps and convenience methods used by the demo.
export function createStore() {
  const store = {
    events: new Map(),
    bookings: new Map(),
  };

  store.createEvent = (input, city, venue, date) =>
    createEvent(store, input, city, venue, date);
  store.addTier = (eventId, input, priceCents, capacity) =>
    typeof input === "object" && input !== null
      ? addTier(store, eventId, input)
      : addTier(store, eventId, input, priceCents, capacity);
  store.bookTickets = (input, tierId, quantity, attendeeName) =>
    typeof input === "object" && input !== null
      ? bookTickets(store, input)
      : bookTickets(store, input, tierId, quantity, attendeeName);
  store.cancelBooking = (reference) => cancelBooking(store, reference);
  store.findBookingByReference = (reference) =>
    findBookingByReference(store, reference);
  store.joinWaitlist = (input, tierId, attendeeName) =>
    typeof input === "object" && input !== null
      ? joinWaitlist(store, input)
      : joinWaitlist(store, input, tierId, attendeeName);
  store.publishEvent = (eventId) => publishEvent(store, eventId);
  store.unpublishEvent = (eventId) => unpublishEvent(store, eventId);
  store.listEventSummaries = (options) =>
    listEventSummaries(store, options);

  return store;
}

// Create an event and initialize a tier Map for its future ticket tiers.
export function createEvent(store, input = {}) {
  assertStore(store);

  const data =
    // Object input is normal; positional input is kept as a compatibility option.
    typeof input === "string"
      ? { title: input, city: arguments[2], venue: arguments[3], date: arguments[4] }
      : input;
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new DomainError("Event input must be an object", "VALIDATION");
  }

  const title = requireText(data.title, "title");
  const city = requireText(data.city, "city");
  const venue = requireText(data.venue, "venue");
  const date = requireISODate(requireText(data.date, "date"), "date");
  const id = data.id === undefined ? newId() : requireText(data.id, "id");

  // Reject duplicate event IDs instead of silently replacing an event.
  if (store.events.has(id)) {
    throw new DomainError(`Event ${id} already exists`, "CONFLICT");
  }

  const event = {
    id,
    title,
    city,
    venue,
    date,
    published: false,
    tiers: new Map(),
  };
  store.events.set(id, event);
  return event;
}

// Add a priced ticket tier and an initially empty FIFO waitlist to an event.
export function addTier(store, eventId, input = {}) {
  assertStore(store);
  eventId = requireText(eventId, "eventId");
  const event = getEvent(store, eventId);

  const data =
    typeof input === "string"
      ? {
          name: input,
          priceCents: arguments[3],
          capacity: arguments[4],
        }
      : input;
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new DomainError("Tier input must be an object", "VALIDATION");
  }

  const name = requireText(data.name, "name");
  // Money is stored as integer cents, never as a decimal number.
  const priceCents = requireInteger(data.priceCents, "priceCents");
  const capacity = requireInteger(data.capacity, "capacity", 1);
  const id =
    data.id === undefined ? newId() : requireText(data.id, "tierId");

  if (event.tiers.has(id)) {
    throw new DomainError(`Tier ${id} already exists`, "CONFLICT");
  }

  const tier = {
    id,
    eventId,
    name,
    priceCents,
    capacity,
    seatsLeft: capacity,
    // Every tier has its own waitlist queue.
    waitlist: new Queue(),
  };
  event.tiers.set(id, tier);
  return tier;
}

// Atomically reserve 1 to 10 seats from one tier.
export function bookTickets(store, eventIdOrInput, tierId, quantity, attendeeName) {
  assertStore(store);

  let eventId;
  let attendee;
  let data;
  // Object input is the primary shape; positional input is also supported.
  if (typeof eventIdOrInput === "object" && eventIdOrInput !== null) {
    data = eventIdOrInput;
    eventId = data.eventId;
    tierId = data.tierId;
    quantity = data.quantity ?? data.ticketCount;
    attendee = data.attendeeName ?? data.attendee;
  } else {
    eventId = eventIdOrInput;
    attendee = attendeeName;
  }

  eventId = requireText(eventId, "eventId");
  tierId = requireText(tierId, "tierId");
  quantity = requireInteger(quantity, "quantity", 1);
  if (quantity > 10) {
    throw new DomainError("quantity must be between 1 and 10", "VALIDATION");
  }
  attendee = requireText(attendee, "attendeeName");

  const tier = getTier(store, eventId, tierId);

  // Capacity is checked before creating or changing any booking state.
  if (quantity > tier.seatsLeft) {
    throw new DomainError(
      `Only ${tier.seatsLeft} tickets remain`,
      "SOLD_OUT",
    );
  }

  const reference = uniqueReference(store);
  const booking = {
    id: newId(),
    reference,
    eventId,
    tierId,
    attendeeName: attendee,
    quantity,
    totalCents: tier.priceCents * quantity,
    status: "CONFIRMED",
  };

  // Commit only after every validation and capacity check has passed.
  tier.seatsLeft -= quantity;
  store.bookings.set(reference, booking);
  return booking;
}

// Cancel once and restore exactly the booking's ticket quantity.
export function cancelBooking(store, referenceOrInput) {
  assertStore(store);
  let reference =
    typeof referenceOrInput === "object" && referenceOrInput !== null
      ? referenceOrInput.reference
      : referenceOrInput;
  reference = requireText(reference, "reference");

  const booking = store.bookings.get(reference);
  if (!booking) {
    throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  }
  // Cancellation is an irreversible single operation for this booking.
  if (booking.status === "CANCELLED") {
    throw new DomainError("Booking has already been cancelled", "VALIDATION");
  }

  const tier = getTier(store, booking.eventId, booking.tierId);
  tier.seatsLeft += booking.quantity;
  booking.status = "CANCELLED";
  return booking;
}

// Direct Map lookup by booking reference is average O(1).
export function findBookingByReference(store, reference) {
  assertStore(store);
  reference = requireText(reference, "reference");
  const booking = store.bookings.get(reference);
  if (!booking) {
    throw new DomainError(`Booking ${reference} was not found`, "NOT_FOUND");
  }
  return booking;
}

// Add a named person to the sold-out tier's first-in-first-out queue.
export function joinWaitlist(store, eventIdOrInput, tierId, attendeeName) {
  assertStore(store);

  let eventId;
  let attendee;
  if (typeof eventIdOrInput === "object" && eventIdOrInput !== null) {
    eventId = eventIdOrInput.eventId;
    tierId = eventIdOrInput.tierId;
    attendee =
      eventIdOrInput.attendeeName ??
      eventIdOrInput.attendee ??
      eventIdOrInput.name;
  } else {
    eventId = eventIdOrInput;
    attendee = attendeeName;
  }

  eventId = requireText(eventId, "eventId");
  tierId = requireText(tierId, "tierId");
  attendee = requireText(attendee, "attendeeName");
  const tier = getTier(store, eventId, tierId);

  // The waitlist is only offered after the tier has no remaining seats.
  if (tier.seatsLeft !== 0) {
    throw new DomainError(
      "The waitlist is only available when the tier is sold out",
      "VALIDATION",
    );
  }

  const entry = { id: newId(), attendeeName: attendee, tierId, eventId };
  tier.waitlist.enqueue(entry);
  return entry;
}

export function publishEvent(store, eventId) {
  assertStore(store);
  eventId = requireText(eventId, "eventId");
  const event = getEvent(store, eventId);

  if (event.tiers.size === 0) {
    throw new DomainError(
      "An event without ticket tiers cannot be published",
      "INVALID_STATE",
    );
  }

  event.published = true;
  return event;
}

export function unpublishEvent(store, eventId) {
  assertStore(store);
  eventId = requireText(eventId, "eventId");
  const event = getEvent(store, eventId);
  event.published = false;
  return event;
}

export function listEventSummaries(store, options = {}) {
  assertStore(store);
  const publishedOnly =
    options !== null &&
    typeof options === "object" &&
    options.publishedOnly !== undefined
      ? options.publishedOnly
      : true;

  const summaries = [];
  for (const event of store.events.values()) {
    if (publishedOnly && event.published !== true) {
      continue;
    }

    const tiers = [];
    for (const tier of event.tiers.values()) {
      tiers.push({
        id: tier.id,
        eventId: tier.eventId,
        name: tier.name,
        priceCents: tier.priceCents,
        capacity: tier.capacity,
        seatsLeft: tier.seatsLeft,
      });
    }

    summaries.push({
      id: event.id,
      title: event.title,
      city: event.city,
      venue: event.venue,
      date: event.date,
      published: event.published === true,
      tiers,
    });
  }
  return summaries;
}
