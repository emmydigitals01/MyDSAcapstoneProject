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
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(user.id, user.name ?? user.email, user.email, user.passwordHash, user.role);
    return this.getUser(user.id);
  }

  async getUser(userId) {
    const row = this.database
      .prepare(
        `SELECT id, name, email, password_hash, role FROM users WHERE id = ?`,
      )
      .get(userId);
    return row ? this.#mapUser(row) : null;
  }

  async getUserByEmail(email) {
    const row = this.database
      .prepare(
        `SELECT id, name, email, password_hash, role FROM users WHERE lower(email) = lower(?)`,
      )
      .get(email);
    return row ? this.#mapUser(row) : null;
  }

  async createEvent(event) {
    this.database
      .prepare(
        `INSERT INTO events (id, title, city, venue, date, published, organizer_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.id,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.published ? 1 : 0,
        event.organizerId ?? event.ownerId ?? null,
      );
    return this.getEvent(event.id);
  }

  async getEvent(eventId) {
    const row = this.database
      .prepare(
        `SELECT id, title, city, venue, date, published, organizer_id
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
        `SELECT id, title, city, venue, date, published, organizer_id
         FROM events ORDER BY rowid`,
      )
      .all()
      .map((row) => this.#mapEvent(row));
  }

  async updateEvent(event) {
    const result = this.database
      .prepare(
        `UPDATE events
         SET title = ?, city = ?, venue = ?, date = ?, published = ?, organizer_id = ?
         WHERE id = ?`,
      )
      .run(
        event.title,
        event.city,
        event.venue,
        event.date,
        event.published ? 1 : 0,
        event.organizerId ?? event.ownerId ?? null,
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
          (id, reference, event_id, tier_id, user_id, quantity, total_cents, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
      );
    return this.getBooking(booking.reference);
  }

  async getBooking(reference) {
    const row = this.database
      .prepare(
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status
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
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status
         FROM bookings ORDER BY rowid`,
      )
      .all()
      .map((row) => this.#mapBooking(row));
  }

  async listBookingsByUser(userId) {
    return this.database
      .prepare(
        `SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status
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
             total_cents = ?, status = ?
         WHERE reference = ?`,
      )
      .run(
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.status,
        booking.reference,
      );
    return Number(result.changes) === 0
      ? null
      : this.getBooking(booking.reference);
  }

  async clear() {
    this.database.exec("DELETE FROM bookings; DELETE FROM ticket_tiers; DELETE FROM events; DELETE FROM users;");
  }

  #mapUser(row) {
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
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
    };
  }
}

export function createSQLiteRepository(database) {
  return new SQLiteRepository(database);
}

export default SQLiteRepository;
