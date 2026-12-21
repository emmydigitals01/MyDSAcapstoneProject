export class MemoryRepository {
  constructor() {
    this.events = new Map();
    this.tiers = new Map();
    this.bookings = new Map();
    this.users = new Map();
    this.workspaces = new Map();
    this.memberships = new Map();
    this.sessions = new Map();
    this.invites = new Map();
    this.auditLogs = [];
    this.waitlistEntries = new Map();
    this.waitlistOffers = new Map();
  }

  async createUser(user) {
    this.users.set(user.id, structuredClone(user));
    return this.getUser(user.id);
  }

  async getUser(userId) {
    const user = this.users.get(userId);
    return user ? structuredClone(user) : null;
  }

  async getUserByEmail(email) {
    for (const user of this.users.values()) {
      if (user.email?.toLowerCase() === email.toLowerCase()) return structuredClone(user);
    }
    return null;
  }

  async getUserByUsername(username) {
    for (const user of this.users.values()) {
      if (user.username?.toLowerCase() === username.toLowerCase()) {
        return structuredClone(user);
      }
    }
    return null;
  }

  async setUserStatus(userId, accountStatus, now) {
    const user = this.users.get(userId);
    if (!user || !["active", "suspended", "closed"].includes(accountStatus)) {
      return null;
    }
    user.accountStatus = accountStatus;
    if (accountStatus !== "active") {
      for (const session of this.sessions.values()) {
        if (session.userId === userId && !session.revokedAt) {
          session.revokedAt = now;
        }
      }
    }
    return structuredClone(user);
  }

  async createAccount({ user, workspace, ownerMembership, session, invite }) {
    const duplicate = [...this.users.values()].some((candidate) =>
      candidate.email?.toLowerCase() === user.email.toLowerCase() ||
      candidate.username?.toLowerCase() === user.username.toLowerCase(),
    );
    if (duplicate) return null;

    let pendingInvite = null;
    if (invite) {
      pendingInvite = [...this.invites.values()].find(
        (candidate) => candidate.tokenHash === invite.tokenHash,
      );
      if (
        !pendingInvite ||
        pendingInvite.status !== "pending" ||
        Date.parse(pendingInvite.expiresAt) <= Date.parse(invite.now) ||
        (pendingInvite.membershipExpiresAt &&
          Date.parse(pendingInvite.membershipExpiresAt) <= Date.parse(invite.now)) ||
        pendingInvite.email !== user.email
      ) return null;
    }

    this.users.set(user.id, structuredClone(user));
    this.workspaces.set(workspace.id, structuredClone(workspace));
    this.memberships.set(ownerMembership.id, structuredClone(ownerMembership));
    this.sessions.set(session.id, structuredClone(session));
    this.auditLogs.push({
      id: `audit-${user.id}`,
      actorUserId: user.id,
      targetUserId: user.id,
      workspaceId: workspace.id,
      action: "account.created",
      createdAt: user.createdAt,
    });

    if (pendingInvite && invite) {
      const membership = {
        id: invite.membershipId,
        workspaceId: pendingInvite.workspaceId,
        eventId: pendingInvite.eventId,
        userId: user.id,
        role: pendingInvite.role,
        status: "active",
        expiresAt: pendingInvite.membershipExpiresAt,
        createdBy: pendingInvite.createdBy,
        createdAt: invite.now,
        revokedAt: null,
      };
      this.memberships.set(membership.id, membership);
      pendingInvite.status = "accepted";
      pendingInvite.acceptedBy = user.id;
      pendingInvite.acceptedAt = invite.now;
      this.invites.set(pendingInvite.id, pendingInvite);
      this.auditLogs.push({
        id: `audit-invite-${pendingInvite.id}`,
        actorUserId: user.id,
        targetUserId: user.id,
        targetEmail: user.email,
        workspaceId: pendingInvite.workspaceId,
        eventId: pendingInvite.eventId,
        action: "invite.accepted",
        createdAt: invite.now,
      });
    }
    return {
      user: structuredClone(user),
      workspace: structuredClone(workspace),
      membership: structuredClone(ownerMembership),
      session: structuredClone(session),
    };
  }

  async createSession(session) {
    this.sessions.set(session.id, structuredClone(session));
    return structuredClone(session);
  }

  async getSession(sessionId) {
    const session = this.sessions.get(sessionId);
    return session ? structuredClone(session) : null;
  }

  async setSessionContext(sessionId, userId, workspaceId, eventId, now) {
    const session = this.sessions.get(sessionId);
    if (
      !session ||
      session.userId !== userId ||
      session.revokedAt ||
      Date.parse(session.expiresAt) <= Date.parse(now)
    ) return null;
    session.activeWorkspaceId = workspaceId;
    session.activeEventId = eventId;
    return structuredClone(session);
  }

  async revokeSession(sessionId, userId, now) {
    const session = this.sessions.get(sessionId);
    if (!session || session.userId !== userId || session.revokedAt) return false;
    session.revokedAt = now;
    return true;
  }

  async revokeSessionsForScope(workspaceId, eventId, now) {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (
        session.activeWorkspaceId === workspaceId &&
        (eventId === null || session.activeEventId === eventId) &&
        !session.revokedAt
      ) {
        session.revokedAt = now;
        count += 1;
      }
    }
    return count;
  }

  async getWorkspace(workspaceId) {
    const workspace = this.workspaces.get(workspaceId);
    return workspace ? structuredClone(workspace) : null;
  }

  async listMembershipsForUser(userId) {
    return [...this.memberships.values()]
      .filter((membership) => membership.userId === userId)
      .map((membership) => structuredClone(membership));
  }

  async listActiveMemberships(userId, workspaceId, eventId, now) {
    return [...this.memberships.values()]
      .filter((membership) =>
        membership.userId === userId &&
        membership.workspaceId === workspaceId &&
        membership.status === "active" &&
        (!membership.expiresAt || Date.parse(membership.expiresAt) > Date.parse(now)) &&
        (membership.eventId === null || membership.eventId === eventId),
      )
      .map((membership) => structuredClone(membership));
  }

  async listWorkspaceMembers(workspaceId) {
    return [...this.memberships.values()]
      .filter((membership) => membership.workspaceId === workspaceId)
      .map((membership) => ({
        ...structuredClone(membership),
        user: (() => {
          const user = this.users.get(membership.userId);
          return user
            ? { id: user.id, username: user.username, email: user.email }
            : null;
        })(),
      }));
  }

  async createInvite(invite, audit) {
    this.invites.set(invite.id, structuredClone(invite));
    this.auditLogs.push(structuredClone(audit));
    return structuredClone(invite);
  }

  async getInviteByTokenHash(tokenHash) {
    for (const invite of this.invites.values()) {
      if (invite.tokenHash === tokenHash) return structuredClone(invite);
    }
    return null;
  }

  async getInvite(inviteId) {
    const invite = this.invites.get(inviteId);
    return invite ? structuredClone(invite) : null;
  }

  async listInvites(workspaceId) {
    return [...this.invites.values()]
      .filter((invite) => invite.workspaceId === workspaceId)
      .map(({ tokenHash, ...invite }) => structuredClone(invite));
  }

  async acceptInvite({ tokenHash, userId, email, membershipId, now }) {
    const invite = [...this.invites.values()].find(
      (candidate) => candidate.tokenHash === tokenHash,
    );
    const user = this.users.get(userId);
    if (
      !invite ||
      !user ||
      user.accountStatus !== "active" ||
      invite.status !== "pending" ||
      Date.parse(invite.expiresAt) <= Date.parse(now) ||
      (invite.membershipExpiresAt &&
        Date.parse(invite.membershipExpiresAt) <= Date.parse(now)) ||
      invite.email !== email
    ) return null;

    const duplicate = [...this.memberships.values()].some((membership) =>
      membership.workspaceId === invite.workspaceId &&
      membership.userId === userId &&
      membership.eventId === invite.eventId,
    );
    if (duplicate) return null;

    this.memberships.set(membershipId, {
      id: membershipId,
      workspaceId: invite.workspaceId,
      eventId: invite.eventId,
      userId,
      role: invite.role,
      status: "active",
      expiresAt: invite.membershipExpiresAt ?? null,
      createdBy: invite.createdBy,
      createdAt: now,
      revokedAt: null,
    });
    invite.status = "accepted";
    invite.acceptedBy = userId;
    invite.acceptedAt = now;
    this.invites.set(invite.id, invite);
    this.auditLogs.push({
      id: `audit-invite-${invite.id}`,
      actorUserId: userId,
      targetUserId: userId,
      targetEmail: email,
      workspaceId: invite.workspaceId,
      eventId: invite.eventId,
      action: "invite.accepted",
      createdAt: now,
    });
    return {
      id: invite.id,
      workspaceId: invite.workspaceId,
      eventId: invite.eventId,
      role: invite.role,
      status: invite.status,
    };
  }

  async revokeInvite(inviteId, actorUserId, now) {
    const invite = this.invites.get(inviteId);
    if (!invite || invite.status !== "pending") return null;
    invite.status = "revoked";
    invite.revokedAt = now;
    this.invites.set(invite.id, invite);
    this.auditLogs.push({
      id: `audit-revoke-invite-${invite.id}`,
      actorUserId,
      targetEmail: invite.email,
      workspaceId: invite.workspaceId,
      eventId: invite.eventId,
      action: "invite.revoked",
      createdAt: now,
    });
    return structuredClone(invite);
  }

  async revokeMembership(membershipId, actorUserId, now) {
    const membership = this.memberships.get(membershipId);
    if (!membership || membership.status !== "active" || membership.role === "owner") {
      return null;
    }
    membership.status = "revoked";
    membership.revokedAt = now;
    this.memberships.set(membershipId, membership);
    await this.revokeSessionsForScope(
      membership.workspaceId,
      membership.eventId,
      now,
    );
    this.auditLogs.push({
      id: `audit-revoke-membership-${membership.id}`,
      actorUserId,
      targetUserId: membership.userId,
      workspaceId: membership.workspaceId,
      eventId: membership.eventId,
      action: "membership.revoked",
      createdAt: now,
    });
    return structuredClone(membership);
  }

  async appendAuditLog(entry) {
    this.auditLogs.push(structuredClone(entry));
    return structuredClone(entry);
  }

  async createEvent(event) {
    this.events.set(event.id, structuredClone(event));
    return this.getEvent(event.id);
  }

  async getEvent(eventId) {
    const event = this.events.get(eventId);
    return event ? structuredClone(event) : null;
  }

  async findEventById(eventId) {
    return this.getEvent(eventId);
  }

  async listEvents() {
    return [...this.events.values()].map((event) => structuredClone(event));
  }

  async updateEvent(event) {
    if (!this.events.has(event.id)) return null;
    this.events.set(event.id, structuredClone(event));
    return this.getEvent(event.id);
  }

  async createTier(tier) {
    this.tiers.set(tier.id, structuredClone(tier));
    return this.getTier(tier.id);
  }

  async getTier(tierId) {
    const tier = this.tiers.get(tierId);
    return tier ? structuredClone(tier) : null;
  }

  async findTierById(tierId) {
    return this.getTier(tierId);
  }

  async listTiersByEvent(eventId) {
    return [...this.tiers.values()]
      .filter((tier) => tier.eventId === eventId)
      .map((tier) => structuredClone(tier));
  }

  async updateTier(tier) {
    if (!this.tiers.has(tier.id)) return null;
    this.tiers.set(tier.id, structuredClone(tier));
    return this.getTier(tier.id);
  }

  async reserveTierSeats(tierId, quantity) {
    const tier = this.tiers.get(tierId);
    if (!tier || quantity > tier.seatsLeft) return 0;

    const updatedTier = structuredClone(tier);
    updatedTier.seatsLeft -= quantity;
    updatedTier.sold = (updatedTier.sold ?? tier.capacity - tier.seatsLeft) + quantity;
    this.tiers.set(tierId, updatedTier);
    return 1;
  }

  async createBooking(booking) {
    this.bookings.set(
      booking.reference,
      structuredClone({
        createdAt: booking.createdAt ?? new Date().toISOString(),
        ...booking,
      }),
    );
    return this.getBooking(booking.reference);
  }

  async getBooking(reference) {
    const booking = this.bookings.get(reference);
    return booking ? structuredClone(booking) : null;
  }

  async getBookingByReference(reference) {
    return this.getBooking(reference);
  }

  async findBookingByReference(reference) {
    return this.getBooking(reference);
  }

  async listBookings() {
    return [...this.bookings.values()].map((booking) => structuredClone(booking));
  }

  async listBookingsByUser(userId) {
    return [...this.bookings.values()]
      .filter((booking) => booking.userId === userId)
      .map((booking) => structuredClone(booking));
  }

  async updateBooking(booking) {
    if (!this.bookings.has(booking.reference)) return null;
    this.bookings.set(booking.reference, structuredClone(booking));
    return this.getBooking(booking.reference);
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const booking = this.bookings.get(reference);
    if (!booking || booking.status !== expectedStatus) return null;
    const updated = structuredClone(booking);
    updated.status = nextStatus;
    this.bookings.set(reference, updated);
    return structuredClone(updated);
  }

  async checkInBooking(reference, eventId, staffId, checkedInAt) {
    const booking = this.bookings.get(reference);
    if (
      !booking ||
      booking.status !== "paid" ||
      booking.eventId !== eventId
    ) return null;
    const updated = structuredClone(booking);
    updated.status = "checked_in";
    updated.checkedInAt = checkedInAt;
    updated.checkedInBy = staffId;
    this.bookings.set(reference, updated);
    return structuredClone(updated);
  }

  async releaseTierSeats(tierId, quantity) {
    const tier = this.tiers.get(tierId);
    if (!tier || !Number.isInteger(quantity) || quantity < 1) return 0;
    const updated = structuredClone(tier);
    if (quantity > updated.sold) return 0;
    updated.sold -= quantity;
    updated.seatsLeft = updated.capacity - updated.sold;
    this.tiers.set(tierId, updated);
    return quantity;
  }

  async listWaitlistEntries(tierId) {
    return [...this.waitlistEntries.values()]
      .filter((entry) => entry.tierId === tierId)
      .sort((a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt))
      .map((entry) => structuredClone(entry));
  }

  async addWaitlistEntry(entry) {
    const existing = [...this.waitlistEntries.values()].find(
      (item) => item.tierId === entry.tierId && item.userId === entry.userId,
    );
    if (existing) return null;
    const saved = structuredClone({
      joinedAt: entry.joinedAt ?? new Date().toISOString(),
      ...entry,
    });
    this.waitlistEntries.set(saved.id, saved);
    return structuredClone(saved);
  }

  async removeWaitlistEntry(entryId) {
    return this.waitlistEntries.delete(entryId);
  }

  async createWaitlistOffer(offer) {
    const saved = structuredClone(offer);
    this.waitlistOffers.set(saved.id, saved);
    return structuredClone(saved);
  }

  async getWaitlistOffer(offerId) {
    const offer = this.waitlistOffers.get(offerId);
    return offer ? structuredClone(offer) : null;
  }

  async listWaitlistOffersForUser(userId) {
    return [...this.waitlistOffers.values()]
      .filter((offer) => offer.userId === userId)
      .map((offer) => structuredClone(offer));
  }

  async updateWaitlistOffer(offer) {
    if (!this.waitlistOffers.has(offer.id)) return null;
    this.waitlistOffers.set(offer.id, structuredClone(offer));
    return this.getWaitlistOffer(offer.id);
  }

  async clear() {
    this.events.clear();
    this.tiers.clear();
    this.bookings.clear();
    this.users.clear();
    this.workspaces.clear();
    this.memberships.clear();
    this.sessions.clear();
    this.invites.clear();
    this.auditLogs.length = 0;
    this.waitlistEntries.clear();
    this.waitlistOffers.clear();
  }
}

export function createMemoryRepository() {
  return new MemoryRepository();
}

export default MemoryRepository;
