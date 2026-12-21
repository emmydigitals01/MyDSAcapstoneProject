import { DomainError } from "../domain/errors.js";
import {
  requireEventRole,
  requireUser,
  requireWorkspaceRole,
} from "./guards.js";
import { enforceRateLimit } from "../lib/rateLimit.js";
import { systemClock } from "../lib/clock.js";
import { HOLD_TIME_MS } from "../services/bookingService.js";
import QRCode from "qrcode";

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(payload));
  res.end(payload);
}

function currentServerTime(clock) {
  const now = clock.now();
  return new Date(now instanceof Date ? now.getTime() : now).toISOString();
}

export function registerApiRoutes(
  router,
  eventService,
  bookingService,
  waitlistService,
  checkinService,
  rateLimiter,
  authService,
  clock = systemClock,
) {
  router.post("/api/events", async (req, res) => {
    const organizer = await requireUser(req, authService);
    const workspaceId = req.body?.workspaceId;
    await requireWorkspaceRole(
      organizer,
      authService,
      workspaceId,
      ["owner", "co_organizer"],
    );
    const event = await eventService.createEvent({
      ...req.body,
      workspaceId,
      organizerId: organizer.id,
    });
    sendJson(res, 201, event);
  });

  router.get("/api/workspaces/:id/events", async (req, res) => {
    const organizer = await requireUser(req, authService);
    await requireWorkspaceRole(
      organizer,
      authService,
      req.params.id,
      ["owner", "co_organizer"],
    );
    const events = await eventService.listWorkspaceEvents(req.params.id);
    sendJson(res, 200, events);
  });

  router.post("/api/events/:id/tiers", async (req, res) => {
    const organizer = await requireUser(req, authService);
    const { event } = await requireEventRole(
      organizer,
      authService,
      req.params.id,
      ["owner", "co_organizer"],
    );
    const tier = await eventService.addTier(
      req.params.id,
      req.body,
      event.organizerId,
    );
    sendJson(res, 201, tier);
  });

  router.post("/api/events/:id/publish", async (req, res) => {
    const organizer = await requireUser(req, authService);
    const { event: currentEvent } = await requireEventRole(
      organizer,
      authService,
      req.params.id,
      ["owner", "co_organizer"],
    );
    const event = await eventService.publishEvent(
      req.params.id,
      currentEvent.organizerId,
    );
    sendJson(res, 200, event);
  });

  router.post("/api/events/:id/unpublish", async (req, res) => {
    const organizer = await requireUser(req, authService);
    const { event: currentEvent } = await requireEventRole(
      organizer,
      authService,
      req.params.id,
      ["owner", "co_organizer"],
    );
    const event = await eventService.unpublishEvent(
      req.params.id,
      currentEvent.organizerId,
    );
    sendJson(res, 200, event);
  });

  router.get("/api/events/:id", async (req, res) => {
    const event = await eventService.getEvent(req.params.id);
    sendJson(res, 200, event);
  });

  router.get("/api/events", async (req, res) => {
    const query = req.query ?? {};
    const criteria = {
      q: query.q,
      city: query.city,
      from: query.from,
      to: query.to,
      onlyAvailable:
        query.onlyAvailable === "true" ||
        query.onlyAvailable === "1",
    };
    if (query.maxPriceCents !== undefined) {
      criteria.maxPriceCents = Number(query.maxPriceCents);
    }
    const events = await eventService.searchEvents(
      criteria,
      query.sort ?? "date",
    );
    sendJson(res, 200, events);
  });

  router.post("/api/bookings", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const booking = await bookingService.bookTickets({
      ...req.body,
      userId: attendee.id,
    });
    sendJson(res, 201, {
      ...booking,
      holdDurationMs: HOLD_TIME_MS,
      serverNow: currentServerTime(clock),
    });
  });

  router.get("/api/bookings", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const bookings = await bookingService.listBookingsForUser(attendee.id);
    const serverNow = currentServerTime(clock);
    sendJson(res, 200, bookings.map((booking) =>
      booking.status === "pending"
        ? { ...booking, holdDurationMs: HOLD_TIME_MS, serverNow }
        : booking,
    ));
  });

  router.get("/api/bookings/:reference", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const booking = await bookingService.getBookingForUser(
      req.params.reference,
      attendee.id,
    );
    sendJson(res, 200, booking);
  });

  router.get("/api/bookings/:reference/refund", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const quote = await bookingService.quoteRefund(req.params.reference, attendee.id);
    sendJson(res, 200, quote);
  });

  router.get("/api/bookings/:reference/ticket-qr", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const code = await checkinService.issueTicketCode(
      req.params.reference,
      attendee.id,
    );
    const dataUrl = await QRCode.toDataURL(code, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 256,
    });
    sendJson(res, 200, {
      dataUrl,
      shortId: req.params.reference,
    });
  });

  router.post("/api/bookings/:reference/pay", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const decline =
      req.body?.decline === true ||
      req.body?.card === "declined";
    const booking = await bookingService.payBooking(
      req.params.reference,
      attendee.id,
      { decline },
    );
    sendJson(res, 200, booking);
  });

  router.post("/api/bookings/:reference/cancel", async (req, res) => {
    const attendee = await requireUser(req, authService);
    const booking = await bookingService.cancelBooking(req.params.reference, attendee.id);
    sendJson(res, 200, booking);
  });

  if (waitlistService) {
    router.post("/api/waitlist", async (req, res) => {
      const attendee = await requireUser(req, authService);
      const entry = await waitlistService.joinWaitlist({
        ...req.body,
        userId: attendee.id,
      });
      sendJson(res, 201, entry);
    });

    router.get("/api/waitlist/offers", async (req, res) => {
      const attendee = await requireUser(req, authService);
      await waitlistService.expireOffers();
      const offers = waitlistService.listOffers
        ? await waitlistService.listOffers(attendee.id)
        : [];
      const serverNow = currentServerTime(clock);
      sendJson(res, 200, offers.map((offer) => ({ ...offer, serverNow })));
    });

    const acceptOffer = async (req, res) => {
      const attendee = await requireUser(req, authService);
      const offerId = req.params.offerId ?? req.params.tierId;
      const offer = await waitlistService.acceptOffer(offerId, attendee.id);
      sendJson(res, 200, offer);
    };
    router.post("/api/waitlist/offers/:offerId/accept", acceptOffer);
    router.post("/api/waitlist/:tierId/accept", acceptOffer);
  }

  router.post("/api/checkin", async (req, res) => {
    enforceRateLimit(rateLimiter, "checkin", req);
    const staff = await requireUser(req, authService);
    await requireEventRole(
      staff,
      authService,
      req.body?.eventId,
      ["owner", "co_organizer", "staff"],
    );
    const result = await checkinService.checkIn({
      code: req.body?.code,
      eventId: req.body?.eventId,
      staffId: staff.id,
    });
    sendJson(res, 200, result);
  });

  router.get("/api/events/:id/attendees", async (req, res) => {
    const organizer = await requireUser(req, authService);
    await requireEventRole(
      organizer,
      authService,
      req.params.id,
      ["owner", "co_organizer"],
    );
    const attendees = await checkinService.listAttendees(req.params.id);
    sendJson(res, 200, attendees);
  });
}
