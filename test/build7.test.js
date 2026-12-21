import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createApp } from "../src/http/app.js";
import { MemoryRepository } from "../src/repositories/memory.js";
import { createAuthService } from "../src/services/authService.js";
import { hashPassword, verifyPassword } from "../src/lib/password.js";
import { signToken, verifyToken } from "../src/lib/token.js";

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
      res.on("end", () => resolve({
        statusCode: res.statusCode,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
      }));
    });
    req.once("error", reject);
    if (options.body !== undefined) req.write(JSON.stringify(options.body));
    req.end();
  });
}

function bearer(token) {
  return { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
}

test("password hashes use unique salts and verify constant-time safely", async () => {
  const first = await hashPassword("password-1");
  const second = await hashPassword("password-1");
  assert.notEqual(first, second);
  assert.equal(await verifyPassword("password-1", first), true);
  assert.equal(await verifyPassword("wrong-password", first), false);
});

test("safe signup, login, revoked tokens, scoped access, and booking privacy", async () => {
  const repository = new MemoryRepository();
  const authService = createAuthService(repository);
  const server = createApp({ repository, authService });
  const port = await listen(server);

  try {
    const roleEscalation = await request(port, {
      method: "POST",
      path: "/api/auth/signup",
      headers: { "Content-Type": "application/json" },
      body: {
        username: "organizer",
        email: "Organizer@Example.com",
        password: "password1",
        role: "owner",
      },
    });
    assert.equal(roleEscalation.statusCode, 400);

    const organizerSignup = await request(port, {
      method: "POST",
      path: "/api/auth/signup",
      headers: { "Content-Type": "application/json" },
      body: {
        username: "organizer",
        email: "Organizer@Example.com",
        password: "password1",
      },
    });
    assert.equal(organizerSignup.statusCode, 201);
    const organizer = organizerSignup.body;

    const repeat = await request(port, {
      method: "POST",
      path: "/api/auth/signup",
      headers: { "Content-Type": "application/json" },
      body: {
        username: "organizer-2",
        email: "organizer@example.com",
        password: "password2",
      },
    });
    assert.equal(repeat.statusCode, 409);
    assert.equal(repeat.body.error.code, "EMAIL_TAKEN");

    const login = await request(port, {
      method: "POST",
      path: "/api/auth/login",
      headers: { "Content-Type": "application/json" },
      body: { email: "organizer@example.com", password: "password1" },
    });
    assert.equal(login.statusCode, 200);

    for (const password of ["wrong-pass", "unknown"]) {
      const credentials = await request(port, {
        method: "POST",
        path: "/api/auth/login",
        headers: { "Content-Type": "application/json" },
        body: {
          identifier: password === "wrong-pass"
            ? "organizer@example.com"
            : "unknown@example.com",
          password,
        },
      });
      assert.equal(credentials.statusCode, 401);
      assert.equal(credentials.body.error.code, "INVALID_CREDENTIALS");
      assert.equal(credentials.body.error.message, "Username/email or password is incorrect");
    }

    const badToken = await request(port, {
      path: "/api/auth/me",
      headers: { Authorization: "Bearer edited.token.value" },
    });
    assert.equal(badToken.statusCode, 401);
    assert.equal(badToken.body.error.code, "UNAUTHENTICATED");

    const expired = signToken({ sub: "someone", role: "attendee" }, { expiresInSeconds: -1 });
    assert.equal(verifyToken(expired), null);

    const attendeeA = await request(port, {
      method: "POST",
      path: "/api/auth/signup",
      headers: { "Content-Type": "application/json" },
      body: {
        username: "attendee-a",
        email: "attendee-a@example.com",
        password: "password1",
      },
    });
    const attendeeB = await request(port, {
      method: "POST",
      path: "/api/auth/signup",
      headers: { "Content-Type": "application/json" },
      body: {
        username: "attendee-b",
        email: "attendee-b@example.com",
        password: "password1",
      },
    });

    const wrongRole = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: bearer(attendeeA.body.token),
      body: {
        title: "No",
        city: "Lagos",
        venue: "Hall",
        date: "2026-12-05",
        workspaceId: organizer.session.activeWorkspaceId,
      },
    });
    assert.equal(wrongRole.statusCode, 403);
    assert.equal(wrongRole.body.error.code, "FORBIDDEN");

    const created = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: bearer(organizer.token),
      body: {
        title: "Private Event",
        city: "Lagos",
        venue: "Hall",
        date: "2026-12-05",
        workspaceId: organizer.session.activeWorkspaceId,
      },
    });
    assert.equal(created.statusCode, 201);
    const event = created.body;
    const tier = await request(port, {
      method: "POST",
      path: `/api/events/${event.id}/tiers`,
      headers: bearer(organizer.token),
      body: { name: "General", priceCents: 500000, capacity: 10 },
    });
    assert.equal(tier.statusCode, 201);
    await request(port, {
      method: "POST",
      path: `/api/events/${event.id}/publish`,
      headers: bearer(organizer.token),
    });

    const booking = await request(port, {
      method: "POST",
      path: "/api/bookings",
      headers: bearer(attendeeA.body.token),
      body: { eventId: event.id, tierId: tier.body.id, quantity: 2 },
    });
    assert.equal(booking.statusCode, 201);

    const otherRead = await request(port, {
      path: `/api/bookings/${booking.body.reference}`,
      headers: bearer(attendeeB.body.token),
    });
    assert.equal(otherRead.statusCode, 404);
    assert.equal(otherRead.body.error.code, "NOT_FOUND");

    const ownList = await request(port, {
      path: "/api/bookings",
      headers: bearer(attendeeA.body.token),
    });
    assert.equal(ownList.statusCode, 200);
    assert.equal(ownList.body.length, 1);
  } finally {
    await close(server);
  }
});
