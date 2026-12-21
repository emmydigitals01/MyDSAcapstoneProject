import test from "node:test";
import assert from "node:assert/strict";

import { DomainError } from "../src/domain/errors.js";
import { calculateRefund } from "../src/domain/refundPolicy.js";
import { Clock } from "../src/lib/clock.js";
import { MockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { MemoryRepository } from "../src/repositories/memory.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createWaitlistService } from "../src/services/waitlistService.js";
import { releaseSeats } from "../src/services/seatService.js";
import { runMaintenance } from "../src/jobs/maintenance.js";
import { openDatabase } from "../src/db/connection.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";

async function setup(overrides = {}) {
  const repository = new MemoryRepository();
  const events = createEventService(repository);
  const gateway = new MockPaymentGateway();
  const clock = overrides.clock ?? new Clock(() => overrides.now ?? Date.now());
  const bookings = createBookingService(repository, gateway, { clock });
  const event = await events.createEvent({
    title: "Build 8 Event",
    city: "Lagos",
    venue: "Hall",
    date: overrides.startsAt ?? "2027-01-10T12:00:00.000Z",
  });
  const tier = await events.addTier(event.id, {
    name: "General",
    priceCents: overrides.priceCents ?? 10001,
    capacity: overrides.capacity ?? 1,
  });
  await events.publishEvent(event.id);
  return { repository, events, bookings, gateway, clock, event, tier };
}

test("refund policy exact boundaries and started event", () => {
  const start = "2027-01-10T12:00:00.000Z";
  const cases = [
    ["2027-01-03T12:00:00.000Z", 10001],
    ["2027-01-03T12:00:00.001Z", 5000],
    ["2027-01-08T12:00:00.000Z", 5000],
    ["2027-01-08T12:00:00.001Z", 0],
  ];
  for (const [now, expected] of cases) {
    assert.equal(calculateRefund({ amountCents: 10001, startsAt: start, now }), expected);
  }
  assert.throws(
    () => calculateRefund({ amountCents: 10001, startsAt: start, now: "2027-01-10T12:00:00.000Z" }),
    (error) => error instanceof DomainError && error.code === "EVENT_STARTED",
  );
});

test("paid cancellation refunds once and a repeat does not release twice", async () => {
  const now = new Date("2027-01-03T12:00:00.000Z");
  const clock = new Clock(() => now.getTime());
  const setupResult = await setup({ clock, startsAt: "2027-01-10T12:00:00.000Z" });
  const { repository, bookings, event, tier, gateway } = setupResult;
  const refunds = [];
  gateway.refund = async (input) => {
    refunds.push(input);
    return { success: true };
  };
  const waitlist = createWaitlistService(repository, clock);
  const booking = await bookings.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1,
    userId: "attendee-1",
  });
  await waitlist.joinWaitlist({
    eventId: event.id,
    tierId: tier.id,
    userId: "waitlist-attendee",
  });
  await bookings.payBooking(booking.reference, "attendee-1");
  const refunded = await bookings.cancelBooking(booking.reference, "attendee-1");
  assert.equal(refunded.status, "refunded");
  assert.equal(refunded.refundCents, 10001);
  assert.deepEqual(refunds, [{ amountCents: 10001, reference: booking.reference }]);
  assert.equal((await repository.getTier(tier.id)).seatsLeft, 0);
  assert.equal((await waitlist.listOffers("waitlist-attendee")).length, 1);

  await assert.rejects(
    bookings.cancelBooking(booking.reference, "attendee-1"),
    (error) => error.code === "INVALID_TRANSITION",
  );
  assert.equal((await repository.getTier(tier.id)).seatsLeft, 0);
  assert.equal((await waitlist.listOffers("waitlist-attendee")).length, 1);
});

test("waitlist is FIFO and an expired offer passes to the next person", async () => {
  const now = new Date("2027-01-01T12:00:00.000Z");
  const clock = new Clock(() => now.getTime());
  const { repository, events, event, tier } = await setup({ clock });
  const waitlist = createWaitlistService(repository, clock, { offerMs: 1000 });
  await repository.reserveTierSeats(tier.id, 1);

  const entries = [];
  for (const userId of ["A", "B", "C"]) {
    entries.push(await waitlist.joinWaitlist({
      eventId: event.id,
      tierId: tier.id,
      userId,
    }));
  }
  assert.equal(entries.length, 3);

  await assert.rejects(
    waitlist.joinWaitlist({ eventId: event.id, tierId: tier.id, userId: "A" }),
    (error) => error.code === "ALREADY_ON_WAITLIST",
  );
  await releaseSeats(repository, tier.id, 1);
  assert.equal((await waitlist.offerNext({ tierId: tier.id, eventId: event.id })).userId, "A");
  assert.equal((await repository.getTier(tier.id)).seatsLeft, 0);

  clock.setNow("2027-01-01T12:00:01.000Z");
  const expired = await waitlist.expireOffers();
  assert.equal(expired[0].expired.userId, "A");
  assert.equal(expired[0].next.userId, "B");

  await assert.rejects(
    () => waitlist.acceptOffer(expired[0].expired.id, "A"),
    (error) => error.code === "OFFER_EXPIRED",
  );
});

test("joining waitlist while seats remain is rejected", async () => {
  const { repository, event, tier } = await setup();
  const waitlist = createWaitlistService(repository);
  await assert.rejects(
    waitlist.joinWaitlist({ eventId: event.id, tierId: tier.id, userId: "A" }),
    (error) => error.code === "NOT_SOLD_OUT",
  );
});

test("unpaid hold expiry cancels once and releases seats", async () => {
  const now = new Date("2027-01-01T12:20:00.000Z");
  const clock = new Clock(() => now.getTime());
  const { repository, bookings, event, tier } = await setup({
    clock,
    capacity: 2,
  });
  const old = await bookings.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1,
    userId: "attendee-old",
  });
  const stored = await repository.getBooking(old.reference);
  stored.createdAt = "2027-01-01T12:00:00.000Z";
  await repository.updateBooking(stored);

  const cancelled = await runMaintenance(repository, clock);
  assert.equal(cancelled.length, 1);
  assert.equal((await repository.getBooking(old.reference)).status, "cancelled");
  assert.equal((await repository.getTier(tier.id)).seatsLeft, 2);

  await assert.rejects(
    () => bookings.payBooking(old.reference, "attendee-old"),
    (error) => error.code === "BOOKING_EXPIRED",
  );
});

test("SQLite keeps expired offers available for OFFER_EXPIRED responses", async () => {
  const database = openDatabase(":memory:");
  const repository = new SQLiteRepository(database);
  const events = createEventService(repository);
  const clock = new Clock(() => Date.parse("2027-01-01T12:00:00.000Z"));
  try {
    const event = await events.createEvent({
      title: "Persistent Waitlist",
      city: "Lagos",
      venue: "Hall",
      date: "2027-01-10",
    });
    const tier = await events.addTier(event.id, {
      name: "General",
      priceCents: 500,
      capacity: 1,
    });
    await events.publishEvent(event.id);
    for (const id of ["waitlist-A", "waitlist-B"]) {
      await repository.createUser({
        id,
        name: id,
        email: `${id}@example.com`,
        passwordHash: "unused",
        role: "attendee",
      });
    }

    await repository.reserveTierSeats(tier.id, 1);
    const waitlist = createWaitlistService(repository, clock, { offerMs: 1000 });
    await waitlist.joinWaitlist({ eventId: event.id, tierId: tier.id, userId: "waitlist-A" });
    await waitlist.joinWaitlist({ eventId: event.id, tierId: tier.id, userId: "waitlist-B" });
    await releaseSeats(repository, tier.id, 1);
    const first = await waitlist.offerNext({ tierId: tier.id });

    clock.advance(1000);
    const passed = await waitlist.expireOffers();
    assert.equal(passed[0].next.userId, "waitlist-B");
    await assert.rejects(
      waitlist.acceptOffer(first.id, "waitlist-A"),
      (error) => error.code === "OFFER_EXPIRED",
    );
  } finally {
    database.close();
  }
});
