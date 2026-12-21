import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { openDatabase } from "../src/db/connection.js";
import { MemoryRepository } from "../src/repositories/memory.js";
import { SQLiteRepository } from "../src/repositories/sqlite.js";
import { createApp } from "../src/http/app.js";
import { createAuthService } from "../src/services/authService.js";

const TICKET_SECRET = "membership-tests-ticket-secret-long-enough-123";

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
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({
          statusCode: res.statusCode,
          body: text ? JSON.parse(text) : null,
        });
      });
    });
    req.once("error", reject);
    if (options.body !== undefined) req.write(JSON.stringify(options.body));
    req.end();
  });
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

async function signup(port, username, email, extra = {}) {
  return request(port, {
    method: "POST",
    path: "/api/auth/signup",
    body: { username, email, password: "password-1", ...extra },
  });
}

async function createOwnerAndEvent(port, username = "workspace-owner") {
  const account = await signup(
    port,
    username,
    `${username}@example.com`,
  );
  assert.equal(account.statusCode, 201);
  const event = await request(port, {
    method: "POST",
    path: "/api/events",
    headers: bearer(account.body.token),
    body: {
      title: "Scoped Event",
      city: "Lagos",
      venue: "Hall",
      date: "2027-01-10",
      workspaceId: account.body.session.activeWorkspaceId,
    },
  });
  assert.equal(event.statusCode, 201);
  return { account: account.body, event: event.body };
}

test("organizer API lists drafts and publishes workspace events", async () => {
  const repository = new MemoryRepository();
  const server = createApp({
    repository,
    ticketTokenSecret: TICKET_SECRET,
  });
  const port = await listen(server);
  try {
    const owner = await signup(port, "organizer-owner", "organizer-owner@example.com");
    assert.equal(owner.statusCode, 201);
    const workspaceId = owner.body.session.activeWorkspaceId;

    const created = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: bearer(owner.body.token),
      body: {
        workspaceId,
        title: "Organizer Draft",
        city: "Abuja",
        venue: "Convention Hall",
        date: "2027-02-20",
      },
    });
    assert.equal(created.statusCode, 201);

    const draftList = await request(port, {
      path: `/api/workspaces/${workspaceId}/events`,
      headers: bearer(owner.body.token),
    });
    assert.equal(draftList.statusCode, 200);
    assert.equal(draftList.body.length, 1);
    assert.equal(draftList.body[0].published, false);
    assert.deepEqual(draftList.body[0].tiers, []);

    const tier = await request(port, {
      method: "POST",
      path: `/api/events/${created.body.id}/tiers`,
      headers: bearer(owner.body.token),
      body: { name: "General", priceCents: 5000, capacity: 25 },
    });
    assert.equal(tier.statusCode, 201);

    const published = await request(port, {
      method: "POST",
      path: `/api/events/${created.body.id}/publish`,
      headers: bearer(owner.body.token),
    });
    assert.equal(published.statusCode, 200);
    assert.equal(published.body.published, true);

    const publicSearch = await request(port, {
      path: `/api/events?q=Organizer%20Draft`,
    });
    assert.equal(publicSearch.statusCode, 200);
    assert.equal(publicSearch.body.length, 1);

    const unpublish = await request(port, {
      method: "POST",
      path: `/api/events/${created.body.id}/unpublish`,
      headers: bearer(owner.body.token),
    });
    assert.equal(unpublish.statusCode, 200);
    assert.equal(unpublish.body.published, false);

    const otherAccount = await signup(port, "plain-attendee", "plain-attendee@example.com");
    assert.equal(otherAccount.statusCode, 201);
    const denied = await request(port, {
      path: `/api/workspaces/${workspaceId}/events`,
      headers: bearer(otherAccount.body.token),
    });
    assert.equal(denied.statusCode, 403);
  } finally {
    await close(server);
  }
});

test("signup creates one active owner account and rejects client-assigned roles", async () => {
  const repository = new MemoryRepository();
  const server = createApp({
    repository,
    ticketTokenSecret: TICKET_SECRET,
  });
  const port = await listen(server);
  try {
    const attemptedRole = await signup(port, "forged-role", "role@example.com", {
      role: "owner",
    });
    assert.equal(attemptedRole.statusCode, 400);

    const registered = await signup(port, "single-account", "account@example.com");
    assert.equal(registered.statusCode, 201);
    assert.equal(registered.body.user.accountStatus, "active");
    assert.equal(Object.hasOwn(registered.body.user, "role"), false);
    assert.ok(registered.body.session.activeWorkspaceId);

    const payload = JSON.parse(
      Buffer.from(registered.body.token.split(".")[1], "base64url").toString("utf8"),
    );
    assert.equal(payload.sub, registered.body.user.id);
    assert.ok(payload.sid);
    assert.equal(Object.hasOwn(payload, "role"), false);
    assert.ok(payload.exp - payload.iat <= 15 * 60);

    const profile = await request(port, {
      path: "/api/auth/me",
      headers: bearer(registered.body.token),
    });
    assert.equal(profile.statusCode, 200);
    assert.equal(profile.body.workspaces[0].role, "owner");
    assert.equal(profile.body.user.email, "account@example.com");

    const logout = await request(port, {
      method: "POST",
      path: "/api/auth/logout",
      headers: bearer(registered.body.token),
    });
    assert.equal(logout.statusCode, 200);
    const revoked = await request(port, {
      path: "/api/auth/me",
      headers: bearer(registered.body.token),
    });
    assert.equal(revoked.statusCode, 401);

    const newSession = await request(port, {
      method: "POST",
      path: "/api/auth/login",
      body: { identifier: "single-account", password: "password-1" },
    });
    assert.equal(newSession.statusCode, 200);
    repository.users.get(registered.body.user.id).accountStatus = "suspended";
    const inactive = await request(port, {
      path: "/api/auth/me",
      headers: bearer(newSession.body.token),
    });
    assert.equal(inactive.statusCode, 401);
    repository.users.get(registered.body.user.id).accountStatus = "active";
    await repository.setUserStatus(
      registered.body.user.id,
      "suspended",
      new Date().toISOString(),
    );
    assert.ok(
      (await repository.getSession(newSession.body.session.id)).revokedAt,
    );
  } finally {
    await close(server);
  }
});

test("invite tokens are hashed, scoped, email-bound, and single-use", async () => {
  const repository = new MemoryRepository();
  const server = createApp({
    repository,
    ticketTokenSecret: TICKET_SECRET,
  });
  const port = await listen(server);
  try {
    const { account: owner, event } = await createOwnerAndEvent(port, "invite-owner");
    const invitationResponse = await request(port, {
      method: "POST",
      path: `/api/workspaces/${owner.session.activeWorkspaceId}/invites`,
      headers: bearer(owner.token),
      body: {
        email: "gate-staff@example.com",
        role: "staff",
        scope: "event",
        eventId: event.id,
      },
    });
    assert.equal(invitationResponse.statusCode, 201);
    const { invite, token } = invitationResponse.body;
    assert.equal(invite.status, "pending");
    assert.equal(invite.eventId, event.id);
    assert.ok(invite.expiresAt);
    assert.equal(Object.hasOwn(invite, "tokenHash"), false);
    assert.equal((await repository.listInvites(owner.session.activeWorkspaceId))[0].tokenHash, undefined);

    const invitee = await signup(port, "gate-staff", "gate-staff@example.com", {
      inviteToken: token,
    });
    assert.equal(invitee.statusCode, 201);
    const profile = await request(port, {
      path: "/api/auth/me",
      headers: bearer(invitee.body.token),
    });
    assert.ok(profile.body.workspaces.some((membership) =>
      membership.workspaceId === owner.session.activeWorkspaceId &&
      membership.eventId === event.id &&
      membership.role === "staff",
    ));

    const context = await request(port, {
      method: "POST",
      path: "/api/auth/context",
      headers: bearer(invitee.body.token),
      body: {
        workspaceId: owner.session.activeWorkspaceId,
        eventId: event.id,
      },
    });
    assert.equal(context.statusCode, 200);
    const authorizedButInvalidCode = await request(port, {
      method: "POST",
      path: "/api/checkin",
      headers: bearer(invitee.body.token),
      body: { code: "not-a-real-ticket", eventId: event.id },
    });
    assert.equal(authorizedButInvalidCode.statusCode, 400);
    assert.equal(authorizedButInvalidCode.body.error.code, "INVALID");

    const deniedByWrongEmail = await request(port, {
      method: "POST",
      path: "/api/invites/accept",
      headers: bearer(owner.token),
      body: { token },
    });
    assert.equal(deniedByWrongEmail.statusCode, 400);

    const replay = await request(port, {
      method: "POST",
      path: "/api/invites/accept",
      headers: bearer(invitee.body.token),
      body: { token },
    });
    assert.equal(replay.statusCode, 400);

    const membership = (await repository.listWorkspaceMembers(
      owner.session.activeWorkspaceId,
    )).find((item) => item.userId === invitee.body.user.id);
    const revokedMembership = await request(port, {
      method: "DELETE",
      path: `/api/workspaces/${owner.session.activeWorkspaceId}/members/${membership.id}`,
      headers: bearer(owner.token),
    });
    assert.equal(revokedMembership.statusCode, 200);
    const revokedSessionRequest = await request(port, {
      method: "POST",
      path: "/api/checkin",
      headers: bearer(invitee.body.token),
      body: { code: "not-a-real-ticket", eventId: event.id },
    });
    assert.equal(revokedSessionRequest.statusCode, 401);

    assert.ok(repository.auditLogs.some((entry) => entry.action === "invite.accepted"));
  } finally {
    await close(server);
  }
});

test("event co-organizer takes precedence over workspace staff, but cannot leave scope", async () => {
  const repository = new MemoryRepository();
  const server = createApp({ repository });
  const port = await listen(server);
  try {
    const { account: owner, event } = await createOwnerAndEvent(port, "role-owner");
    const workspaceInvite = await request(port, {
      method: "POST",
      path: `/api/workspaces/${owner.session.activeWorkspaceId}/invites`,
      headers: bearer(owner.token),
      body: {
        email: "collaborator@example.com",
        role: "staff",
        scope: "workspace",
      },
    });
    assert.equal(workspaceInvite.statusCode, 201);
    const collaborator = await signup(port, "collaborator", "collaborator@example.com", {
      inviteToken: workspaceInvite.body.token,
    });
    assert.equal(collaborator.statusCode, 201);

    const eventInvite = await request(port, {
      method: "POST",
      path: `/api/workspaces/${owner.session.activeWorkspaceId}/invites`,
      headers: bearer(owner.token),
      body: {
        email: "collaborator@example.com",
        role: "co_organizer",
        scope: "event",
        eventId: event.id,
      },
    });
    assert.equal(eventInvite.statusCode, 201);
    const accepted = await request(port, {
      method: "POST",
      path: "/api/invites/accept",
      headers: bearer(collaborator.body.token),
      body: { token: eventInvite.body.token },
    });
    assert.equal(accepted.statusCode, 200);

    const switched = await request(port, {
      method: "POST",
      path: "/api/auth/context",
      headers: bearer(collaborator.body.token),
      body: {
        workspaceId: owner.session.activeWorkspaceId,
        eventId: event.id,
      },
    });
    assert.equal(switched.statusCode, 200);

    const tier = await request(port, {
      method: "POST",
      path: `/api/events/${event.id}/tiers`,
      headers: bearer(collaborator.body.token),
      body: { name: "Staffed", priceCents: 500, capacity: 5 },
    });
    assert.equal(tier.statusCode, 201);

    const outOfScope = await request(port, {
      method: "POST",
      path: "/api/events",
      headers: bearer(collaborator.body.token),
      body: {
        title: "Outside scope",
        city: "Lagos",
        venue: "Hall",
        date: "2027-01-11",
        workspaceId: owner.session.activeWorkspaceId,
      },
    });
    assert.equal(outOfScope.statusCode, 403);
  } finally {
    await close(server);
  }
});

test("SQLite invitation acceptance is atomic for an existing, email-matched account", async () => {
  const database = openDatabase(":memory:");
  const repository = new SQLiteRepository(database);
  const authService = createAuthService(repository);
  try {
    const owner = await authService.signup({
      username: "sqlite-owner",
      email: "sqlite-owner@example.com",
      password: "password-1",
    });
    const invitee = await authService.signup({
      username: "sqlite-invitee",
      email: "sqlite-invitee@example.com",
      password: "password-1",
    });
    const ownerActor = await authService.authenticateToken(owner.token);
    const invitation = await authService.createInvitation(ownerActor, {
      workspaceId: owner.session.activeWorkspaceId,
      scope: "workspace",
      role: "staff",
      email: "sqlite-invitee@example.com",
    });
    const inviteeActor = await authService.authenticateToken(invitee.token);
    const results = await Promise.allSettled([
      authService.acceptInvitation(inviteeActor, invitation.token),
      authService.acceptInvitation(inviteeActor, invitation.token),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const activeMemberships = await authService.getWorkspaceContext(invitee.user.id);
    assert.ok(activeMemberships.some((membership) =>
      membership.workspaceId === owner.session.activeWorkspaceId &&
      membership.role === "staff",
    ));
    const inviteRows = await repository.listInvites(owner.session.activeWorkspaceId);
    assert.equal(inviteRows[0].status, "accepted");
    assert.equal(Object.hasOwn(inviteRows[0], "tokenHash"), false);
  } finally {
    database.close();
  }
});

test("event memberships stop authorizing access after their expiry", async () => {
  const repository = new MemoryRepository();
  let current = new Date();
  const authService = createAuthService(repository, {
    clock: { now: () => current },
  });
  const owner = await authService.signup({
    username: "expiry-owner",
    email: "expiry-owner@example.com",
    password: "password-1",
  });
  const event = await repository.createEvent({
    id: "expiry-event",
    title: "Temporary staff",
    city: "Lagos",
    venue: "Hall",
    date: "2027-01-10",
    published: false,
    organizerId: owner.user.id,
    workspaceId: owner.session.activeWorkspaceId,
  });
  const ownerActor = await authService.authenticateToken(owner.token);
  const expiry = new Date(current.getTime() + 30_000).toISOString();
  const invitation = await authService.createInvitation(ownerActor, {
    workspaceId: owner.session.activeWorkspaceId,
    scope: "event",
    eventId: event.id,
    role: "staff",
    email: "temporary-staff@example.com",
    membershipExpiresAt: expiry,
  });
  const staff = await authService.signup({
    username: "temporary-staff",
    email: "temporary-staff@example.com",
    password: "password-1",
    inviteToken: invitation.token,
  });
  assert.equal(
    (await authService.resolveRole(
      staff.user.id,
      owner.session.activeWorkspaceId,
      event.id,
    )).role,
    "staff",
  );
  current = new Date(current.getTime() + 31_000);
  assert.equal(
    await authService.resolveRole(
      staff.user.id,
      owner.session.activeWorkspaceId,
      event.id,
    ),
    null,
  );
});
