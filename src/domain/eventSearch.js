import { mergeSort } from "./sorting.js";
import { DomainError } from "./errors.js";

function isWholeNumber(value) {
  return typeof value === "number" && Number.isInteger(value);
}

function parseDate(value, field) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
  }

  const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
  if (dateOnly.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
    }
    return { timestamp: date.getTime(), dateOnly: true };
  }

  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/i;
  const match = iso.exec(value);
  if (!match) {
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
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
    throw new DomainError(`${field} must be a valid ISO date`, "VALIDATION");
  }
  return { timestamp, dateOnly: false };
}

function tiersFor(summary) {
  if (Array.isArray(summary.tiers)) {
    return summary.tiers;
  }
  if (Array.isArray(summary.ticketTiers)) {
    return summary.ticketTiers;
  }
  return [];
}

function cheapestPrice(summary) {
  const tiers = tiersFor(summary);
  if (tiers.length === 0) {
    return null;
  }
  const prices = tiers
    .map((tier) => tier.priceCents)
    .filter(isWholeNumber);
  if (prices.length === 0) {
    return null;
  }
  return Math.min(...prices);
}

function availability(summary) {
  if (typeof summary.seatsLeft === "number") {
    return summary.seatsLeft;
  }
  const tiers = tiersFor(summary);
  return tiers.reduce(
    (total, tier) =>
      total +
      (typeof tier.seatsLeft === "number" ? tier.seatsLeft : 0),
    0,
  );
}

function textCompare(left, right) {
  const a = String(left ?? "");
  const b = String(right ?? "");
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function tieCompare(left, right) {
  const titleResult = textCompare(left.title, right.title);
  if (titleResult !== 0) return titleResult;
  return textCompare(left.id, right.id);
}

function dateOnlyKey(value) {
  if (typeof value !== "string") {
    throw new DomainError("Event date must be a valid ISO date", "VALIDATION");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  return value.slice(0, 10);
}

export function filterEvents(summaries, criteria = {}) {
  if (!Array.isArray(summaries)) {
    throw new TypeError("summaries must be an array");
  }

  const {
    q,
    city,
    from,
    to,
    maxPriceCents,
    onlyAvailable = false,
  } = criteria ?? {};

  if (maxPriceCents !== undefined && !isWholeNumber(maxPriceCents)) {
    throw new DomainError("maxPriceCents must be a whole number", "VALIDATION");
  }

  const fromDate = from === undefined ? null : parseDate(from, "from");
  const toDate = to === undefined ? null : parseDate(to, "to");
  const qText =
    typeof q === "string" && q.trim() !== ""
      ? q.trim().toLocaleLowerCase()
      : null;
  const cityText =
    typeof city === "string" && city.trim() !== ""
      ? city.trim().toLocaleLowerCase()
      : null;

  return summaries.filter((summary) => {
    if (qText !== null) {
      const title = String(summary.title ?? "").toLocaleLowerCase();
      const venue = String(summary.venue ?? "").toLocaleLowerCase();
      if (!title.includes(qText) && !venue.includes(qText)) {
        return false;
      }
    }

    if (cityText !== null) {
      const summaryCity = String(summary.city ?? "").trim().toLocaleLowerCase();
      if (summaryCity !== cityText) {
        return false;
      }
    }

    if (summary.date !== undefined) {
      if (typeof summary.date !== "string") {
        throw new DomainError("Event date must be a valid ISO date", "VALIDATION");
      }
      const eventDate = parseDate(summary.date, "event date");

      if (fromDate !== null && eventDate.timestamp < fromDate.timestamp) {
        return false;
      }
      if (toDate !== null) {
        const toTimestamp = toDate.dateOnly
          ? toDate.timestamp + 24 * 60 * 60 * 1000 - 1
          : toDate.timestamp;
        if (eventDate.timestamp > toTimestamp) {
          return false;
        }
      }
    }

    if (maxPriceCents !== undefined) {
      const price = cheapestPrice(summary);
      if (price === null || price > maxPriceCents) {
        return false;
      }
    }

    if (onlyAvailable && availability(summary) <= 0) {
      return false;
    }

    return true;
  });
}

export function sortEvents(summaries, sortBy = "date") {
  if (!Array.isArray(summaries)) {
    throw new TypeError("summaries must be an array");
  }
  if (!["date", "price", "availability"].includes(sortBy)) {
    throw new DomainError(`Unknown sort option: ${sortBy}`, "VALIDATION");
  }

  const comparator =
    sortBy === "date"
      ? (left, right) => {
          const leftDate = dateOnlyKey(left.date);
          const rightDate = dateOnlyKey(right.date);
          parseDate(left.date, "event date");
          parseDate(right.date, "event date");
          if (leftDate !== rightDate) return textCompare(leftDate, rightDate);
          return tieCompare(left, right);
        }
      : sortBy === "price"
        ? (left, right) => {
            const leftPrice = cheapestPrice(left);
            const rightPrice = cheapestPrice(right);
            if (leftPrice === null && rightPrice === null) {
              return tieCompare(left, right);
            }
            if (leftPrice === null) return 1;
            if (rightPrice === null) return -1;
            if (leftPrice !== rightPrice) return leftPrice - rightPrice;
            return tieCompare(left, right);
          }
        : (left, right) => {
            const leftSeats = availability(left);
            const rightSeats = availability(right);
            if (leftSeats !== rightSeats) return rightSeats - leftSeats;
            return tieCompare(left, right);
          };

  return mergeSort(summaries, comparator);
}

export function searchEvents(summaries, criteria = {}, sortBy = "date") {
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
