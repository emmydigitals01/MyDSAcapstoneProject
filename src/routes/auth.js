import { requireUser, requireWorkspaceRole } from "../http/guards.js";
import { enforceRateLimit } from "../lib/rateLimit.js";

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(payload));
  res.end(payload);
}

export function registerAuthRoutes(router, authService, repository, rateLimiter) {
  router.post("/api/auth/signup", async (req, res) => {
    enforceRateLimit(rateLimiter, "signup", req);
    sendJson(res, 201, await authService.signup(req.body));
  });

  router.post("/api/auth/login", async (req, res) => {
    enforceRateLimit(rateLimiter, "login", req);
    sendJson(res, 200, await authService.login(req.body));
  });

  router.get("/api/auth/me", async (req, res) => {
    const actor = await requireUser(req, authService);
    sendJson(res, 200, await authService.getProfile(actor));
  });

  router.post("/api/auth/context", async (req, res) => {
    const actor = await requireUser(req, authService);
    sendJson(res, 200, await authService.switchContext(actor, req.body));
  });

  router.post("/api/auth/logout", async (req, res) => {
    const actor = await requireUser(req, authService);
    await authService.logout(actor);
    sendJson(res, 200, { signedOut: true });
  });

  router.post("/api/invites/accept", async (req, res) => {
    const actor = await requireUser(req, authService);
    sendJson(
      res,
      200,
      await authService.acceptInvitation(actor, req.body?.token),
    );
  });

  router.post("/api/workspaces/:workspaceId/invites", async (req, res) => {
    const actor = await requireUser(req, authService);
    const result = await authService.createInvitation(actor, {
      ...req.body,
      workspaceId: req.params.workspaceId,
    });
    sendJson(res, 201, result);
  });

  router.get("/api/workspaces/:workspaceId/invites", async (req, res) => {
    const actor = await requireUser(req, authService);
    await requireWorkspaceRole(
      actor,
      authService,
      req.params.workspaceId,
      ["owner", "co_organizer"],
    );
    sendJson(res, 200, await repository.listInvites(req.params.workspaceId));
  });

  router.delete("/api/invites/:inviteId", async (req, res) => {
    const actor = await requireUser(req, authService);
    sendJson(
      res,
      200,
      await authService.revokeInvitation(actor, req.params.inviteId),
    );
  });

  router.get("/api/workspaces/:workspaceId/members", async (req, res) => {
    const actor = await requireUser(req, authService);
    await requireWorkspaceRole(
      actor,
      authService,
      req.params.workspaceId,
      ["owner", "co_organizer"],
    );
    sendJson(
      res,
      200,
      await repository.listWorkspaceMembers(req.params.workspaceId),
    );
  });

  router.delete(
    "/api/workspaces/:workspaceId/members/:membershipId",
    async (req, res) => {
      const actor = await requireUser(req, authService);
      sendJson(
        res,
        200,
        await authService.revokeWorkspaceMembership(
          actor,
          req.params.workspaceId,
          req.params.membershipId,
        ),
      );
    },
  );
}
