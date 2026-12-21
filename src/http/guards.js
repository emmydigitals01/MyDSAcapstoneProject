import { DomainError } from "../domain/errors.js";

export async function requireUser(req, authService) {
  if (!authService?.requireAuthenticated) {
    throw new TypeError("An authentication service is required");
  }
  return authService.requireAuthenticated(req);
}

export async function requireWorkspaceRole(
  actor,
  authService,
  workspaceId,
  roles,
) {
  if (!Array.isArray(roles) || roles.length === 0) {
    throw new TypeError("At least one workspace role is required");
  }
  return authService.requireWorkspaceRole(actor, workspaceId, roles);
}

export async function requireEventRole(actor, authService, eventId, roles) {
  if (!Array.isArray(roles) || roles.length === 0) {
    throw new TypeError("At least one event role is required");
  }
  return authService.requireEventRole(actor, eventId, roles);
}

export function requireOwnerOrOrganizer(membership) {
  if (!membership || !["owner", "co_organizer"].includes(membership.role)) {
    throw new DomainError("Organizer access is required", "FORBIDDEN");
  }
  return membership;
}
