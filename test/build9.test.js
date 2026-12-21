import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createApp } from "../src/http/app.js";
import { createRateLimiter } from "../src/lib/rateLimit.js";
import {
  signTicketToken,
  verifyTicketToken,
} from "../src/lib/ticketToken.js";
import { createCheckinService } from "../src/services/checkinService.js";
import { createEventService } from "../src/services/eventService.js";
import { createAuthService } from "../src/services/authService.js";
import { MemoryRepository } from "../src/repositories/memory.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";
import { openDatabase } from "../src/db/connection.js";

const TICKET_SECRET = "ticket-test-secret-that-is-long-enough-123";

async function createBooking(repository, status = "paid", context = {}) {
  const events = createEventService(repository);
  const event = await events.createEvent({
    title: "Check-in Event",
    city: "Lagos",
    venue: "Hall",
    date: "2027-01-10",
    organizerId: context.organizerId,
    workspaceId: context.workspaceId,
  });
  const tier = await events.addTier(event.id, {
    name: "General",
    priceCents: 500,
    capacity: 1,
  });
  await events.publishEvent(event.id);
  await repository.reserveTierSeats(tier.id, 1);
  const booking = await repository.createBooking({
    id: "booking-id",
    reference: "TICKET123",
    eventId: event.id,
    tierId: tier.id,
    userId: context.userId ?? "attendee-id",
    quantity: 1,
    totalCents: 500,
    status,
  });
  return { booking, event, tier };
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  server.closeAllConnections?.();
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
      headers: { Connection: "close", ...options.headers },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let body = text;
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body,
        });
      });
    });
    req.once("error", reject);
    if (options.body !== undefined) req.write(JSON.stringify(options.body));
    req.end();
  });
}

function bearer(token) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

test("ticket HMAC signs only the booking reference and issue time", () => {
  const token = signTicketToken(
    { bookingReference: "TICKET123", issuedAt: 1_800_000_000 },
    { secret: TICKET_SECRET },
  );
  const [encodedPayload] = token.split(".");
  assert.deepEqual(
    JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")),
    { bookingReference: "TICKET123", issuedAt: 1_800_000_000 },
  );
  assert.deepEqual(verifyTicketToken(token, { secret: TICKET_SECRET }), {
    bookingReference: "TICKET123",
    issuedAt: 1_800_000_000,
  });
  const [payload, signature] = token.split(".");
  const editedSignature = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  assert.equal(verifyTicketToken(`${payload}.${editedSignature}`, { secret: TICKET_SECRET }), null);
  assert.throws(
    () => signTicketToken(
      { bookingReference: "TICKET123", issuedAt: 1, email: "private@example.com" },
      { secret: TICKET_SECRET },
    ),
    TypeError,
  );
  const loginSecret = process.env.TOKEN_SECRET;
  process.env.TOKEN_SECRET = TICKET_SECRET;
  try {
    assert.throws(
      () => signTicketToken(
        { bookingReference: "TICKET123", issuedAt: 1_800_000_000 },
        { secret: TICKET_SECRET },
      ),
      /differ from TOKEN_SECRET/,
    );
  } finally {
    if (loginSecret === undefined) delete process.env.TOKEN_SECRET;
    else process.env.TOKEN_SECRET = loginSecret;
  }
});

test("check-in admits a paid ticket once and reports the first use time on duplicates", async () => {
  const repository = new MemoryRepository();
  const { booking, event } = await createBooking(repository);
  const clock = { now: () => Date.parse("2027-01-09T10:00:00.000Z") };
  const service = createCheckinService(repository, {
    secret: TICKET_SECRET,
    clock,
  });
  const code = await service.issueTicketCode(booking.reference, booking.userId);

  const admitted = await service.checkIn({
    code,
    eventId: event.id,
    staffId: "staff-1",
  });
  assert.equal(admitted.status, "checked_in");
  assert.equal(admitted.checkedInAt, "2027-01-09T10:00:00.000Z");
  await assert.rejects(
    service.checkIn({ code, eventId: event.id, staffId: "staff-2" }),
    (error) =>
      error.code === "DUPLICATE" &&
      error.details.checkedInAt === "2027-01-09T10:00:00.000Z",
  );
});

test("the short booking ID admits the same paid ticket", async () => {
  const repository = new MemoryRepository();
  const { booking, event } = await createBooking(repository);
  const clock = { now: () => Date.parse("2027-01-09T11:00:00.000Z") };
  const service = createCheckinService(repository, {
    secret: TICKET_SECRET,
    clock,
  });

  const admitted = await service.checkIn({
    code: booking.reference.toLowerCase(),
    eventId: event.id,
    staffId: "staff-short-id",
  });
  assert.equal(admitted.reference, booking.reference);
  assert.equal(admitted.shortId, booking.reference);
  assert.equal(admitted.status, "checked_in");
});

test("forged, cancelled, and wrong-event ticket codes are rejected", async () => {
  const repository = new MemoryRepository();
  const { booking, event } = await createBooking(repository, "cancelled");
  const service = createCheckinService(repository, { secret: TICKET_SECRET });
  const cancelledCode = signTicketToken(
    { bookingReference: booking.reference, issuedAt: 1_800_000_000 },
    { secret: TICKET_SECRET },
  );
  const [payload, signature] = cancelledCode.split(".");
  const forgedCode = `${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;

  await assert.rejects(
    service.checkIn({
      code: forgedCode,
      eventId: event.id,
      staffId: "staff",
    }),
    (error) => error.code === "INVALID",
  );
  await assert.rejects(
    service.checkIn({ code: cancelledCode, eventId: event.id, staffId: "staff" }),
    (error) => error.code === "INVALID",
  );

  const paidRepository = new MemoryRepository();
  const paid = await createBooking(paidRepository);
  const paidService = createCheckinService(paidRepository, { secret: TICKET_SECRET });
  const code = await paidService.issueTicketCode(paid.booking.reference, paid.booking.userId);
  await assert.rejects(
    paidService.checkIn({ code, eventId: "another-event", staffId: "staff" }),
    (error) => error.code === "WRONG_EVENT",
  );
});

test("SQLite atomically admits exactly one of two simultaneous scans", async () => {
  const database = openDatabase(":memory:");
  const repository = new SQLiteRepository(database);
  try {
    const { booking, event } = await createBooking(repository);
    const service = createCheckinService(repository, { secret: TICKET_SECRET });
    const code = await service.issueTicketCode(booking.reference, booking.userId);
    const attempts = await Promise.all([
      service.checkIn({ code, eventId: event.id, staffId: "staff-A" }).then(
        (value) => ({ success: true, value }),
        (error) => ({ success: false, error }),
      ),
      service.checkIn({ code, eventId: event.id, staffId: "staff-B" }).then(
        (value) => ({ success: true, value }),
        (error) => ({ success: false, error }),
      ),
    ]);

    assert.equal(attempts.filter((attempt) => attempt.success).length, 1);
    const rejected = attempts.find((attempt) => !attempt.success);
    assert.equal(rejected.error.code, "DUPLICATE");
    assert.ok(rejected.error.details.checkedInAt);
    assert.equal((await repository.getBooking(booking.reference)).status, "checked_in");
  } finally {
    database.close();
  }
});

test("check-in route enforces staff role, generates ticket QR, and sends security headers", async () => {
  const repository = new MemoryRepository();
  const authService = createAuthService(repository);
  const owner = await authService.signup({
    username: "event-owner",
    email: "owner@example.com",
    password: "password1",
  });
  const attendee = await authService.signup({
    username: "ticket-holder",
    email: "attendee@example.com",
    password: "password1",
  });
  const { booking, event } = await createBooking(repository, "paid", {
    organizerId: owner.user.id,
    workspaceId: owner.session.activeWorkspaceId,
    userId: attendee.user.id,
  });
  const server = createApp({
    repository,
    authService,
    ticketTokenSecret: TICKET_SECRET,
  });
  const port = await listen(server);
  try {
    const denied = await request(port, {
      method: "POST",
      path: "/api/checkin",
      headers: bearer(attendee.token),
      body: { code: "not-a-ticket", eventId: event.id },
    });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body.error.code, "FORBIDDEN");

    const qr = await request(port, {
      path: `/api/bookings/${booking.reference}/ticket-qr`,
      headers: { Authorization: `Bearer ${attendee.token}` },
    });
    assert.equal(qr.statusCode, 200);
    assert.match(qr.body.dataUrl, /^data:image\/png;base64,/);

    const ownerActor = await authService.authenticateToken(owner.token);
    const invitation = await authService.createInvitation(ownerActor, {
      workspaceId: owner.session.activeWorkspaceId,
      scope: "event",
      eventId: event.id,
      email: "gate-staff@example.com",
      role: "staff",
    });
    const staff = await authService.signup({
      username: "gate-staff",
      email: "gate-staff@example.com",
      password: "password1",
      inviteToken: invitation.token,
    });
    const switched = await request(port, {
      method: "POST",
      path: "/api/auth/context",
      headers: bearer(staff.token),
      body: {
        workspaceId: owner.session.activeWorkspaceId,
        eventId: event.id,
      },
    });
    assert.equal(switched.statusCode, 200);
    const code = await createCheckinService(repository, {
      secret: TICKET_SECRET,
    }).issueTicketCode(booking.reference, booking.userId);
    const admitted = await request(port, {
      method: "POST",
      path: "/api/checkin",
      headers: bearer(staff.token),
      body: { code, eventId: event.id },
    });
    assert.equal(admitted.statusCode, 200);
    assert.equal(admitted.body.status, "checked_in");
    const duplicate = await request(port, {
      method: "POST",
      path: "/api/checkin",
      headers: bearer(staff.token),
      body: { code, eventId: event.id },
    });
    assert.equal(duplicate.statusCode, 409);
    assert.equal(duplicate.body.error.code, "DUPLICATE");
    assert.ok(duplicate.body.error.details.checkedInAt);

    const ownerRoster = await request(port, {
      path: `/api/events/${event.id}/attendees`,
      headers: bearer(owner.token),
    });
    assert.equal(ownerRoster.statusCode, 200);
    const [record] = ownerRoster.body;
    assert.equal(record.reference, booking.reference);
    assert.equal(record.shortId, booking.reference);
    assert.equal(record.attendee.email, "attendee@example.com");
    assert.equal(record.attendee.username, "ticket-holder");
    assert.equal(record.status, "checked_in");

    const staffRoster = await request(port, {
      path: `/api/events/${event.id}/attendees`,
      headers: bearer(staff.token),
    });
    assert.equal(staffRoster.statusCode, 403);

    const health = await request(port, { path: "/health" });
    assert.match(health.headers["content-security-policy"], /script-src 'self'/);
    assert.equal(health.headers["x-content-type-options"], "nosniff");
    assert.equal(health.headers["referrer-policy"], "strict-origin-when-cross-origin");
    assert.equal(
      (await request(port, { path: "/checkin.html" })).statusCode,
      200,
    );
  } finally {
    await close(server);
  }
});

test("login and check-in HTTP routes apply separate per-IP limits", async () => {
  const repository = new MemoryRepository();
  const authService = createAuthService(repository);
  const attendee = await authService.signup({
    username: "rate-user",
    email: "rate-user@example.com",
    password: "password1",
  });
  const server = createApp({
    repository,
    authService,
    rateLimits: {
      login: { maxRequests: 1, windowMs: 60_000 },
      checkin: { maxRequests: 1, windowMs: 60_000 },
    },
    ticketTokenSecret: TICKET_SECRET,
  });
  const port = await listen(server);
  try {
    const loginAttempt = () => request(port, {
      method: "POST",
      path: "/api/auth/login",
      headers: { "Content-Type": "application/json" },
      body: {},
    });
    assert.equal((await loginAttempt()).statusCode, 401);
    assert.equal((await loginAttempt()).statusCode, 429);

    const scanAttempt = () => request(port, {
      method: "POST",
      path: "/api/checkin",
      headers: bearer(attendee.token),
      body: { code: "invalid", eventId: "event-id" },
    });
    assert.equal((await scanAttempt()).statusCode, 404);
    const limited = await scanAttempt();
    assert.equal(limited.statusCode, 429);
    assert.equal(limited.body.error.code, "RATE_LIMITED");
  } finally {
    await close(server);
  }
});

test("rate limits are scoped by action and IP and reset at the window boundary", () => {
  let now = 100;
  const limiter = createRateLimiter({
    now: () => now,
    limits: {
      login: { maxRequests: 2, windowMs: 1000 },
      checkin: { maxRequests: 1, windowMs: 1000 },
    },
  });
  assert.equal(limiter.consume("login", "192.0.2.1").allowed, true);
  assert.equal(limiter.consume("login", "192.0.2.1").allowed, true);
  assert.equal(limiter.consume("login", "192.0.2.1").allowed, false);
  assert.equal(limiter.consume("checkin", "192.0.2.1").allowed, true);
  assert.equal(limiter.consume("login", "192.0.2.2").allowed, true);
  now += 1000;
  assert.equal(limiter.consume("login", "192.0.2.1").allowed, true);
});
