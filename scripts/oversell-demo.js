import { openDatabase } from "../src/db/connection.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { MockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

const database = openDatabase(":memory:");
const repository = new SQLiteRepository(database);
const events = createEventService(repository);
const bookings = createBookingService(repository, new MockPaymentGateway());

try {
  const event = await events.createEvent({
    title: "Last Seat Race",
    city: "Lagos",
    venue: "Demo Hall",
    date: "2026-12-05",
  });
  const tier = await events.addTier(event.id, {
    name: "General",
    priceCents: 10000,
    capacity: 51,
  });
  await events.publishEvent(event.id);

  for (let index = 0; index < 5; index += 1) {
    await bookings.bookTickets({
      eventId: event.id,
      tierId: tier.id,
      quantity: 10,
      userId: `setup-user-${index}`,
    });
  }

  const before = await repository.getTier(tier.id);
  console.log(`Seats left before race: ${before.seatsLeft}`);

  const attempts = await Promise.all(
    Array.from({ length: 50 }, (_, index) =>
      bookings.bookTickets({
        eventId: event.id,
        tierId: tier.id,
        quantity: 1,
        userId: `racer-${index}`,
      }).then(
        (booking) => ({ success: true, booking }),
        (error) => ({ success: false, error }),
      ),
    ),
  );

  const successes = attempts.filter((result) => result.success).length;
  const failedSoldOut = attempts.filter(
    (result) => !result.success && result.error.code === "SOLD_OUT",
  ).length;
  const allBookings = await repository.listBookings();
  const bookedSeats = allBookings.reduce((total, booking) => total + booking.quantity, 0);
  const after = await repository.getTier(tier.id);

  console.log(`Booking requests succeeded: ${successes}`);
  console.log(`Booking requests rejected SOLD_OUT: ${failedSoldOut}`);
  console.log(`Seats represented by bookings: ${bookedSeats}`);
  console.log(`Seats recorded as sold on the tier: ${after.sold}`);
} finally {
  database.close();
}
