import test from "node:test";
import assert from "node:assert/strict";

import { openDatabase } from "../src/db/connection.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { MockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

test("50 simultaneous bookings for the last seat allow one and reject 49 as SOLD_OUT", async () => {
  const database = openDatabase(":memory:");
  const repository = new SQLiteRepository(database);
  const events = createEventService(repository);
  const bookings = createBookingService(repository, new MockPaymentGateway());

  try {
    const event = await events.createEvent({
      title: "Last Seat Test",
      city: "Lagos",
      venue: "Test Hall",
      date: "2026-12-05",
    });
    const tier = await events.addTier(event.id, {
      name: "General",
      priceCents: 5000,
      capacity: 1,
    });
    await events.publishEvent(event.id);

    const attempts = await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        bookings.bookTickets({
          eventId: event.id,
          tierId: tier.id,
          quantity: 1,
          userId: `attendee-${index}`,
        }).then(
          () => ({ success: true }),
          (error) => ({ success: false, code: error.code }),
        ),
      ),
    );

    assert.equal(attempts.filter((attempt) => attempt.success).length, 1);
    assert.equal(
      attempts.filter((attempt) => !attempt.success && attempt.code === "SOLD_OUT").length,
      49,
    );

    const persistedTier = await repository.getTier(tier.id);
    const persistedBookings = await repository.listBookings();
    assert.equal(persistedTier.sold, 1);
    assert.equal(persistedTier.sold <= persistedTier.capacity, true);
    assert.equal(persistedBookings.reduce((sum, booking) => sum + booking.quantity, 0), 1);
  } finally {
    database.close();
  }
});
