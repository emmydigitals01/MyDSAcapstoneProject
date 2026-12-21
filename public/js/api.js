import { getToken } from "./session.js";

export class ApiError extends Error {
  constructor(code, message, status, details) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers ?? {});
  headers.set("Accept", "application/json");
  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch {
    throw new ApiError("NETWORK_ERROR", "Could not reach the server");
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      body?.error?.code ?? "REQUEST_FAILED",
      body?.error?.message ?? "The request failed",
      response.status,
      body?.error?.details,
    );
  }
  return body;
}

export function listEvents(criteria = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return request(`/api/events${query ? `?${query}` : ""}`);
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export function createBooking(input) {
  return request("/api/bookings", { method: "POST", body: JSON.stringify(input) });
}

export function pay(reference, options = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: "POST",
    body: JSON.stringify(options),
  });
}

export function listBookings() {
  return request("/api/bookings");
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: "POST",
  });
}

export function getRefundQuote(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/refund`);
}

export function signup(input) {
  return request("/api/auth/signup", { method: "POST", body: JSON.stringify(input) });
}

export function login(input) {
  return request("/api/auth/login", { method: "POST", body: JSON.stringify(input) });
}

export function me() {
  return request("/api/auth/me");
}

export function changeActiveContext(workspaceId, eventId = null) {
  return request("/api/auth/context", {
    method: "POST",
    body: JSON.stringify({ workspaceId, eventId }),
  });
}

export function createEvent(input) {
  return request("/api/events", { method: "POST", body: JSON.stringify(input) });
}

export function addTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: "POST",
  });
}

export function joinWaitlist(eventId, tierId) {
  return request("/api/waitlist", {
    method: "POST",
    body: JSON.stringify({ eventId, tierId }),
  });
}

export function listWaitlistOffers() {
  return request("/api/waitlist/offers");
}

export function acceptWaitlistOffer(offerId) {
  return request(`/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`, {
    method: "POST",
  });
}

export function getTicketQr(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/ticket-qr`);
}

export function checkInTicket(code, eventId) {
  return request("/api/checkin", {
    method: "POST",
    body: JSON.stringify({ code, eventId }),
  });
}
