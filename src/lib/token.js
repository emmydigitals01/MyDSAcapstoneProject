import { createHmac, timingSafeEqual } from "node:crypto";

export function getTokenSecret(secret) {
  const value = secret ?? process.env.TOKEN_SECRET;
  if (typeof value === "string" && value.length > 0) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("TOKEN_SECRET must be configured in production");
  }
  return "development-only-token-secret";
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decode(segment) {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
}

export function signToken(payload, options = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Token payload must be an object");
  }
  const now = Math.floor(Date.now() / 1000);
  const expiresInSeconds =
    options.expiresInSeconds ?? Number(process.env.TOKEN_EXPIRY_SECONDS ?? 3600);
  if (!Number.isInteger(expiresInSeconds)) {
    throw new TypeError("Token expiry must be a whole number of seconds");
  }
  const header = { alg: "HS256", typ: "JWT" };
  const body = { ...payload, iat: now, exp: now + expiresInSeconds };
  const unsigned = `${encode(header)}.${encode(body)}`;
  const signature = createHmac("sha256", getTokenSecret(options.secret))
    .update(unsigned)
    .digest("base64url");
  return `${unsigned}.${signature}`;
}

export function verifyToken(token, options = {}) {
  if (typeof token !== "string") return null;
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  try {
    const header = decode(segments[0]);
    if (!header || header.alg !== "HS256") return null;
    const unsigned = `${segments[0]}.${segments[1]}`;
    const expected = createHmac("sha256", getTokenSecret(options.secret))
      .update(unsigned)
      .digest();
    const actual = Buffer.from(segments[2], "base64url");
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return null;
    }
    const payload = decode(segments[1]);
    if (!payload || typeof payload.exp !== "number") return null;
    if (payload.exp * 1000 <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
