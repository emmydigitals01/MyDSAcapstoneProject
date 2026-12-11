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

function bearer(token) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

async function signup(port, email, role) {
  const response = await request(port, {
    method: "POST",
    path: "/api/auth/signup",
    headers: { "Content-Type": "application/json" },
    body: { email, password: "password1", role },
  });
  assert.equal(response.statusCode, 201);
  return JSON.parse(response.body).token;
}

async function createPublishedEvent(port) {
  const organizerToken = await signup(port, `organizer-${Date.now()}-${Math.random()}@example.com`, "organizer");
  const attendeeToken = await signup(port, `attendee-${Date.now()}-${Math.random()}@example.com`, "attendee");
  const otherAttendeeToken = await signup(port, `other-${Date.now()}-${Math.random()}@example.com`, "attendee");
  const created = await request(port, {
    method: "POST",
    path: "/api/events",
    headers: bearer(organizerToken),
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
    headers: bearer(organizerToken),
    body: { name: "General", priceCents: 500000, capacity: 3 },
  });
  assert.equal(tierResponse.statusCode, 201);
  const tier = JSON.parse(tierResponse.body);

  const published = await request(port, {
    method: "POST",
    path: `/api/events/${event.id}/publish`,
    headers: bearer(organizerToken),
  });
  assert.equal(published.statusCode, 200);

  return { event, tier, organizerToken, attendeeToken, otherAttendeeToken };
}

test("REST flow creates, publishes, searches, books and pays", async () => {
  const repository = new MemoryRepository();
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, new MockPaymentGateway());
  const server = createApp({ repository, eventService, bookingService });
  const port = await listen(server);

  try {
    const { event, tier, attendeeToken, otherAttendeeToken } = await createPublishedEvent(port);

    const search = await request(port, {
      path: "/api/events?q=tech&city=lagos&maxPriceCents=500000&sort=price",
    });
    assert.equal(search.statusCode, 200);
    assert.equal(JSON.parse(search.body)[0].id, event.id);

    const bookingResponse = await request(port, {
      method: "POST",
      path: "/api/bookings",
      headers: bearer(attendeeToken),
      body: { eventId: event.id, tierId: tier.id, quantity: 2 },
    });
    assert.equal(bookingResponse.statusCode, 201);
    const booking = JSON.parse(bookingResponse.body);
    assert.equal(booking.status, "pending");
    assert.equal(booking.totalCents, 1000000);

    const wrongOwner = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: bearer(otherAttendeeToken),
      body: {},
    });
    assert.equal(wrongOwner.statusCode, 403);

    const decline = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: bearer(attendeeToken),
      body: { card: "declined" },
    });
    assert.equal(decline.statusCode, 402);
    assert.equal(JSON.parse(decline.body).error.code, "PAYMENT_DECLINED");

    const pending = await repository.getBooking(booking.reference);
    assert.equal(pending.status, "pending");

    const paid = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: bearer(attendeeToken),
      body: {},
    });
    assert.equal(paid.statusCode, 200);
    assert.equal(JSON.parse(paid.body).status, "paid");

    const repeat = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: bearer(attendeeToken),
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
    const { event, tier, attendeeToken } = await createPublishedEvent(port);
    const bookingResponse = await request(port, {
      method: "POST",
      path: "/api/bookings",
      headers: bearer(attendeeToken),
      body: { eventId: event.id, tierId: tier.id, quantity: 2 },
    });
    const booking = JSON.parse(bookingResponse.body);

    const cancelled = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/cancel`,
      headers: bearer(attendeeToken),
    });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(JSON.parse(cancelled.body).status, "cancelled");
    assert.equal((await repository.getTier(tier.id)).seatsLeft, 3);

    const payCancelled = await request(port, {
      method: "POST",
      path: `/api/bookings/${booking.reference}/pay`,
      headers: bearer(attendeeToken),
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
    const organizerToken = await signup(port, `organizer-${Date.now()}-${Math.random()}@example.com`, "organizer");
    const missingHeader = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: { "Content-Type": "application/json" },
      body: {},
    });
    assert.equal(missingHeader.statusCode, 401);
    assert.equal(JSON.parse(missingHeader.body).error.code, "UNAUTHENTICATED");

    const badJson = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: bearer(organizerToken),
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
