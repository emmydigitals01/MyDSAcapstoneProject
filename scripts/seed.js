import { openDatabase } from "../src/db/connection.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";
import { createEventService } from "../src/services/eventService.js";

const database = openDatabase();
const repository = new SQLiteRepository(database);
const events = createEventService(repository);

try {
  const existingEvents = await repository.listEvents();
  if (existingEvents.length > 0) {
    console.log("Database already has events; seed skipped.");
  } else {
    const event = await events.createEvent({
      title: "Lagos Tech Meetup",
      city: "Lagos",
      venue: "Tech Centre",
      date: "2026-12-05",
    });
    await events.addTier(event.id, {
      name: "General",
      priceCents: 500000,
      capacity: 100,
    });
    await events.publishEvent(event.id);
    console.log(`Seeded event ${event.id} with a General tier.`);
  }
} finally {
  database.close();
}
