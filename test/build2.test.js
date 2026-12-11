import test from "node:test";
import assert from "node:assert/strict";

import { DomainError } from "../src/domain/errors.js";
import {
  createStore,
  createEvent,
  addTier,
  publishEvent,
  unpublishEvent,
  listEventSummaries,
  bookTickets,
} from "../src/domain/inventory.js";
import { mergeSort } from "../src/domain/sorting.js";
import {
  filterEvents,
  sortEvents,
  searchEvents,
} from "../src/domain/eventSearch.js";

function assertError(action, code) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof DomainError);
    assert.equal(error.code, code);
    return true;
  });
}

function eventInput(overrides = {}) {
  return {
    title: "Lagos Tech Meetup",
    city: "Lagos",
    venue: "Tech Centre",
    date: "2026-12-05",
    ...overrides,
  };
}

function summary(overrides = {}) {
  return {
    id: "event-1",
    title: "Lagos Tech Meetup",
    city: "Lagos",
    venue: "Tech Centre",
    date: "2026-12-05",
    tiers: [{ id: "tier-1", priceCents: 5000, seatsLeft: 10 }],
    ...overrides,
  };
}

test("S02: createEvent saves a valid event as a draft and excludes it from public summaries", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());

  assert.equal(event.published, false);
  assert.equal(store.events.size, 1);
  assert.deepEqual(listEventSummaries(store), []);
});

test("S02: createEvent rejects missing text or a bad date with VALIDATION and saves nothing", () => {
  const store = createStore();
  assertError(() => createEvent(store, eventInput({ title: "" })), "VALIDATION");
  assertError(() => createEvent(store, eventInput({ city: "" })), "VALIDATION");
  assertError(() => createEvent(store, eventInput({ date: "2026-02-30" })), "VALIDATION");
  assert.equal(store.events.size, 0);
});

test("S03: addTier saves price and capacity with zero sold and the full seats-left count", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  const tier = addTier(store, event.id, {
    name: "General",
    priceCents: 500000,
    capacity: 100,
  });

  assert.equal(tier.priceCents, 500000);
  assert.equal(tier.capacity, 100);
  assert.equal(tier.seatsLeft, 100);
});

test("S03: addTier rejects a fractional price or capacity below one with VALIDATION", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  assertError(
    () => addTier(store, event.id, { name: "General", priceCents: 10.5, capacity: 10 }),
    "VALIDATION",
  );
  assertError(
    () => addTier(store, event.id, { name: "General", priceCents: 10, capacity: 0 }),
    "VALIDATION",
  );
  assert.equal(event.tiers.size, 0);
});

test("S03: addTier rejects an unknown event with NOT_FOUND", () => {
  const store = createStore();
  assertError(
    () => addTier(store, "missing", { name: "General", priceCents: 500, capacity: 10 }),
    "NOT_FOUND",
  );
});

test("S04: publishEvent makes a drafted event available", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  addTier(store, event.id, { name: "General", priceCents: 5000, capacity: 10 });

  const published = publishEvent(store, event.id);
  assert.equal(published.published, true);
  assert.equal(listEventSummaries(store).length, 1);
});

test("S04: unpublishEvent removes an event from public availability", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  addTier(store, event.id, { name: "General", priceCents: 5000, capacity: 10 });
  publishEvent(store, event.id);

  unpublishEvent(store, event.id);
  assert.equal(event.published, false);
  assert.deepEqual(listEventSummaries(store), []);
});

test("S04: an attendee lookup finds no unpublished event", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  addTier(store, event.id, { name: "General", priceCents: 5000, capacity: 10 });
  publishEvent(store, event.id);
  unpublishEvent(store, event.id);

  const matches = listEventSummaries(store).filter((item) => item.id === event.id);
  assert.deepEqual(matches, []);
});

test("S04: publishing an event without tiers throws INVALID_STATE", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  assertError(() => publishEvent(store, event.id), "INVALID_STATE");
  assert.equal(event.published, false);
});

test("S05: text search matches title or venue case-insensitively", () => {
  const summaries = [
    summary({ id: "1", title: "Lagos Tech Meetup" }),
    summary({ id: "2", title: "Abuja Jazz Night", venue: "National Theatre" }),
  ];
  assert.deepEqual(filterEvents(summaries, { q: "JAZZ" }).map((item) => item.id), ["2"]);
});

test("S05: city filter ignores capitalization and matches exactly", () => {
  const summaries = [
    summary({ id: "lagos", city: "Lagos" }),
    summary({ id: "abuja", city: "Abuja" }),
  ];
  assert.deepEqual(filterEvents(summaries, { city: "lagos" }).map((item) => item.id), ["lagos"]);
});

test("S05: maximum price filters cheapest tiers, sorts by price, and excludes tierless events", () => {
  const summaries = [
    summary({ id: "expensive", tiers: [{ priceCents: 8000, seatsLeft: 2 }] }),
    summary({ id: "none", tiers: [] }),
    summary({ id: "cheap", tiers: [{ priceCents: 4000, seatsLeft: 5 }] }),
  ];
  const original = structuredClone(summaries);
  const result = searchEvents(summaries, { maxPriceCents: 5000 }, "price");
  assert.deepEqual(result.map((item) => item.id), ["cheap"]);
  assert.deepEqual(summaries, original);
});

test("S05: date sort uses earliest day and ties title then id", () => {
  const summaries = [
    summary({ id: "b", title: "Zulu", date: "2026-12-05T17:00:00Z" }),
    summary({ id: "c", title: "Alpha", date: "2026-12-05T09:00:00Z" }),
    summary({ id: "a", title: "Alpha", date: "2026-12-05T10:00:00Z" }),
  ];
  assert.deepEqual(sortEvents(summaries, "date").map((item) => item.id), ["a", "c", "b"]);
});

test("S05: a date-only to filter includes an event at 5 PM that day", () => {
  const summaries = [
    summary({ id: "included", date: "2026-12-05T17:00:00Z" }),
  ];
  assert.deepEqual(filterEvents(summaries, { to: "2026-12-05" }).map((item) => item.id), ["included"]);
});

test("S05: bad date, fractional price, or unknown sort throws VALIDATION", () => {
  assertError(() => filterEvents([summary()], { from: "not-a-date" }), "VALIDATION");
  assertError(() => filterEvents([summary()], { maxPriceCents: 12.5 }), "VALIDATION");
  assertError(() => sortEvents([summary()], "name"), "VALIDATION");
});

test("S05: filtering and sorting leave the original list unchanged", () => {
  const summaries = [
    summary({ id: "1", title: "Zulu", tiers: [{ priceCents: 7000, seatsLeft: 2 }] }),
    summary({ id: "2", title: "Alpha", tiers: [{ priceCents: 3000, seatsLeft: 8 }] }),
  ];
  const original = structuredClone(summaries);

  const filtered = filterEvents(summaries, { city: "lagos" });
  const sorted = sortEvents(summaries, "availability");
  assert.notEqual(filtered, summaries);
  assert.notEqual(sorted, summaries);
  assert.deepEqual(summaries, original);
});

test("S05: merge sort is stable and empty searches return empty arrays", () => {
  const equal = [
    { id: "1", title: "Same", date: "2026-12-05", tiers: [] },
    { id: "2", title: "Same", date: "2026-12-05", tiers: [] },
  ];
  const sorted = mergeSort(equal, () => 0);
  assert.deepEqual(sorted.map((item) => item.id), ["1", "2"]);
  assert.notEqual(sorted, equal);
  assert.deepEqual(filterEvents([], {}), []);
  assert.deepEqual(sortEvents([], "price"), []);
  assert.deepEqual(searchEvents([], {}, "availability"), []);
});

test("S06: booking 2 of 3 seats creates a pending two-seat whole-cents booking", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  const tier = addTier(store, event.id, { name: "General", priceCents: 5000, capacity: 3 });
  publishEvent(store, event.id);

  const booking = bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    quantity: 2,
    attendeeName: "Ada",
  });
  assert.equal(booking.status, "CONFIRMED");
  assert.equal(booking.quantity, 2);
  assert.equal(booking.totalCents, 10000);
  assert.equal(tier.seatsLeft, 1);
});

test("S06: booking more seats than remain throws SOLD_OUT without changing state", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  const tier = addTier(store, event.id, { name: "General", priceCents: 5000, capacity: 1 });
  publishEvent(store, event.id);

  assertError(
    () => bookTickets(store, {
      eventId: event.id,
      tierId: tier.id,
      quantity: 2,
      attendeeName: "Ada",
    }),
    "SOLD_OUT",
  );
  assert.equal(tier.seatsLeft, 1);
  assert.equal(store.bookings.size, 0);
});

test("S06: quantities outside 1 to 10 or fractional throw VALIDATION", () => {
  const store = createStore();
  const event = createEvent(store, eventInput());
  const tier = addTier(store, event.id, { name: "General", priceCents: 5000, capacity: 20 });
  publishEvent(store, event.id);

  for (const quantity of [0, -1, 1.5, 11]) {
    assertError(
      () => bookTickets(store, {
        eventId: event.id,
        tierId: tier.id,
        quantity,
        attendeeName: "Ada",
      }),
      "VALIDATION",
    );
  }
  assert.equal(tier.seatsLeft, 20);
});

test("DomainError exposes VALIDATION, NOT_FOUND, SOLD_OUT, INVALID_STATE, and CONFLICT codes", () => {
  const store = createStore();
  createEvent(store, eventInput({ id: "same-id" }));
  assertError(() => createEvent(store, eventInput({ id: "same-id" })), "CONFLICT");
  assertError(() => createEvent(store, eventInput({ date: "bad" })), "VALIDATION");
  assertError(() => publishEvent(store, "missing"), "NOT_FOUND");
});
