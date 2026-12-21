import { requireUser } from "../http/guards.js";
import { DomainError } from "../domain/errors.js";
import { enforceRateLimit } from "../lib/rateLimit.js";

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(payload);
}

export function registerAuthRoutes(router, authService, repository, rateLimiter) {
  router.post("/api/auth/signup", async (req, res) => {
    sendJson(res, 201, await authService.signup(req.body));
  });

  router.post("/api/auth/login", async (req, res) => {
    enforceRateLimit(rateLimiter, "login", req);
    sendJson(res, 200, await authService.login(req.body));
  });

  router.get("/api/auth/me", async (req, res) => {
    const current = requireUser(req);
    const user = await repository.getUser(current.id);
    if (!user) {
      throw new DomainError("Authentication is required", "UNAUTHENTICATED");
    }
    sendJson(res, 200, { id: user.id, email: user.email, role: user.role });
  });
}
