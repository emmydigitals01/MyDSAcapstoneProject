const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";
const TOKEN_KEY = "event_ticketing_token";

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
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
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

function jsonBody(value) {
  return JSON.stringify(value);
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

export function listWorkspaceEvents(workspaceId) {
  return request(`/api/workspaces/${encodeURIComponent(workspaceId)}/events`);
}

export function createOrganizerEvent(workspaceId, input) {
  return request("/api/events", {
    method: "POST",
    body: jsonBody({ ...input, workspaceId }),
  });
}

export function addEventTier(eventId, input) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function publishOrganizerEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: "POST",
  });
}

export function unpublishOrganizerEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: "POST",
  });
}

export function createBooking(input) {
  return request("/api/bookings", {
    method: "POST",
    body: jsonBody(input),
  });
}

export function payForBooking(reference, { decline = false } = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: "POST",
    body: jsonBody(decline ? { decline: true } : {}),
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

export function getTicketQr(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/ticket-qr`);
}

export function listEventAttendees(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/attendees`);
}

export function joinWaitlist(eventId, tierId) {
  return request("/api/waitlist", {
    method: "POST",
    body: jsonBody({ eventId, tierId }),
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

export function checkInTicket(code, eventId) {
  return request("/api/checkin", {
    method: "POST",
    body: jsonBody({ code, eventId }),
  });
}

export function signup(input) {
  return request("/api/auth/signup", {
    method: "POST",
    body: jsonBody(input),
  });
}

export function login(input) {
  return request("/api/auth/login", {
    method: "POST",
    body: jsonBody(input),
  });
}

export function getCurrentUser() {
  return request("/api/auth/me");
}

export function logout() {
  return request("/api/auth/logout", { method: "POST" });
}

export function changeActiveContext({ workspaceId, eventId = null }) {
  return request("/api/auth/context", {
    method: "POST",
    body: jsonBody({ workspaceId, eventId }),
  });
}

export function acceptInvite(token) {
  return request("/api/invites/accept", {
    method: "POST",
    body: jsonBody({ token }),
  });
}

export function createWorkspaceInvite(workspaceId, input) {
  return request(`/api/workspaces/${encodeURIComponent(workspaceId)}/invites`, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function listWorkspaceInvites(workspaceId) {
  return request(`/api/workspaces/${encodeURIComponent(workspaceId)}/invites`);
}

export function listWorkspaceMembers(workspaceId) {
  return request(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`);
}

export function revokeInvite(inviteId) {
  return request(`/api/invites/${encodeURIComponent(inviteId)}`, {
    method: "DELETE",
  });
}

export function revokeWorkspaceMember(workspaceId, membershipId) {
  return request(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(membershipId)}`,
    { method: "DELETE" },
  );
}
