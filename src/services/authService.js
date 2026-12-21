import { createHash, randomBytes } from "node:crypto";
import { DomainError } from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { signToken, verifyToken } from "../lib/token.js";

const SESSION_TTL_SECONDS = 15 * 60;
const DEFAULT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_INVITE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const ROLE_WEIGHT = Object.freeze({ staff: 1, co_organizer: 2, owner: 3 });

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

function inviteTokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function safeUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    accountStatus: user.accountStatus ?? "active",
  };
}

export function createAuthService(repository, options = {}) {
  const now = () => {
    const value = options.clock?.now?.() ?? new Date();
    return value instanceof Date ? value : new Date(value);
  };

  function isoNow() {
    return now().toISOString();
  }

  function invalidCredentials() {
    return new DomainError("Username/email or password is incorrect", "INVALID_CREDENTIALS");
  }

  function makeSession(userId, workspaceId, eventId = null) {
    const createdAt = isoNow();
    const expiresAt = new Date(
      Date.parse(createdAt) + SESSION_TTL_SECONDS * 1000,
    ).toISOString();
    const session = {
      id: newId(),
      userId,
      activeWorkspaceId: workspaceId,
      activeEventId: eventId,
      createdAt,
      expiresAt,
      revokedAt: null,
    };
    const token = signToken(
      { sub: userId, sid: session.id },
      { expiresInSeconds: SESSION_TTL_SECONDS },
    );
    return { session, token };
  }

  async function createUser(input = {}) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw new DomainError("Signup input must be an object", "VALIDATION");
    }
    if (Object.hasOwn(input, "role")) {
      throw new DomainError("Roles are assigned through workspace invitations", "VALIDATION");
    }

    const username = requireText(input.username, "username").toLowerCase();
    if (!USERNAME_PATTERN.test(username)) {
      throw new DomainError(
        "username must be 3-32 characters using letters, numbers, dots, underscores or hyphens",
        "VALIDATION",
      );
    }
    if (typeof input.email !== "string" || !EMAIL_PATTERN.test(input.email.trim())) {
      throw new DomainError("Email must be valid", "VALIDATION");
    }
    if (typeof input.password !== "string" || input.password.length < 8) {
      throw new DomainError("Password must be at least 8 characters", "VALIDATION");
    }
    const email = input.email.trim().toLowerCase();
    if (await repository.getUserByEmail(email)) {
      throw new DomainError("An account with that email already exists", "EMAIL_TAKEN");
    }
    if (await repository.getUserByUsername(username)) {
      throw new DomainError("That username is already taken", "USERNAME_TAKEN");
    }

    const inviteToken = input.inviteToken;
    if (inviteToken !== undefined && (typeof inviteToken !== "string" || inviteToken.length < 32)) {
      throw new DomainError("Invitation link is invalid or expired", "INVITE_INVALID");
    }
    const at = isoNow();
    const user = {
      id: newId(),
      username,
      name: username,
      email,
      passwordHash: await hashPassword(input.password),
      accountStatus: "active",
      createdAt: at,
    };
    const workspace = {
      id: newId(),
      name: `${username}'s workspace`,
      ownerUserId: user.id,
      createdAt: at,
    };
    const ownerMembership = {
      id: newId(),
      workspaceId: workspace.id,
      userId: user.id,
      eventId: null,
      role: "owner",
      status: "active",
      expiresAt: null,
      createdBy: user.id,
      createdAt: at,
      revokedAt: null,
    };
    const { session, token } = makeSession(user.id, workspace.id);
    const invite = inviteToken
      ? {
          tokenHash: inviteTokenHash(inviteToken),
          now: at,
          membershipId: newId(),
        }
      : null;

    const account = await repository.createAccount({
      user,
      workspace,
      ownerMembership,
      session,
      invite,
    });
    if (!account) {
      if (invite) {
        throw new DomainError("Invitation is invalid, expired, or for another email", "INVITE_INVALID");
      }
      if (
        await repository.getUserByEmail(email) ||
        await repository.getUserByUsername(username)
      ) {
        throw new DomainError("Email or username is already in use", "CONFLICT");
      }
      throw new DomainError("Could not create the account", "CONFLICT");
    }

    return {
      token,
      user: safeUser(account.user),
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
        activeWorkspaceId: workspace.id,
        activeEventId: null,
      },
    };
  }

  async function openSession(user) {
    const memberships = await listAvailableMemberships(user.id);
    const workspaceMembership = memberships.find((membership) => membership.eventId === null);
    const workspaceId = workspaceMembership?.workspaceId ?? memberships[0]?.workspaceId ?? null;
    const { session, token } = makeSession(user.id, workspaceId);
    await repository.createSession(session);
    return {
      token,
      user: safeUser(user),
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
        activeWorkspaceId: workspaceId,
        activeEventId: null,
      },
    };
  }

  async function login(input = {}) {
    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      throw invalidCredentials();
    }
    const identifier = typeof input.identifier === "string"
      ? input.identifier.trim()
      : typeof input.email === "string"
        ? input.email.trim()
        : typeof input.username === "string"
          ? input.username.trim()
          : "";
    if (!identifier || typeof input.password !== "string") {
      throw invalidCredentials();
    }
    const user = identifier.includes("@")
      ? await repository.getUserByEmail(identifier.toLowerCase())
      : await repository.getUserByUsername(identifier.toLowerCase());
    if (
      !user ||
      user.accountStatus !== "active" ||
      !(await verifyPassword(input.password, user.passwordHash))
    ) {
      throw invalidCredentials();
    }
    return openSession(user);
  }

  async function authenticateToken(token) {
    const payload = verifyToken(token);
    if (
      !payload ||
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string"
    ) {
      throw new DomainError("Authentication is required", "UNAUTHENTICATED");
    }
    const [user, session] = await Promise.all([
      repository.getUser(payload.sub),
      repository.getSession(payload.sid),
    ]);
    const currentTime = isoNow();
    if (
      !user ||
      user.accountStatus !== "active" ||
      !session ||
      session.userId !== user.id ||
      session.revokedAt ||
      Date.parse(session.expiresAt) <= Date.parse(currentTime)
    ) {
      throw new DomainError("Session is no longer active", "UNAUTHENTICATED");
    }
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      sessionId: session.id,
      activeWorkspaceId: session.activeWorkspaceId,
      activeEventId: session.activeEventId,
    };
  }

  async function requireAuthenticated(req) {
    const authorization = req.headers.authorization ?? req.headers.Authorization;
    const match = typeof authorization === "string"
      ? /^Bearer\s+(.+)$/i.exec(authorization.trim())
      : null;
    if (!match) {
      throw new DomainError("Authentication is required", "UNAUTHENTICATED");
    }
    return authenticateToken(match[1]);
  }

  async function listAvailableMemberships(userId) {
    const at = isoNow();
    const memberships = await repository.listMembershipsForUser(userId);
    return memberships.filter((membership) =>
      membership.status === "active" &&
      (!membership.expiresAt || Date.parse(membership.expiresAt) > Date.parse(at)),
    );
  }

  async function getWorkspaceContext(userId) {
    const memberships = await listAvailableMemberships(userId);
    const workspaces = [];
    for (const membership of memberships) {
      const workspace = await repository.getWorkspace(membership.workspaceId);
      if (!workspace) continue;
      workspaces.push({
        ...workspace,
        workspaceId: workspace.id,
        role: membership.role,
        eventId: membership.eventId,
        membershipId: membership.id,
        expiresAt: membership.expiresAt,
      });
    }
    return workspaces;
  }

  async function getProfile(actor) {
    const user = await repository.getUser(actor.id);
    if (!user || user.accountStatus !== "active") {
      throw new DomainError("Authentication is required", "UNAUTHENTICATED");
    }
    return {
      user: safeUser(user),
      session: {
        id: actor.sessionId,
        activeWorkspaceId: actor.activeWorkspaceId,
        activeEventId: actor.activeEventId,
      },
      workspaces: await getWorkspaceContext(user.id),
    };
  }

  async function switchContext(actor, input = {}) {
    const workspaceId = requireText(input.workspaceId, "workspaceId");
    const eventId = input.eventId === undefined || input.eventId === null
      ? null
      : requireText(input.eventId, "eventId");
    if (!(await repository.getWorkspace(workspaceId))) {
      throw new DomainError("Workspace was not found", "NOT_FOUND");
    }
    const memberships = await repository.listActiveMemberships(
      actor.id,
      workspaceId,
      eventId,
      isoNow(),
    );
    if (memberships.length === 0) {
      throw new DomainError("You do not have active access to this workspace or event", "FORBIDDEN");
    }
    if (eventId) {
      const event = await repository.getEvent(eventId);
      if (!event || event.workspaceId !== workspaceId) {
        throw new DomainError("Event does not belong to this workspace", "FORBIDDEN");
      }
    }
    const updated = await repository.setSessionContext(
      actor.sessionId,
      actor.id,
      workspaceId,
      eventId,
      isoNow(),
    );
    if (!updated) {
      throw new DomainError("Session is no longer active", "UNAUTHENTICATED");
    }
    return {
      id: updated.id,
      activeWorkspaceId: updated.activeWorkspaceId,
      activeEventId: updated.activeEventId,
    };
  }

  async function logout(actor) {
    await repository.revokeSession(actor.sessionId, actor.id, isoNow());
  }

  async function resolveRole(userId, workspaceId, eventId = null) {
    const memberships = await repository.listActiveMemberships(
      userId,
      workspaceId,
      eventId,
      isoNow(),
    );
    memberships.sort(
      (a, b) => ROLE_WEIGHT[b.role] - ROLE_WEIGHT[a.role],
    );
    return memberships[0] ?? null;
  }

  async function requireWorkspaceRole(actor, workspaceId, allowedRoles) {
    if (
      actor.activeWorkspaceId !== workspaceId ||
      actor.activeEventId !== null
    ) {
      throw new DomainError("Select this workspace before continuing", "FORBIDDEN");
    }
    const membership = await resolveRole(actor.id, workspaceId);
    if (!membership || !allowedRoles.includes(membership.role)) {
      throw new DomainError("You do not have permission for this workspace", "FORBIDDEN");
    }
    return membership;
  }

  async function requireEventRole(actor, eventId, allowedRoles) {
    const event = await repository.getEvent(eventId);
    if (!event || !event.workspaceId) {
      throw new DomainError("Event does not exist in an accessible workspace", "NOT_FOUND");
    }
    if (
      actor.activeWorkspaceId !== event.workspaceId ||
      (actor.activeEventId !== null && actor.activeEventId !== eventId)
    ) {
      throw new DomainError("Select this workspace and event before continuing", "FORBIDDEN");
    }
    const membership = await resolveRole(actor.id, event.workspaceId, eventId);
    if (!membership || !allowedRoles.includes(membership.role)) {
      throw new DomainError("You do not have permission for this event", "FORBIDDEN");
    }
    if (membership.eventId !== null && actor.activeEventId !== eventId) {
      throw new DomainError("Select this event before continuing", "FORBIDDEN");
    }
    return { event, membership };
  }

  async function canManageInvites(actor, workspaceId, eventId, targetRole) {
    const membership = await resolveRole(actor.id, workspaceId, eventId);
    if (!membership) return false;
    if (membership.role === "owner") return true;
    if (membership.role !== "co_organizer" || targetRole !== "staff") return false;
    if (membership.eventId !== null && membership.eventId !== eventId) return false;
    if (eventId === null && membership.eventId !== null) return false;
    return true;
  }

  async function createInvitation(actor, input = {}) {
    const workspaceId = requireText(input.workspaceId, "workspaceId");
    if (actor.activeWorkspaceId !== workspaceId) {
      throw new DomainError("Select this workspace before inviting members", "FORBIDDEN");
    }
    const email = typeof input.email === "string"
      ? input.email.trim().toLowerCase()
      : "";
    if (!EMAIL_PATTERN.test(email)) {
      throw new DomainError("Email must be valid", "VALIDATION");
    }
    if (!["co_organizer", "staff"].includes(input.role)) {
      throw new DomainError("Invited role must be co_organizer or staff", "VALIDATION");
    }
    const eventId = input.scope === "event"
      ? requireText(input.eventId, "eventId")
      : null;
    if (
      (eventId && actor.activeEventId !== null && actor.activeEventId !== eventId) ||
      (!eventId && actor.activeEventId !== null)
    ) {
      throw new DomainError("Select the invitation scope before continuing", "FORBIDDEN");
    }
    if (!["workspace", "event"].includes(input.scope)) {
      throw new DomainError("Invite scope must be workspace or event", "VALIDATION");
    }
    if (input.scope === "workspace" && input.eventId !== undefined) {
      throw new DomainError("Workspace invites cannot include an event id", "VALIDATION");
    }
    if (eventId) {
      const event = await repository.getEvent(eventId);
      if (!event || event.workspaceId !== workspaceId) {
        throw new DomainError("Event does not belong to this workspace", "VALIDATION");
      }
    } else if (!(await repository.getWorkspace(workspaceId))) {
      throw new DomainError("Workspace was not found", "NOT_FOUND");
    }
    if (!(await canManageInvites(actor, workspaceId, eventId, input.role))) {
      throw new DomainError("You cannot invite that role into this scope", "FORBIDDEN");
    }

    const current = now();
    const expiresAt = input.expiresAt === undefined
      ? new Date(current.getTime() + DEFAULT_INVITE_TTL_MS)
      : new Date(input.expiresAt);
    if (
      !Number.isFinite(expiresAt.getTime()) ||
      expiresAt <= current ||
      expiresAt.getTime() - current.getTime() > MAX_INVITE_TTL_MS
    ) {
      throw new DomainError("Invite expiry must be within the next 30 days", "VALIDATION");
    }
    let membershipExpiresAt = null;
    if (input.membershipExpiresAt !== undefined && input.membershipExpiresAt !== null) {
      if (!eventId) {
        throw new DomainError("Only event memberships can have an expiry", "VALIDATION");
      }
      membershipExpiresAt = new Date(input.membershipExpiresAt);
      if (!Number.isFinite(membershipExpiresAt.getTime()) || membershipExpiresAt <= current) {
        throw new DomainError("Membership expiry must be in the future", "VALIDATION");
      }
      membershipExpiresAt = membershipExpiresAt.toISOString();
    }

    const rawToken = randomBytes(32).toString("base64url");
    const createdAt = current.toISOString();
    const invite = {
      id: newId(),
      workspaceId,
      eventId,
      email,
      role: input.role,
      tokenHash: inviteTokenHash(rawToken),
      status: "pending",
      expiresAt: expiresAt.toISOString(),
      membershipExpiresAt,
      createdBy: actor.id,
      createdAt,
      acceptedBy: null,
      acceptedAt: null,
      revokedAt: null,
    };
    await repository.createInvite(invite, {
      id: newId(),
      actorUserId: actor.id,
      targetEmail: email,
      workspaceId,
      eventId,
      action: "invite.created",
      createdAt,
    });
    const { tokenHash, ...safeInvite } = invite;
    return {
      invite: safeInvite,
      token: rawToken,
      acceptPath: `/invite?token=${encodeURIComponent(rawToken)}`,
    };
  }

  async function acceptInvitation(actor, token) {
    if (typeof token !== "string" || token.length < 32) {
      throw new DomainError("Invitation link is invalid or expired", "INVITE_INVALID");
    }
    const at = isoNow();
    const accepted = await repository.acceptInvite({
      tokenHash: inviteTokenHash(token),
      userId: actor.id,
      email: actor.email,
      membershipId: newId(),
      now: at,
    });
    if (!accepted) {
      throw new DomainError(
        "Invitation is invalid, expired, already used, or belongs to another email",
        "INVITE_INVALID",
      );
    }
    return accepted;
  }

  async function revokeInvitation(actor, inviteId) {
    const invite = await repository.getInvite(inviteId);
    if (!invite) throw new DomainError("Invitation was not found", "NOT_FOUND");
    if (
      actor.activeWorkspaceId !== invite.workspaceId ||
      (actor.activeEventId !== null && actor.activeEventId !== invite.eventId)
    ) {
      throw new DomainError("Select the invitation's scope before revoking it", "FORBIDDEN");
    }
    if (!(await canManageInvites(actor, invite.workspaceId, invite.eventId, invite.role))) {
      throw new DomainError("You cannot revoke this invitation", "FORBIDDEN");
    }
    const revoked = await repository.revokeInvite(inviteId, actor.id, isoNow());
    if (!revoked) {
      throw new DomainError("Invitation is no longer pending", "INVALID_STATE");
    }
    return revoked;
  }

  async function revokeWorkspaceMembership(actor, workspaceId, membershipId) {
    if (
      actor.activeWorkspaceId !== workspaceId ||
      actor.activeEventId !== null
    ) {
      throw new DomainError("Select this workspace before revoking membership", "FORBIDDEN");
    }
    const members = await repository.listWorkspaceMembers(workspaceId);
    const membership = members.find((item) => item.id === membershipId);
    if (!membership) throw new DomainError("Membership was not found", "NOT_FOUND");
    if (membership.role === "owner") {
      throw new DomainError("Workspace ownership cannot be revoked", "FORBIDDEN");
    }
    const actorMembership = await resolveRole(
      actor.id,
      workspaceId,
      membership.eventId,
    );
    const canRevoke = actorMembership?.role === "owner" ||
      (
        actorMembership?.role === "co_organizer" &&
        membership.role === "staff" &&
        (
          actorMembership.eventId === null ||
          actorMembership.eventId === membership.eventId
        )
      );
    if (!canRevoke) {
      throw new DomainError("You cannot revoke this membership", "FORBIDDEN");
    }
    const revoked = await repository.revokeMembership(
      membershipId,
      actor.id,
      isoNow(),
    );
    if (!revoked) {
      throw new DomainError("Membership is no longer active", "INVALID_STATE");
    }
    return revoked;
  }

  return {
    signup: createUser,
    login,
    authenticateToken,
    requireAuthenticated,
    getProfile,
    getWorkspaceContext,
    switchContext,
    logout,
    resolveRole,
    requireWorkspaceRole,
    requireEventRole,
    createInvitation,
    acceptInvitation,
    revokeInvitation,
    revokeWorkspaceMembership,
  };
}
