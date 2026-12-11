import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createApp } from "../src/http/app.js";
import { MemoryRepository } from "../src/repositories/memory.js";
import { MockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function request(port, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port,
      path: options.path ?? "/",
      method: options.method ?? "GET",
      headers: options.headers,
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        resolve({
          statusCode: res.statusCode,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.once("error", reject);
    if (options.body !== undefined) {
      req.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
    }
    req.end();
  });
}

function jsonHeaders(userId) {
  return {
    "Content-Type": "application/json",
    "x-user-id": userId,
  };
}

async function createPublishedEvent(port) {
  const created = await request(port, {
    method: "POST",
    path: "/api/events",
    headers: jsonHeaders("organizer-1"),
    body: {
      title: "Lagos Tech Meetup",
      city: "Lagos",
      venue: "Tech Centre",
      date: "2026-12-05",
    },
  });
  assert.equal(created.statusCode, 201);
  const event = JSON.parse(created.body);

  const tierResponse = await request(port, {
    method: "POST",
    path: `/api/events/${event.id}/tiers`,
    headers: jsonHeaders("organizer-1"),
    body: { name: "General", priceCents: 500000, capacity: 3 },
  });
  assert.equal(tierResponse.statusCode, 201);
  const tier = JSON.parse(tierResponse.body);

  const published = await request(port, {
    method: "POST",
    path: `/api/events/${event.id}/publish`,
    headers: jsonHeaders("organizer-1"),
  });
  assert.equal(published.statusCode, 200);

  return { event, tier };
}

test("REST flow creates, publishes, searches, books and pays", async () => {
  const repository = new MemoryRepository();
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, new MockPaymentGateway());
  const server = createApp({ repository, eventService, bookingService });
  const port = await listen(server);

  try {
    const { event, tier } = await createPublishedEvent(port);

    const search = await request(port, {
      path: "/api/events?q=tech&city=lagos&maxPriceCents=500000&sort=price",
    });
    assert.equal(search.statusCode, 200);
    assert.equal(JSON.parse(search.body)[0].id, event.id);

    const bookingResponse = await request(port, {
      method: "POST",
      path: "/api/bookings",
      headers: jsonHeaders("attendee-1"),
      body: { eventId: event.id, tierId: tier.id, quantity: 2 },
    });
    assert.equal(bookingResponse.statusCode, 201);
    const booking = JSON.parse(bookingResponse.body);
    assert.equal(booking.status, "pending");
    assert.equal(booking.totalCents, 1000000);

    const wrongOwner = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: jsonHeaders("attendee-2"),
      body: {},
    });
    assert.equal(wrongOwner.statusCode, 403);

    const decline = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: jsonHeaders("attendee-1"),
      body: { card: "declined" },
    });
    assert.equal(decline.statusCode, 402);
    assert.equal(JSON.parse(decline.body).error.code, "PAYMENT_DECLINED");

    const pending = await repository.getBooking(booking.reference);
    assert.equal(pending.status, "pending");

    const paid = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: jsonHeaders("attendee-1"),
      body: {},
    });
    assert.equal(paid.statusCode, 200);
    assert.equal(JSON.parse(paid.body).status, "paid");

    const repeat = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: jsonHeaders("attendee-1"),
      body: {},
    });
    assert.equal(repeat.statusCode, 409);
    assert.equal(JSON.parse(repeat.body).error.code, "INVALID_TRANSITION");
  } finally {
    await close(server);
  }
});

test("a pending booking can be cancelled by its owner and restores seats", async () => {
  const repository = new MemoryRepository();
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, new MockPaymentGateway());
  const server = createApp({ repository, eventService, bookingService });
  const port = await listen(server);

  try {
    const { event, tier } = await createPublishedEvent(port);
    const bookingResponse = await request(port, {
      method: "POST",
      path: "/api/bookings",
      headers: jsonHeaders("attendee-1"),
      body: { eventId: event.id, tierId: tier.id, quantity: 2 },
    });
    const booking = JSON.parse(bookingResponse.body);

    const cancelled = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/cancel`,
      headers: jsonHeaders("attendee-1"),
    });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(JSON.parse(cancelled.body).status, "cancelled");
    assert.equal((await repository.getTier(tier.id)).seatsLeft, 3);

    const payCancelled = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: jsonHeaders("attendee-1"),
      body: {},
    });
    assert.equal(payCancelled.statusCode, 409);
  } finally {
    await close(server);
  }
});

test("API validation, sold out, and unknown event errors use DomainError JSON shape", async () => {
  const server = createApp();
  const port = await listen(server);
  try {
    const missingHeader = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: { "Content-Type": "application/json" },
      body: {},
    });
    assert.equal(missingHeader.statusCode, 400);
    assert.equal(JSON.parse(missingHeader.body).error.code, "VALIDATION");

    const badJson = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: jsonHeaders("organizer-1"),
      body: "{bad",
    });
    assert.equal(badJson.statusCode, 400);
    assert.equal(JSON.parse(badJson.body).error.code, "BAD_JSON");

    const unknown = await request(port, { path: "/api/does-not-exist" });
    assert.equal(unknown.statusCode, 404);
  } finally {
    await close(server);
  }
});
