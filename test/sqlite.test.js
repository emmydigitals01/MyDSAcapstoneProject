import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

import { openDatabase } from "../src/db/connection.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { MockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { startServer } from "../src/server.js";

function tempDatabasePath() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "ticketing-sqlite-"));
  return {
    directory,
    file: path.join(directory, "test.sqlite"),
  };
}

function request(port, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: options.path ?? "/",
        method: options.method ?? "GET",
        headers: options.headers,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.once("error", reject);
    if (options.body !== undefined) req.write(JSON.stringify(options.body));
    req.end();
  });
}

async function listen(server) {
  if (server.listening) return server.address().port;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("listening", resolve);
  });
  return server.address().port;
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

test("SQLite repository implements event, tier, and booking methods and persists rows", async () => {
  const { directory, file } = tempDatabasePath();
  try {
    const database = openDatabase(file);
    const repository = new SQLiteRepository(database);
    const events = createEventService(repository);
    const bookings = createBookingService(repository, new MockPaymentGateway());

    const event = await events.createEvent({
      title: "Persistent Event",
      city: "Lagos",
      venue: "Main Hall",
      date: "2026-12-05",
    });
    const tier = await events.addTier(event.id, {
      name: "General",
      priceCents: 5000,
      capacity: 2,
    });
    await events.publishEvent(event.id);
    const booking = await bookings.bookTickets({
      eventId: event.id,
      tierId: tier.id,
      quantity: 1,
      userId: "attendee-1",
    });

    assert.equal(booking.status, "pending");
    assert.equal((await repository.getTier(tier.id)).seatsLeft, 1);
    database.close();

    const reopened = openDatabase(file);
    const persistedRepository = new SQLiteRepository(reopened);
    assert.equal((await persistedRepository.getEvent(event.id)).published, true);
    assert.equal((await persistedRepository.getBooking(booking.reference)).userId, "attendee-1");
    assert.equal((await persistedRepository.getTier(tier.id)).sold, 1);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("SQLite enforces ticket sold capacity, foreign keys, and unique booking references", async () => {
  const database = openDatabase(":memory:");
  const repository = new SQLiteRepository(database);
  const events = createEventService(repository);
  try {
    const event = await events.createEvent({
      title: "Constraint Event",
      city: "Abuja",
      venue: "Hall",
      date: "2026-12-05",
    });
    const tier = await events.addTier(event.id, {
      name: "General",
      priceCents: 100,
      capacity: 1,
    });

    assert.throws(
      () =>
        database
          .prepare("UPDATE ticket_tiers SET sold = ? WHERE id = ?")
          .run(2, tier.id),
      /CHECK constraint failed/,
    );
    assert.throws(
      () =>
        database
          .prepare(
            `INSERT INTO bookings
              (id, reference, event_id, tier_id, user_id, quantity, total_cents, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run("b1", "REF1", event.id, tier.id, "missing-user", 1, 100, "pending"),
      /FOREIGN KEY constraint failed/,
    );

    database
      .prepare("INSERT INTO users (id, name) VALUES (?, ?)")
      .run("user-1", "User One");
    const insertBooking = database.prepare(
      `INSERT INTO bookings
        (id, reference, event_id, tier_id, user_id, quantity, total_cents, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertBooking.run("b2", "UNIQUE-REF", event.id, tier.id, "user-1", 1, 100, "pending");
    assert.throws(
      () =>
        insertBooking.run("b3", "UNIQUE-REF", event.id, tier.id, "user-1", 1, 100, "pending"),
      /UNIQUE constraint failed/,
    );
  } finally {
    database.close();
  }
});

test("the HTTP server uses SQLite so published event data survives a restart", async () => {
  const { directory, file } = tempDatabasePath();
  const options = { config: { port: 0 }, databasePath: file };
  let server = startServer(options);
  try {
    const port = await listen(server);
    const signup = await request(port, {
      method: "POST",
      path: "/api/auth/signup",
      headers: { "Content-Type": "application/json" },
      body: {
        username: "restart-organizer",
        email: "restart-organizer@example.com",
        password: "password1",
      },
    });
    assert.equal(signup.statusCode, 201);
    const token = JSON.parse(signup.body).token;
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
    const created = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: authHeaders,
      body: {
        title: "Restart Proof",
        city: "Lagos",
        venue: "Hall",
        date: "2026-12-05",
        workspaceId: JSON.parse(signup.body).session.activeWorkspaceId,
      },
    });
    assert.equal(created.statusCode, 201);
    const event = JSON.parse(created.body);

    const tierResponse = await request(port, {
      method: "POST",
      path: `/api/events/${event.id}/tiers`,
      headers: authHeaders,
      body: { name: "General", priceCents: 500, capacity: 2 },
    });
    assert.equal(tierResponse.statusCode, 201);
    const published = await request(port, {
      method: "POST",
      path: `/api/events/${event.id}/publish`,
      headers: authHeaders,
    });
    assert.equal(published.statusCode, 200);
    await close(server);

    server = startServer(options);
    const restartedPort = await listen(server);
    const response = await request(restartedPort, { path: "/api/events" });
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body)[0].id, event.id);
  } finally {
    if (server.listening) await close(server);
    rmSync(directory, { recursive: true, force: true });
  }
});
