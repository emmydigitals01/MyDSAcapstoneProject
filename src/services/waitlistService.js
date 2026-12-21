import { DomainError } from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { newReference } from "../domain/ids.js";
import { systemClock } from "../lib/clock.js";
import { holdSeats, releaseSeats } from "./seatService.js";

const DEFAULT_OFFER_MS = 15 * 60 * 1000;

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

function currentTimestamp(clock) {
  const value = clock?.now?.();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value);
  return Date.now();
}

export async function joinWaitlist(repository, clock = systemClock, input = {}) {
  if (input === null || typeof input !== "object") {
    throw new DomainError("Waitlist input must be an object", "VALIDATION");
  }
  const eventId = requireText(input.eventId, "eventId");
  const tierId = requireText(input.tierId, "tierId");
  const userId = requireText(input.userId, "userId");
  const tier = await repository.getTier(tierId);
  if (!tier || tier.eventId !== eventId) {
    throw new DomainError(`Tier ${tierId} was not found`, "NOT_FOUND");
  }
  if (tier.seatsLeft !== 0) {
    throw new DomainError("The tier is not sold out", "NOT_SOLD_OUT");
  }

  const entries = await repository.listWaitlistEntries(tierId);
  if (entries.some((entry) => entry.userId === userId)) {
    throw new DomainError("User is already on the waitlist", "ALREADY_ON_WAITLIST");
  }
  const entry = await repository.addWaitlistEntry({
    id: newId(),
    eventId,
    tierId,
    userId,
    joinedAt: new Date(currentTimestamp(clock)).toISOString(),
  });
  if (!entry) {
    throw new DomainError("User is already on the waitlist", "ALREADY_ON_WAITLIST");
  }
  return entry;
}

export async function offerNextWaitlistPerson(
  repository,
  clock = systemClock,
  { tierId, eventId, offerMs = DEFAULT_OFFER_MS, quantity = 1 } = {},
) {
  tierId = requireText(tierId, "tierId");
  const tier = await repository.getTier(tierId);
  if (!tier) throw new DomainError(`Tier ${tierId} was not found`, "NOT_FOUND");
  eventId = eventId ?? tier.eventId;

  const entries = await repository.listWaitlistEntries(tierId);
  if (entries.length === 0) return null;
  for (const entry of entries) {
    const offers = await repository.listWaitlistOffersForUser(entry.userId);
    if (offers.some((offer) => offer.tierId === tierId && offer.status === "offered")) {
      return null;
    }
  }

  const held = await holdSeats(repository, tierId, quantity);
  if (held === 0) return null;

  const entry = entries[0];
  const now = currentTimestamp(clock);
  const offer = await repository.createWaitlistOffer({
    id: newId(),
    tierId,
    eventId,
    entryId: entry.id,
    userId: entry.userId,
    quantity,
    status: "offered",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + offerMs).toISOString(),
  });
  return offer;
}

export async function expireWaitlistOffers(repository, clock = systemClock, offerMs = DEFAULT_OFFER_MS) {
  const now = currentTimestamp(clock);
  if (typeof repository.listWaitlistOffersForUser !== "function") return [];

  const output = [];
  const allEvents = await repository.listEvents();
  for (const event of allEvents) {
    const tiers = await repository.listTiersByEvent(event.id);
    for (const tier of tiers) {
      const entries = await repository.listWaitlistEntries(tier.id);
      for (const entry of entries) {
        if (typeof repository.listWaitlistOffersForUser === "function") {
          const offers = await repository.listWaitlistOffersForUser(entry.userId);
          for (const offer of offers) {
            if (
              offer.status === "offered" &&
              offer.tierId === tier.id &&
              Date.parse(offer.expiresAt) <= now
            ) {
              offer.status = "expired";
              await repository.updateWaitlistOffer(offer);
              await releaseSeats(repository, tier.id, offer.quantity);
              await repository.removeWaitlistEntry(offer.entryId);
              const next = await offerNextWaitlistPerson(repository, clock, {
                tierId: tier.id,
                eventId: tier.eventId,
                offerMs,
                quantity: offer.quantity,
              });
              output.push({ expired: offer, next });
            }
          }
        }
      }
    }
  }
  return output;
}

export async function acceptWaitlistOffer(repository, clock = systemClock, offerId, userId) {
  requireText(offerId, "offerId");
  requireText(userId, "userId");
  const offer = await repository.getWaitlistOffer(offerId);
  if (!offer) throw new DomainError("Offer was not found", "NOT_FOUND");
  if (offer.userId !== userId) {
    throw new DomainError("Only the offered attendee may accept", "FORBIDDEN");
  }
  if (offer.status === "expired" || Date.parse(offer.expiresAt) <= currentTimestamp(clock)) {
    if (offer.status !== "expired") {
      offer.status = "expired";
      await repository.updateWaitlistOffer(offer);
    }
    throw new DomainError("The waitlist offer has expired", "OFFER_EXPIRED");
  }
  if (offer.status !== "offered") {
    throw new DomainError("The waitlist offer is no longer available", "INVALID_TRANSITION");
  }
  offer.status = "accepted";
  await repository.updateWaitlistOffer(offer);
  await repository.removeWaitlistEntry(offer.entryId);
  const tier = await repository.getTier(offer.tierId);
  const booking = await repository.createBooking({
    id: newId(),
    reference: newReference(),
    eventId: offer.eventId,
    tierId: offer.tierId,
    userId: offer.userId,
    quantity: offer.quantity,
    totalCents: tier.priceCents * offer.quantity,
    status: "pending",
    createdAt: new Date(currentTimestamp(clock)).toISOString(),
  });
  return { ...offer, booking };
}

export function createWaitlistService(repository, clock = systemClock, options = {}) {
  const offerMs = options.offerMs ?? DEFAULT_OFFER_MS;
  return {
    joinWaitlist: (input) => joinWaitlist(repository, clock, input),
    offerNext: (input) => offerNextWaitlistPerson(repository, clock, { ...input, offerMs }),
    expireOffers: () => expireWaitlistOffers(repository, clock, offerMs),
    acceptOffer: (offerId, userId) =>
      acceptWaitlistOffer(repository, clock, offerId, userId),
    listOffers: (userId) => repository.listWaitlistOffersForUser(userId),
  };
}
