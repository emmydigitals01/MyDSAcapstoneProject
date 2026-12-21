import { DomainError } from "../domain/errors.js";
import { systemClock } from "../lib/clock.js";

export async function releaseSeats(repository, tierId, quantity = 1) {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new DomainError("quantity must be a positive whole number", "VALIDATION");
  }
  if (typeof repository.releaseTierSeats === "function") {
    return repository.releaseTierSeats(tierId, quantity);
  }
  const tier = await repository.getTier(tierId);
  if (!tier || tier.seatsLeft + quantity > tier.capacity) return 0;
  tier.seatsLeft += quantity;
  await repository.updateTier(tier);
  return quantity;
}

export async function holdSeats(repository, tierId, quantity = 1) {
  if (typeof repository.reserveTierSeats === "function") {
    return repository.reserveTierSeats(tierId, quantity);
  }
  const tier = await repository.getTier(tierId);
  if (!tier || quantity > tier.seatsLeft) return 0;
  tier.seatsLeft -= quantity;
  await repository.updateTier(tier);
  return quantity;
}

export function createSeatService(repository, clock = systemClock) {
  return {
    releaseSeats: (tierId, quantity) => releaseSeats(repository, tierId, quantity),
    holdSeats: (tierId, quantity) => holdSeats(repository, tierId, quantity),
  };
}
