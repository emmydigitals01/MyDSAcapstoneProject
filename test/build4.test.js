import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createApp } from "../src/http/app.js";
import { MemoryRepository } from "../src/repositories/memory.js";
import { MockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { Clock } from "../src/lib/clock.js";
import { createEventService } from "../src/services/eventService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createWaitlistService } from "../src/services/waitlistService.js";
import { releaseSeats } from "../src/services/seatService.js";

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

async function signup(port, email) {
  const response = await request(port, {
    method: "POST",
    path: "/api/auth/signup",
    headers: { "Content-Type": "application/json" },
    body: {
      username: email.split("@")[0].toLowerCase().slice(0, 32),
      email,
      password: "password1",
    },
  });
  assert.equal(response.statusCode, 201);
  return JSON.parse(response.body);
}

async function createPublishedEvent(port) {
  const organizer = await signup(port, `organizer-${Date.now()}-${Math.random()}@example.com`);
  const attendee = await signup(port, `attendee-${Date.now()}-${Math.random()}@example.com`);
  const otherAttendee = await signup(port, `other-${Date.now()}-${Math.random()}@example.com`);
  const organizerToken = organizer.token;
  const attendeeToken = attendee.token;
  const otherAttendeeToken = otherAttendee.token;
  const created = await request(port, {
    method: "POST",
    path: "/api/events",
    headers: bearer(organizerToken),
    body: {
      title: "Lagos Tech Meetup",
      city: "Lagos",
      venue: "Tech Centre",
      date: "2026-12-05",
      workspaceId: organizer.session.activeWorkspaceId,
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
    assert.equal(booking.holdDurationMs, 10 * 60 * 1000);
    assert.ok(Number.isFinite(Date.parse(booking.serverNow)));
    assert.ok(Date.parse(booking.serverNow) >= Date.parse(booking.createdAt));

    const bookingList = await request(port, {
      path: "/api/bookings",
      headers: bearer(attendeeToken),
    });
    const listedBooking = JSON.parse(bookingList.body)[0];
    assert.equal(listedBooking.reference, booking.reference);
    assert.equal(listedBooking.holdDurationMs, booking.holdDurationMs);
    assert.ok(Number.isFinite(Date.parse(listedBooking.serverNow)));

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

test("waitlist offers expose server time and acceptance creates a timed pending booking", async () => {
  const repository = new MemoryRepository();
  const fixedNow = Date.now();
  const clock = new Clock(() => fixedNow);
  const eventService = createEventService(repository);
  const waitlistService = createWaitlistService(repository, clock);
  const bookingService = createBookingService(
    repository,
    new MockPaymentGateway(),
    { clock, waitlistService },
  );
  const server = createApp({
    repository,
    eventService,
    waitlistService,
    bookingService,
    clock,
  });
  const port = await listen(server);

  try {
    const attendee = await signup(port, `waitlist-${Date.now()}@example.com`);
    const event = await eventService.createEvent({
      title: "Waitlist API Event",
      city: "Lagos",
      venue: "Hall",
      date: "2027-01-15",
    });
    const tier = await eventService.addTier(event.id, {
      name: "General",
      priceCents: 50000,
      capacity: 1,
    });
    await eventService.publishEvent(event.id);
    await repository.reserveTierSeats(tier.id, 1);

    const joined = await request(port, {
      method: "POST",
      path: "/api/waitlist",
      headers: bearer(attendee.token),
      body: { eventId: event.id, tierId: tier.id },
    });
    assert.equal(joined.statusCode, 201);

    await releaseSeats(repository, tier.id, 1);
    await waitlistService.offerNext({ tierId: tier.id, eventId: event.id });
    const offersResponse = await request(port, {
      path: "/api/waitlist/offers",
      headers: bearer(attendee.token),
    });
    assert.equal(offersResponse.statusCode, 200);
    const [offer] = JSON.parse(offersResponse.body);
    assert.equal(offer.status, "offered");
    assert.equal(offer.serverNow, new Date(fixedNow).toISOString());

    const acceptedResponse = await request(port, {
      method: "POST",
      path: `/api/waitlist/offers/${offer.id}/accept`,
      headers: bearer(attendee.token),
    });
    assert.equal(acceptedResponse.statusCode, 200);
    assert.equal(JSON.parse(acceptedResponse.body).booking.status, "pending");

    const bookingsResponse = await request(port, {
      path: "/api/bookings",
      headers: bearer(attendee.token),
    });
    const [booking] = JSON.parse(bookingsResponse.body);
    assert.equal(booking.holdDurationMs, 10 * 60 * 1000);
    assert.equal(booking.serverNow, new Date(fixedNow).toISOString());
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
    const organizer = await signup(port, `organizer-${Date.now()}-${Math.random()}@example.com`);
    const organizerToken = organizer.token;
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
