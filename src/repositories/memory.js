export class MemoryRepository {
  constructor() {
    this.events = new Map();
    this.tiers = new Map();
    this.bookings = new Map();
    this.users = new Map();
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
    this.bookings.set(booking.reference, structuredClone(booking));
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

  async clear() {
    this.events.clear();
    this.tiers.clear();
    this.bookings.clear();
    this.users.clear();
  }
}

export function createMemoryRepository() {
  return new MemoryRepository();
}

export default MemoryRepository;
