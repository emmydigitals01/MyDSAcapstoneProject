import { DomainError } from "../domain/errors.js";
import { verifyToken } from "../lib/token.js";

export function requireUser(req) {
  const authorization = req.headers.authorization ?? req.headers.Authorization;
  if (typeof authorization !== "string") {
    throw new DomainError("Authentication is required", "UNAUTHENTICATED");
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  if (!match) {
    throw new DomainError("Authentication is required", "UNAUTHENTICATED");
  }
  const payload = verifyToken(match[1]);
  if (!payload || typeof payload.sub !== "string" || typeof payload.role !== "string") {
    throw new DomainError("Authentication is required", "UNAUTHENTICATED");
  }
  return { id: payload.sub, role: payload.role, email: payload.email };
}

export function requireRole(req, ...roles) {
  const user = requireUser(req);
  if (!roles.includes(user.role)) {
    throw new DomainError("You do not have permission for this action", "FORBIDDEN");
  }
  return user;
}
