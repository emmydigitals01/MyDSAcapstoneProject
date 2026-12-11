import { DomainError } from "../domain/errors.js";

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(payload));
  res.end(payload);
}

export function requireUserId(req) {
  const userId =
    req.headers["x-user-id"] ??
    req.headers["X-User-Id"];
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new DomainError("x-user-id header is required", "VALIDATION");
  }
  return userId.trim();
}

export function registerApiRoutes(router, eventService, bookingService) {
  router.post("/api/events", async (req, res) => {
    requireUserId(req);
    const event = await eventService.createEvent(req.body);
    sendJson(res, 201, event);
  });

  router.post("/api/events/:id/tiers", async (req, res) => {
    requireUserId(req);
    const tier = await eventService.addTier(req.params.id, req.body);
    sendJson(res, 201, tier);
  });

  router.post("/api/events/:id/publish", async (req, res) => {
    requireUserId(req);
    const event = await eventService.publishEvent(req.params.id);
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
    const userId = requireUserId(req);
    const booking = await bookingService.bookTickets({
      ...req.body,
      userId,
    });
    sendJson(res, 201, booking);
  });

  router.post("/api/bookings/:reference/pay", async (req, res) => {
    const userId = requireUserId(req);
    const decline =
      req.body?.decline === true ||
      req.body?.card === "declined";
    const booking = await bookingService.payBooking(
      req.params.reference,
      userId,
      { decline },
    );
    sendJson(res, 200, booking);
  });

  router.post("/api/bookings/:reference/cancel", async (req, res) => {
    const userId = requireUserId(req);
    const booking = await bookingService.cancelBooking(
      req.params.reference,
      userId,
    );
    sendJson(res, 200, booking);
  });
}
