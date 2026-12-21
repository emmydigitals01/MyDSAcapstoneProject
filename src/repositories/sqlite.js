export class SQLiteRepository {
  constructor(database) {
    if (!database || typeof database.prepare !== "function") {
      throw new TypeError("A node:sqlite DatabaseSync connection is required");
    }
    this.database = database;
  }

  async createUser(user) {
    this.database
      .prepare(
        `INSERT INTO users
          (id, name, username, email, password_hash, role, account_status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.name ?? user.username ?? user.email,
        user.username ?? null,
        user.email ?? null,
        user.passwordHash ?? null,
        user.role ?? null,
        user.accountStatus ?? "active",
      );
    return this.getUser(user.id);
  }

  async getUser(userId) {
    const row = this.database
      .prepare(
        `SELECT id, name, username, email, password_hash, role, account_status
         FROM users WHERE id = ?`,
      )
      .get(userId);
    return row ? this.#mapUser(row) : null;
  }

  async getUserByEmail(email) {
    const row = this.database
      .prepare(
        `SELECT id, name, username, email, password_hash, role, account_status
         FROM users WHERE lower(email) = lower(?)`,
      )
      .get(email);
    return row ? this.#mapUser(row) : null;
  }

  async getUserByUsername(username) {
    const row = this.database
      .prepare(
        `SELECT id, name, username, email, password_hash, role, account_status
         FROM users WHERE lower(username) = lower(?)`,
      )
      .get(username);
    return row ? this.#mapUser(row) : null;
  }

  async setUserStatus(userId, accountStatus, now) {
    if (!["active", "suspended", "closed"].includes(accountStatus)) return null;
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = this.database
        .prepare(`UPDATE users SET account_status = ? WHERE id = ?`)
        .run(accountStatus, userId);
      if (Number(result.changes) !== 1) {
        this.database.exec("ROLLBACK");
        return null;
      }
      if (accountStatus !== "active") {
        this.database
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE user_id = ? AND revoked_at IS NULL`,
          )
          .run(now, userId);
      }
      this.database.exec("COMMIT");
      return this.getUser(userId);
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async createAccount({ user, workspace, ownerMembership, session, invite }) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const duplicate = this.database
        .prepare(
          `SELECT 1 FROM users
           WHERE lower(email) = lower(?) OR lower(username) = lower(?)`,
        )
        .get(user.email, user.username);
      if (duplicate) {
        this.database.exec("ROLLBACK");
        return null;
      }

      let invitation = null;
      if (invite) {
        invitation = this.database
          .prepare(
            `SELECT id, workspace_id, event_id, email, role, status, expires_at,
                    membership_expires_at, created_by
             FROM workspace_invites
             WHERE token_hash = ? AND status = 'pending'
               AND expires_at > ?
               AND (membership_expires_at IS NULL OR membership_expires_at > ?)
               AND lower(email) = lower(?)`,
          )
          .get(invite.tokenHash, invite.now, invite.now, user.email);
        if (!invitation) {
          this.database.exec("ROLLBACK");
          return null;
        }
      }

      this.database
        .prepare(
          `INSERT INTO users
            (id, name, username, email, password_hash, role, account_status, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, 'active', ?)`,
        )
        .run(
          user.id,
          user.name,
          user.username,
          user.email,
          user.passwordHash,
          user.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO workspaces (id, name, owner_user_id, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(workspace.id, workspace.name, workspace.ownerUserId, workspace.createdAt);
      this.database
        .prepare(
          `INSERT INTO workspace_memberships
            (id, workspace_id, user_id, event_id, role, status, created_by, created_at)
           VALUES (?, ?, ?, NULL, 'owner', 'active', ?, ?)`,
        )
        .run(
          ownerMembership.id,
          ownerMembership.workspaceId,
          ownerMembership.userId,
          ownerMembership.createdBy,
          ownerMembership.createdAt,
        );
      this.#insertSession(session);
      this.#insertAudit({
        id: `audit-${user.id}`,
        actorUserId: user.id,
        targetUserId: user.id,
        workspaceId: workspace.id,
        action: "account.created",
        createdAt: user.createdAt,
      });

      if (invitation) {
        const updated = this.database
          .prepare(
            `UPDATE workspace_invites
             SET status = 'accepted', accepted_by = ?, accepted_at = ?
             WHERE id = ? AND status = 'pending' AND expires_at > ?
               AND (membership_expires_at IS NULL OR membership_expires_at > ?)
               AND lower(email) = lower(?)`,
          )
          .run(
            user.id,
            invite.now,
            invitation.id,
            invite.now,
            invite.now,
            user.email,
          );
        if (Number(updated.changes) !== 1) {
          this.database.exec("ROLLBACK");
          return null;
        }
        this.database
          .prepare(
            `INSERT INTO workspace_memberships
              (id, workspace_id, user_id, event_id, role, status, expires_at,
               created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
          )
          .run(
            invite.membershipId,
            invitation.workspace_id,
            user.id,
            invitation.event_id,
            invitation.role,
            invitation.membership_expires_at,
            invitation.created_by,
            invite.now,
          );
        this.#insertAudit({
          id: `audit-invite-${invitation.id}`,
          actorUserId: user.id,
          targetUserId: user.id,
          targetEmail: user.email,
          workspaceId: invitation.workspace_id,
          eventId: invitation.event_id,
          action: "invite.accepted",
          createdAt: invite.now,
        });
      }

      this.database.exec("COMMIT");
      return {
        user: await this.getUser(user.id),
        workspace: await this.getWorkspace(workspace.id),
        membership: structuredClone(ownerMembership),
        session: structuredClone(session),
      };
    } catch (error) {
      this.database.exec("ROLLBACK");
      if (/UNIQUE constraint failed/.test(String(error.message))) return null;
      throw error;
    }
  }

  async createSession(session) {
    this.#insertSession(session);
    return structuredClone(session);
  }

  async getSession(sessionId) {
    const row = this.database
      .prepare(
        `SELECT id, user_id, active_workspace_id, active_event_id,
                created_at, expires_at, revoked_at
         FROM auth_sessions WHERE id = ?`,
      )
      .get(sessionId);
    return row ? this.#mapSession(row) : null;
  }

  async setSessionContext(sessionId, userId, workspaceId, eventId, now) {
    const result = this.database
      .prepare(
        `UPDATE auth_sessions
         SET active_workspace_id = ?, active_event_id = ?
         WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?`,
      )
      .run(workspaceId, eventId, sessionId, userId, now);
    return Number(result.changes) === 1 ? this.getSession(sessionId) : null;
  }

  async revokeSession(sessionId, userId, now) {
    const result = this.database
      .prepare(
        `UPDATE auth_sessions SET revoked_at = ?
         WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
      )
      .run(now, sessionId, userId);
    return Number(result.changes) === 1;
  }

  async revokeSessionsForScope(workspaceId, eventId, now) {
    const result = eventId === null
      ? this.database
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE active_workspace_id = ? AND revoked_at IS NULL`,
          )
          .run(now, workspaceId)
      : this.database
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE active_workspace_id = ? AND active_event_id = ?
               AND revoked_at IS NULL`,
          )
          .run(now, workspaceId, eventId);
    return Number(result.changes);
  }

  async getWorkspace(workspaceId) {
    const row = this.database
      .prepare(
        `SELECT id, name, owner_user_id, created_at FROM workspaces WHERE id = ?`,
      )
      .get(workspaceId);
    return row
      ? {
          id: row.id,
          name: row.name,
          ownerUserId: row.owner_user_id,
          createdAt: row.created_at,
        }
      : null;
  }

  async listMembershipsForUser(userId) {
    return this.database
      .prepare(
        `SELECT id, workspace_id, user_id, event_id, role, status, expires_at,
                created_by, created_at, revoked_at
         FROM workspace_memberships WHERE user_id = ?`,
      )
      .all(userId)
      .map((row) => this.#mapMembership(row));
  }

  async listActiveMemberships(userId, workspaceId, eventId, now) {
    return this.database
      .prepare(
        `SELECT id, workspace_id, user_id, event_id, role, status, expires_at,
                created_by, created_at, revoked_at
         FROM workspace_memberships
         WHERE user_id = ? AND workspace_id = ? AND status = 'active'
           AND (expires_at IS NULL OR expires_at > ?)
           AND (event_id IS NULL OR event_id = ?)`,
      )
      .all(userId, workspaceId, now, eventId)
      .map((row) => this.#mapMembership(row));
  }

  async listWorkspaceMembers(workspaceId) {
    return this.database
      .prepare(
        `SELECT m.id, m.workspace_id, m.user_id, m.event_id, m.role, m.status,
                m.expires_at, m.created_by, m.created_at, m.revoked_at,
                u.username, u.email
         FROM workspace_memberships m
         JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = ? ORDER BY m.created_at, m.id`,
      )
      .all(workspaceId)
      .map((row) => ({
        ...this.#mapMembership(row),
        user: { id: row.user_id, username: row.username, email: row.email },
      }));
  }

  async createInvite(invite, audit) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      this.database
        .prepare(
          `INSERT INTO workspace_invites
            (id, workspace_id, event_id, email, role, token_hash, status,
             expires_at, membership_expires_at, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          invite.id,
          invite.workspaceId,
          invite.eventId,
          invite.email,
          invite.role,
          invite.tokenHash,
          invite.status,
          invite.expiresAt,
          invite.membershipExpiresAt,
          invite.createdBy,
          invite.createdAt,
        );
      this.#insertAudit(audit);
      this.database.exec("COMMIT");
      return structuredClone(invite);
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async getInviteByTokenHash(tokenHash) {
    const row = this.database
      .prepare(
        `SELECT id, workspace_id, event_id, email, role, status, expires_at,
                membership_expires_at, created_by, created_at, accepted_by,
                accepted_at, revoked_at
         FROM workspace_invites WHERE token_hash = ?`,
      )
      .get(tokenHash);
    return row ? this.#mapInvite(row) : null;
  }

  async getInvite(inviteId) {
    const row = this.database
      .prepare(
        `SELECT id, workspace_id, event_id, email, role, status, expires_at,
                membership_expires_at, created_by, created_at, accepted_by,
                accepted_at, revoked_at
         FROM workspace_invites WHERE id = ?`,
      )
      .get(inviteId);
    return row ? this.#mapInvite(row) : null;
  }

  async listInvites(workspaceId) {
    return this.database
      .prepare(
        `SELECT id, workspace_id, event_id, email, role, status, expires_at,
                membership_expires_at, created_by, created_at, accepted_by,
                accepted_at, revoked_at
         FROM workspace_invites WHERE workspace_id = ? ORDER BY created_at`,
      )
      .all(workspaceId)
      .map((row) => this.#mapInvite(row));
  }

  async acceptInvite({ tokenHash, userId, email, membershipId, now }) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const invite = this.database
        .prepare(
          `SELECT id, workspace_id, event_id, email, role, status, expires_at,
                  membership_expires_at, created_by
           FROM workspace_invites
           WHERE token_hash = ? AND status = 'pending'
             AND expires_at > ?
             AND (membership_expires_at IS NULL OR membership_expires_at > ?)
             AND lower(email) = lower(?)`,
        )
        .get(tokenHash, now, now, email);
      const user = this.database
        .prepare(`SELECT account_status FROM users WHERE id = ?`)
        .get(userId);
      if (!invite || !user || user.account_status !== "active") {
        this.database.exec("ROLLBACK");
        return null;
      }
      const updated = this.database
        .prepare(
          `UPDATE workspace_invites
           SET status = 'accepted', accepted_by = ?, accepted_at = ?
           WHERE id = ? AND status = 'pending' AND expires_at > ?
             AND (membership_expires_at IS NULL OR membership_expires_at > ?)`,
        )
        .run(userId, now, invite.id, now, now);
      if (Number(updated.changes) !== 1) {
        this.database.exec("ROLLBACK");
        return null;
      }
      this.database
        .prepare(
          `INSERT INTO workspace_memberships
            (id, workspace_id, user_id, event_id, role, status, expires_at,
             created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        )
        .run(
          membershipId,
          invite.workspace_id,
          userId,
          invite.event_id,
          invite.role,
          invite.membership_expires_at,
          invite.created_by,
          now,
        );
      this.#insertAudit({
        id: `audit-invite-${invite.id}`,
        actorUserId: userId,
        targetUserId: userId,
        targetEmail: email,
        workspaceId: invite.workspace_id,
        eventId: invite.event_id,
        action: "invite.accepted",
        createdAt: now,
      });
      this.database.exec("COMMIT");
      return {
        id: invite.id,
        workspaceId: invite.workspace_id,
        eventId: invite.event_id,
        role: invite.role,
        status: "accepted",
      };
    } catch (error) {
      this.database.exec("ROLLBACK");
      if (/UNIQUE constraint failed/.test(String(error.message))) return null;
      throw error;
    }
  }

  async revokeInvite(inviteId, actorUserId, now) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const invite = await this.getInvite(inviteId);
      if (!invite || invite.status !== "pending") {
        this.database.exec("ROLLBACK");
        return null;
      }
      const result = this.database
        .prepare(
          `UPDATE workspace_invites SET status = 'revoked', revoked_at = ?
           WHERE id = ? AND status = 'pending'`,
        )
        .run(now, inviteId);
      if (Number(result.changes) !== 1) {
        this.database.exec("ROLLBACK");
        return null;
      }
      this.#insertAudit({
        id: `audit-revoke-invite-${invite.id}`,
        actorUserId,
        targetEmail: invite.email,
        workspaceId: invite.workspaceId,
        eventId: invite.eventId,
        action: "invite.revoked",
        createdAt: now,
      });
      this.database.exec("COMMIT");
      return { ...invite, status: "revoked", revokedAt: now };
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async revokeMembership(membershipId, actorUserId, now) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const row = this.database
        .prepare(
          `SELECT id, workspace_id, user_id, event_id, role, status, expires_at,
                  created_by, created_at, revoked_at
           FROM workspace_memberships WHERE id = ?`,
        )
        .get(membershipId);
      const membership = row ? this.#mapMembership(row) : null;
      if (!membership || membership.status !== "active" || membership.role === "owner") {
        this.database.exec("ROLLBACK");
        return null;
      }
      const result = this.database
        .prepare(
          `UPDATE workspace_memberships SET status = 'revoked', revoked_at = ?
           WHERE id = ? AND status = 'active' AND role != 'owner'`,
        )
        .run(now, membershipId);
      if (Number(result.changes) !== 1) {
        this.database.exec("ROLLBACK");
        return null;
      }
      if (membership.eventId === null) {
        this.database
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE active_workspace_id = ? AND revoked_at IS NULL`,
          )
          .run(now, membership.workspaceId);
      } else {
        this.database
          .prepare(
            `UPDATE auth_sessions SET revoked_at = ?
             WHERE active_workspace_id = ? AND active_event_id = ?
               AND revoked_at IS NULL`,
          )
          .run(now, membership.workspaceId, membership.eventId);
      }
      this.#insertAudit({
        id: `audit-revoke-membership-${membership.id}`,
        actorUserId,
        targetUserId: membership.userId,
        workspaceId: membership.workspaceId,
        eventId: membership.eventId,
        action: "membership.revoked",
        createdAt: now,
      });
      this.database.exec("COMMIT");
      return { ...membership, status: "revoked", revokedAt: now };
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async appendAuditLog(entry) {
    this.#insertAudit(entry);
    return structuredClone(entry);
  }

  async createEvent(event) {
    this.database
      .prepare(
        `INSERT INTO events
          (id, title, city, venue, date, published, organizer_id, workspace_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.published ? 1 : 0,
        event.organizerId ?? event.ownerId ?? null,
        event.workspaceId ?? null,
      );
    return this.getEvent(event.id);
  }

  async getEvent(eventId) {
    const row = this.database
      .prepare(
        `SELECT id, title, city, venue, date, published, organizer_id, workspace_id
         FROM events WHERE id = ?`,
      )
      .get(eventId);
    return row ? this.#mapEvent(row) : null;
  }

  async findEventById(eventId) {
    return this.getEvent(eventId);
  }

  async listEvents() {
    return this.database
      .prepare(
        `SELECT id, title, city, venue, date, published, organizer_id, workspace_id
         FROM events ORDER BY rowid`,
      )
      .all()
      .map((row) => this.#mapEvent(row));
  }

  async updateEvent(event) {
    const result = this.database
      .prepare(
        `UPDATE events
         SET title = ?, city = ?, venue = ?, date = ?, published = ?,
             organizer_id = ?, workspace_id = ?
         WHERE id = ?`,
      )
      .run(
        event.title,
        event.city,
        event.venue,
        event.date,
        event.published ? 1 : 0,
        event.organizerId ?? event.ownerId ?? null,
        event.workspaceId ?? null,
        event.id,
      );
    return Number(result.changes) === 0 ? null : this.getEvent(event.id);
  }

  async createTier(tier) {
    this.database
      .prepare(
        `INSERT INTO ticket_tiers
          (id, event_id, name, price_cents, capacity, sold)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        tier.id,
        tier.eventId,
        tier.name,
        tier.priceCents,
        tier.capacity,
        tier.capacity - tier.seatsLeft,
      );
    return this.getTier(tier.id);
  }

  async getTier(tierId) {
    const row = this.database
      .prepare(
        `SELECT id, event_id, name, price_cents, capacity, sold
         FROM ticket_tiers WHERE id = ?`,
      )
      .get(tierId);
    return row ? this.#mapTier(row) : null;
  }

  async findTierById(tierId) {
    return this.getTier(tierId);
  }

  async listTiersByEvent(eventId) {
    return this.database
      .prepare(
        `SELECT id, event_id, name, price_cents, capacity, sold
         FROM ticket_tiers WHERE event_id = ? ORDER BY rowid`,
      )
      .all(eventId)
      .map((row) => this.#mapTier(row));
  }

  async updateTier(tier) {
    const sold = tier.capacity - tier.seatsLeft;
    const result = this.database
      .prepare(
        `UPDATE ticket_tiers
         SET name = ?, price_cents = ?, capacity = ?, sold = ?
         WHERE id = ?`,
      )
      .run(tier.name, tier.priceCents, tier.capacity, sold, tier.id);
    return Number(result.changes) === 0 ? null : this.getTier(tier.id);
  }

  async reserveTierSeats(tierId, quantity) {
    const result = this.database
      .prepare(
        `UPDATE ticket_tiers
         SET sold = sold + ?
         WHERE id = ? AND sold + ? <= capacity`,
      )
      .run(quantity, tierId, quantity);
    return Number(result.changes);
  }

  async createBooking(booking) {
    this.database
      .prepare(
        `INSERT INTO users (id, name)
         VALUES (?, ?)
         ON CONFLICT(id) DO NOTHING`,
      )
      .run(booking.userId, booking.userId);

    this.database
      .prepare(
        `INSERT INTO bookings
          (id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, cancellation_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.status,
        booking.createdAt ?? new Date().toISOString(),
        booking.cancellationReason ?? null,
      );
    return this.getBooking(booking.reference);
  }

  async getBooking(reference) {
    const row = this.database
      .prepare(
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, cancellation_reason, checked_in_at, checked_in_by
         FROM bookings WHERE reference = ?`,
      )
      .get(reference);
    return row ? this.#mapBooking(row) : null;
  }

  async getBookingByReference(reference) {
    return this.getBooking(reference);
  }

  async findBookingByReference(reference) {
    return this.getBooking(reference);
  }

  async listBookings() {
    return this.database
      .prepare(
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, cancellation_reason, checked_in_at, checked_in_by
         FROM bookings ORDER BY rowid`,
      )
      .all()
      .map((row) => this.#mapBooking(row));
  }

  async listBookingsByUser(userId) {
    return this.database
      .prepare(
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status, created_at, cancellation_reason, checked_in_at, checked_in_by
         FROM bookings WHERE user_id = ? ORDER BY rowid`,
      )
      .all(userId)
      .map((row) => this.#mapBooking(row));
  }

  async updateBooking(booking) {
    const result = this.database
      .prepare(
        `UPDATE bookings
         SET event_id = ?, tier_id = ?, user_id = ?, quantity = ?,
             total_cents = ?, status = ?, cancellation_reason = ?
         WHERE reference = ?`,
      )
      .run(
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.status,
        booking.cancellationReason ?? null,
        booking.reference,
      );
    return Number(result.changes) === 0
      ? null
      : this.getBooking(booking.reference);
  }

  async compareAndSetBookingStatus(reference, expectedStatus, nextStatus) {
    const result = this.database
      .prepare(
        `UPDATE bookings SET status = ? WHERE reference = ? AND status = ?`,
      )
      .run(nextStatus, reference, expectedStatus);
    return Number(result.changes) === 1 ? this.getBooking(reference) : null;
  }

  async checkInBooking(reference, eventId, staffId, checkedInAt) {
    const result = this.database
      .prepare(
        `UPDATE bookings
         SET status = 'checked_in', checked_in_at = ?, checked_in_by = ?
         WHERE reference = ? AND status = 'paid' AND event_id = ?`,
      )
      .run(checkedInAt, staffId, reference, eventId);
    return Number(result.changes) === 1 ? this.getBooking(reference) : null;
  }

  async releaseTierSeats(tierId, quantity) {
    const result = this.database
      .prepare(
        `UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?`,
      )
      .run(quantity, tierId, quantity);
    return Number(result.changes);
  }

  async listWaitlistEntries(tierId) {
    return this.database
      .prepare(
        `SELECT id, tier_id, event_id, user_id, joined_at
         FROM waitlist_entries WHERE tier_id = ? ORDER BY joined_at, rowid`,
      )
      .all(tierId)
      .map((row) => ({
        id: row.id,
        tierId: row.tier_id,
        eventId: row.event_id,
        userId: row.user_id,
        joinedAt: row.joined_at,
      }));
  }

  async addWaitlistEntry(entry) {
    try {
      this.database
        .prepare(
          `INSERT INTO waitlist_entries
            (id, tier_id, event_id, user_id, joined_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          entry.id,
          entry.tierId,
          entry.eventId,
          entry.userId,
          entry.joinedAt ?? new Date().toISOString(),
        );
      const row = this.database
        .prepare(
          `SELECT id, tier_id, event_id, user_id, joined_at
           FROM waitlist_entries WHERE id = ?`,
        )
        .get(entry.id);
      return {
        id: row.id,
        tierId: row.tier_id,
        eventId: row.event_id,
        userId: row.user_id,
        joinedAt: row.joined_at,
      };
    } catch (error) {
      if (/UNIQUE constraint failed/.test(String(error.message))) return null;
      throw error;
    }
  }

  async removeWaitlistEntry(entryId) {
    const result = this.database
      .prepare(`DELETE FROM waitlist_entries WHERE id = ?`)
      .run(entryId);
    return Number(result.changes) === 1;
  }

  async createWaitlistOffer(offer) {
    this.database
      .prepare(
        `INSERT INTO waitlist_offers
          (id, tier_id, event_id, entry_id, user_id, quantity, status, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        offer.id,
        offer.tierId,
        offer.eventId,
        offer.entryId,
        offer.userId,
        offer.quantity,
        offer.status,
        offer.expiresAt,
        offer.createdAt,
      );
    return this.getWaitlistOffer(offer.id);
  }

  async getWaitlistOffer(offerId) {
    const row = this.database
      .prepare(
        `SELECT id, tier_id, event_id, entry_id, user_id, quantity,
                status, expires_at, created_at
         FROM waitlist_offers WHERE id = ?`,
      )
      .get(offerId);
    return row ? this.#mapWaitlistOffer(row) : null;
  }

  async listWaitlistOffersForUser(userId) {
    return this.database
      .prepare(
        `SELECT id, tier_id, event_id, entry_id, user_id, quantity,
                status, expires_at, created_at
         FROM waitlist_offers WHERE user_id = ? ORDER BY created_at`,
      )
      .all(userId)
      .map((row) => this.#mapWaitlistOffer(row));
  }

  async updateWaitlistOffer(offer) {
    const result = this.database
      .prepare(
        `UPDATE waitlist_offers SET status = ?, expires_at = ? WHERE id = ?`,
      )
      .run(offer.status, offer.expiresAt, offer.id);
    return Number(result.changes) === 1 ? this.getWaitlistOffer(offer.id) : null;
  }

  async clear() {
    this.database.exec(
      `DELETE FROM audit_logs;
       DELETE FROM auth_sessions;
       DELETE FROM workspace_invites;
       DELETE FROM workspace_memberships;
       DELETE FROM waitlist_offers;
       DELETE FROM waitlist_entries;
       DELETE FROM bookings;
       DELETE FROM ticket_tiers;
       DELETE FROM events;
       DELETE FROM workspaces;
       DELETE FROM users;`,
    );
  }

  #insertSession(session) {
    this.database
      .prepare(
        `INSERT INTO auth_sessions
          (id, user_id, active_workspace_id, active_event_id, created_at,
           expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        session.id,
        session.userId,
        session.activeWorkspaceId ?? null,
        session.activeEventId ?? null,
        session.createdAt,
        session.expiresAt,
        session.revokedAt ?? null,
      );
  }

  #insertAudit(entry) {
    this.database
      .prepare(
        `INSERT INTO audit_logs
          (id, actor_user_id, target_user_id, target_email, workspace_id,
           event_id, action, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.actorUserId ?? null,
        entry.targetUserId ?? null,
        entry.targetEmail ?? null,
        entry.workspaceId ?? null,
        entry.eventId ?? null,
        entry.action,
        entry.createdAt,
      );
  }

  #mapUser(row) {
    return {
      id: row.id,
      name: row.name,
      username: row.username,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      accountStatus: row.account_status,
    };
  }

  #mapSession(row) {
    return {
      id: row.id,
      userId: row.user_id,
      activeWorkspaceId: row.active_workspace_id,
      activeEventId: row.active_event_id,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
    };
  }

  #mapMembership(row) {
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      userId: row.user_id,
      eventId: row.event_id,
      role: row.role,
      status: row.status,
      expiresAt: row.expires_at,
      createdBy: row.created_by,
      createdAt: row.created_at,
      revokedAt: row.revoked_at,
    };
  }

  #mapInvite(row) {
    return {
      id: row.id,
      workspaceId: row.workspace_id,
      eventId: row.event_id,
      email: row.email,
      role: row.role,
      status: row.status,
      expiresAt: row.expires_at,
      membershipExpiresAt: row.membership_expires_at,
      createdBy: row.created_by,
      createdAt: row.created_at,
      acceptedBy: row.accepted_by,
      acceptedAt: row.accepted_at,
      revokedAt: row.revoked_at,
    };
  }

  #mapEvent(row) {
    return {
      id: row.id,
      title: row.title,
      city: row.city,
      venue: row.venue,
      date: row.date,
      published: row.published === 1,
      organizerId: row.organizer_id,
      ownerId: row.organizer_id,
      workspaceId: row.workspace_id,
    };
  }

  #mapTier(row) {
    return {
      id: row.id,
      eventId: row.event_id,
      name: row.name,
      priceCents: row.price_cents,
      capacity: row.capacity,
      sold: row.sold,
      seatsLeft: row.capacity - row.sold,
    };
  }

  #mapBooking(row) {
    return {
      id: row.id,
      reference: row.reference,
      eventId: row.event_id,
      tierId: row.tier_id,
      userId: row.user_id,
      quantity: row.quantity,
      totalCents: row.total_cents,
      status: row.status,
      createdAt: row.created_at ?? null,
      cancellationReason: row.cancellation_reason ?? null,
      checkedInAt: row.checked_in_at ?? null,
      checkedInBy: row.checked_in_by ?? null,
    };
  }

  #mapWaitlistOffer(row) {
    return {
      id: row.id,
      tierId: row.tier_id,
      eventId: row.event_id,
      entryId: row.entry_id,
      userId: row.user_id,
      quantity: row.quantity,
      status: row.status,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    };
  }
}

export function createSQLiteRepository(database) {
  return new SQLiteRepository(database);
}

export default SQLiteRepository;
