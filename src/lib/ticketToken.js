import { createHmac, timingSafeEqual } from "node:crypto";
import { getTokenSecret } from "./token.js";

function getSecret(secret) {
  const value = secret ?? process.env.TICKET_TOKEN_SECRET;
  if (typeof value !== "string" || value.length < 32) {
    throw new Error("TICKET_TOKEN_SECRET must contain at least 32 characters");
  }
  const loginSecret = getTokenSecret();
  if (value === loginSecret) {
    throw new Error("TICKET_TOKEN_SECRET must differ from TOKEN_SECRET");
  }
  return value;
}

function encode(payload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signature(payloadPart, secret) {
  return createHmac("sha256", secret).update(payloadPart).digest();
}

function isPayload(payload) {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    return false;
  }
  const keys = Object.keys(payload).sort();
  return (
    keys.length === 2 &&
    keys[0] === "bookingReference" &&
    keys[1] === "issuedAt" &&
    typeof payload.bookingReference === "string" &&
    payload.bookingReference.trim() !== "" &&
    Number.isInteger(payload.issuedAt) &&
    payload.issuedAt >= 0
  );
}

export function signTicketToken(payload, options = {}) {
  if (!isPayload(payload)) {
    throw new TypeError("Ticket token payload must contain bookingReference and issuedAt only");
  }
  const secret = getSecret(options.secret);
  const payloadPart = encode(payload);
  const digest = signature(payloadPart, secret).toString("base64url");
  return `${payloadPart}.${digest}`;
}

export function verifyTicketToken(token, options = {}) {
  const secret = getSecret(options.secret);
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  ) {
    return null;
  }

  const [payloadPart, signaturePart] = token.split(".");
  try {
    const expected = signature(payloadPart, secret);
    const actual = Buffer.from(signaturePart, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
    return isPayload(payload) ? payload : null;
  } catch {
    return null;
  }
}
