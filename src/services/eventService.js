import { DomainError } from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { filterEvents, sortEvents } from "../domain/eventSearch.js";

function requireText(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

function requireISODate(value) {
  if (typeof value !== "string") {
    throw new DomainError("date must be a valid ISO date", "VALIDATION");
  }
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
  if (dateOnly.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      throw new DomainError("date must be a valid ISO date", "VALIDATION");
    }
    return value;
  }

  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/i;
  const match = iso.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) {
    throw new DomainError("date must be a valid ISO date", "VALIDATION");
  }
  const [year, month, day] = match[1].split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    Number(match[2]) > 23 ||
    Number(match[3]) > 59 ||
    (match[4] !== undefined && Number(match[4]) > 59)
  ) {
    throw new DomainError("date must be a valid ISO date", "VALIDATION");
  }
  return value;
}

async function summaries(repository, publishedOnly) {
  const events = await repository.listEvents();
  const output = [];
  for (const event of events) {
    if (publishedOnly && !event.published) continue;
    const tiers = await repository.listTiersByEvent(event.id);
    output.push({
      id: event.id,
      title: event.title,
      city: event.city,
      venue: event.venue,
      date: event.date,
      published: event.published,
      tiers,
    });
  }
  return output;
}

export async function createEvent(repository, input = {}) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new DomainError("Event input must be an object", "VALIDATION");
  }
  const title = requireText(input.title, "title");
  const city = requireText(input.city, "city");
  const venue = requireText(input.venue, "venue");
  const date = requireISODate(input.date);
  const id = input.id === undefined ? newId() : requireText(input.id, "id");

  if (await repository.getEvent(id)) {
    throw new DomainError(`Event ${id} already exists`, "CONFLICT");
  }

  return repository.createEvent({
    id,
    title,
    city,
    venue,
    date,
    published: false,
    organizerId: input.organizerId ?? input.ownerId ?? null,
    workspaceId: input.workspaceId ?? null,
  });
}

export async function addTier(repository, eventId, input = {}, organizerId) {
  eventId = requireText(eventId, "eventId");
  const event = await repository.getEvent(eventId);
  if (!event) throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
  if (organizerId && (event.organizerId ?? event.ownerId) &&
      (event.organizerId ?? event.ownerId) !== organizerId) {
    throw new DomainError("You can only change your own events", "FORBIDDEN");
  }
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new DomainError("Tier input must be an object", "VALIDATION");
  }

  const name = requireText(input.name, "name");
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
    throw new DomainError("priceCents must be a whole number of cents", "VALIDATION");
  }
  if (!Number.isInteger(input.capacity) || input.capacity < 1) {
    throw new DomainError("capacity must be a whole number of at least 1", "VALIDATION");
  }

  const id = input.id === undefined ? newId() : requireText(input.id, "tierId");
  if (await repository.getTier(id)) {
    throw new DomainError(`Tier ${id} already exists`, "CONFLICT");
  }

  return repository.createTier({
    id,
    eventId,
    name,
    priceCents: input.priceCents,
    capacity: input.capacity,
    seatsLeft: input.capacity,
  });
}

export async function publishEvent(repository, eventId, organizerId) {
  eventId = requireText(eventId, "eventId");
  const event = await repository.getEvent(eventId);
  if (!event) throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
  if (organizerId && (event.organizerId ?? event.ownerId) &&
      (event.organizerId ?? event.ownerId) !== organizerId) {
    throw new DomainError("You can only change your own events", "FORBIDDEN");
  }
  const tiers = await repository.listTiersByEvent(eventId);
  if (tiers.length === 0) {
    throw new DomainError("An event without ticket tiers cannot be published", "INVALID_STATE");
  }
  event.published = true;
  return repository.updateEvent(event);
}

export async function unpublishEvent(repository, eventId, organizerId) {
  eventId = requireText(eventId, "eventId");
  const event = await repository.getEvent(eventId);
  if (!event) throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
  if (organizerId && (event.organizerId ?? event.ownerId) &&
      (event.organizerId ?? event.ownerId) !== organizerId) {
    throw new DomainError("You can only change your own events", "FORBIDDEN");
  }
  event.published = false;
  return repository.updateEvent(event);
}

export async function listEventSummaries(repository, { publishedOnly = true } = {}) {
  return summaries(repository, publishedOnly);
}

export async function getPublishedEvent(repository, eventId) {
  eventId = requireText(eventId, "eventId");
  const event = await repository.getEvent(eventId);
  if (!event || !event.published) {
    throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
  }
  const tiers = await repository.listTiersByEvent(eventId);
  const { workspaceId: _workspaceId, ...publicEvent } = event;
  return { ...publicEvent, tiers };
}

export async function searchEvents(repository, criteria = {}, sortBy = "date") {
  const summariesList = await summaries(repository, true);
  return sortEvents(filterEvents(summariesList, criteria), sortBy);
}

export async function listWorkspaceEvents(repository, workspaceId) {
  if (typeof workspaceId !== "string" || workspaceId.trim() === "") {
    throw new DomainError("workspaceId must be a non-empty string", "VALIDATION");
  }
  const events = await repository.listEvents();
  const output = [];
  for (const event of events) {
    if (event.workspaceId !== workspaceId) continue;
    const tiers = await repository.listTiersByEvent(event.id);
    output.push({ ...event, tiers });
  }
  return output;
}

export function createEventService(repository) {
  return {
    createEvent: (input) => createEvent(repository, input),
    addTier: (eventId, input, organizerId) => addTier(repository, eventId, input, organizerId),
    publishEvent: (eventId, organizerId) => publishEvent(repository, eventId, organizerId),
    unpublishEvent: (eventId, organizerId) => unpublishEvent(repository, eventId, organizerId),
    listEventSummaries: (options) => listEventSummaries(repository, options),
    listWorkspaceEvents: (workspaceId) => listWorkspaceEvents(repository, workspaceId),
    getEvent: (eventId) => getPublishedEvent(repository, eventId),
    searchEvents: (criteria, sortBy) => searchEvents(repository, criteria, sortBy),
  };
}
