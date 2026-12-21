import { assertTransition } from "../domain/bookingStateMachine.js";
import { systemClock } from "../lib/clock.js";
import { HOLD_TIME_MS } from "../services/bookingService.js";
import {
  expireWaitlistOffers,
  offerNextWaitlistPerson,
} from "../services/waitlistService.js";
import { releaseSeats } from "../services/seatService.js";

export async function runMaintenance(
  repository,
  clock = systemClock,
  options = {},
) {
  const holdTimeMs = options.holdTimeMs ?? HOLD_TIME_MS;
  const nowValue = clock?.now?.();
  const now = nowValue instanceof Date
    ? nowValue.getTime()
    : typeof nowValue === "number"
      ? nowValue
      : Date.now();
  const bookings = await repository.listBookings();
  const cancelled = [];

  for (const booking of bookings) {
    if (booking.status !== "pending") continue;
    const createdAt = booking.createdAt ?? booking.created_at;
    if (!createdAt) continue;
    if (now - Date.parse(createdAt) < holdTimeMs) continue;

    assertTransition(booking.status, "cancelled");
    let cas = null;
    if (typeof repository.compareAndSetBookingStatus === "function") {
      cas = await repository.compareAndSetBookingStatus(
        booking.reference,
        "pending",
        "cancelled",
      );
    } else if (booking.status === "pending") {
      booking.status = "cancelled";
      cas = await repository.updateBooking(booking);
    }
    if (!cas) continue;
    cas.expiredAt = new Date(now).toISOString();
    cas.cancellationReason = "expired";
    await repository.updateBooking(cas);

    await releaseSeats(repository, booking.tierId, booking.quantity);
    await offerNextWaitlistPerson(repository, clock, {
      tierId: booking.tierId,
      eventId: booking.eventId,
      offerMs: options.offerMs,
      quantity: booking.quantity,
    });
    cancelled.push(cas);
  }

  await expireWaitlistOffers(repository, clock, options.offerMs);
  return cancelled;
}

export default runMaintenance;
