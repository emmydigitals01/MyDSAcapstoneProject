import {
  createStore,
  createEvent,
  addTier,
  bookTickets,
  cancelBooking,
  findBookingByReference,
  joinWaitlist,
  publishEvent,
} from "../src/domain/inventory.js";
import { DomainError } from "../src/domain/errors.js";

// Use one in-memory store to demonstrate the complete ticketing flow.
const store = createStore();

// Create the event and a three-seat ticket tier.
const event = createEvent(store, {
  title: "Lagos Tech Live",
  city: "Lagos",
  venue: "Convention Centre",
  date: "2026-12-12",
});
const tier = addTier(store, event.id, {
  name: "General",
  priceCents: 12500,
  capacity: 3,
});
publishEvent(store, event.id);

// Ada initially books two seats.
const ada = bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  quantity: 2,
  attendeeName: "Ada",
});
console.log(`Ada booked ${ada.quantity} tickets. Seats left: ${tier.seatsLeft}`);

// Bayo receives the final seat, making the tier sold out.
const bayo = bookTickets(store, {
  eventId: event.id,
  tierId: tier.id,
  quantity: 1,
  attendeeName: "Bayo",
});
console.log(`Bayo booked the last ticket. Seats left: ${tier.seatsLeft}`);

// A failed booking must throw SOLD_OUT and leave the seat count unchanged.
try {
  bookTickets(store, {
    eventId: event.id,
    tierId: tier.id,
    quantity: 2,
    attendeeName: "Chidi",
  });
} catch (error) {
  if (!(error instanceof DomainError) || error.code !== "SOLD_OUT") {
    throw error;
  }
  console.log(`Chidi was refused: ${error.code}`);
}

// Only sold-out tiers accept waitlist entries.
joinWaitlist(store, event.id, tier.id, "Dayo");
joinWaitlist(store, event.id, tier.id, "Efe");
console.log("Two people joined the waitlist: Dayo, Efe");

// Demonstrate direct lookup using the booking reference Map key.
const found = findBookingByReference(store, ada.reference);
console.log(`Booking found by reference ${found.reference}: ${found.attendeeName}`);

// Ada's cancellation releases seats and leaves the queue intact.
cancelBooking(store, ada.reference);
console.log(`Ada cancelled ${ada.quantity} tickets. Seats left: ${tier.seatsLeft}`);
console.log(`Next person in line: ${tier.waitlist.peek().attendeeName}`);
