import { performance } from "node:perf_hooks";

// Benchmark size: 100,000 synthetic bookings and 500 lookup operations.
const BOOKINGS = 100_000;
const LOOKUPS = 500;

// Store the same bookings in an array and by reference in a Map.
const bookings = [];
const bookingMap = new Map();

for (let index = 0; index < BOOKINGS; index += 1) {
  const booking = {
    reference: `REF-${index.toString().padStart(6, "0")}`,
    attendeeName: `Attendee ${index}`,
  };
  bookings.push(booking);
  bookingMap.set(booking.reference, booking);
}

const references = [];
// Select references distributed across the generated booking range.
for (let index = 0; index < LOOKUPS; index += 1) {
  references.push(`REF-${Math.floor(index * (BOOKINGS / LOOKUPS)).toString().padStart(6, "0")}`);
}

// Time Map.get(), which should use direct key lookup.
let mapHits = 0;
const mapStart = performance.now();
for (const reference of references) {
  if (bookingMap.get(reference) !== undefined) {
    mapHits += 1;
  }
}
const mapElapsed = performance.now() - mapStart;

// Time Array.find(), which may need to scan many array elements.
let arrayHits = 0;
const arrayStart = performance.now();
for (const reference of references) {
  if (bookings.find((booking) => booking.reference === reference) !== undefined) {
    arrayHits += 1;
  }
}
const arrayElapsed = performance.now() - arrayStart;

console.log(`Bookings: ${BOOKINGS.toLocaleString()}`);
console.log(`Lookups: ${LOOKUPS.toLocaleString()}`);
console.log(`Map.get: ${mapElapsed.toFixed(3)} ms (${mapHits} hits)`);
console.log(`Array.find: ${arrayElapsed.toFixed(3)} ms (${arrayHits} hits)`);
