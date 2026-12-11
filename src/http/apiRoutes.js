import { DomainError } from "../domain/errors.js";
import { requireRole, requireUser } from "./guards.js";

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(payload));
  res.end(payload);
}

export function registerApiRoutes(router, eventService, bookingService) {
  router.post("/api/events", async (req, res) => {
    const organizer = requireRole(req, "organizer");
    const event = await eventService.createEvent({
      ...req.body,
      organizerId: organizer.id,
    });
    sendJson(res, 201, event);
  });

  router.post("/api/events/:id/tiers", async (req, res) => {
    const organizer = requireRole(req, "organizer");
    const tier = await eventService.addTier(req.params.id, req.body, organizer.id);
    sendJson(res, 201, tier);
  });

  router.post("/api/events/:id/publish", async (req, res) => {
    const organizer = requireRole(req, "organizer");
    const event = await eventService.publishEvent(req.params.id, organizer.id);
    sendJson(res, 200, event);
  });

  router.post("/api/events/:id/unpublish", async (req, res) => {
    const organizer = requireRole(req, "organizer");
    const event = await eventService.unpublishEvent(req.params.id, organizer.id);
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
    const attendee = requireRole(req, "attendee");
    const booking = await bookingService.bookTickets({
      ...req.body,
      userId: attendee.id,
    });
    sendJson(res, 201, booking);
  });

  router.get("/api/bookings", async (req, res) => {
    const attendee = requireRole(req, "attendee");
    const bookings = await bookingService.listBookingsForUser(attendee.id);
    sendJson(res, 200, bookings);
  });

  router.get("/api/bookings/:reference", async (req, res) => {
    const attendee = requireRole(req, "attendee");
    const booking = await bookingService.getBookingForUser(
      req.params.reference,
      attendee.id,
    );
    sendJson(res, 200, booking);
  });

  router.post("/api/bookings/:reference/pay", async (req, res) => {
    const attendee = requireRole(req, "attendee");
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
    const attendee = requireRole(req, "attendee");
    const booking = await bookingService.cancelBooking(req.params.reference, attendee.id);
    sendJson(res, 200, booking);
  });
}
