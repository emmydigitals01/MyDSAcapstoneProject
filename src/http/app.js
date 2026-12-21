import http from "node:http";
import path from "node:path";
import fs from "node:fs/promises";
import { DomainError } from "../domain/errors.js";
import { createRouter, Router } from "./router.js";
import { MemoryRepository } from "../repositories/memory.js";
import {
  createEventService,
} from "../services/eventService.js";
import {
  createBookingService,
} from "../services/bookingService.js";
import { MockPaymentGateway } from "../lib/mockPaymentGateway.js";
import { registerApiRoutes } from "./apiRoutes.js";
import { createAuthService } from "../services/authService.js";
import { registerAuthRoutes } from "../routes/auth.js";
import { createWaitlistService } from "../services/waitlistService.js";
import { systemClock } from "../lib/clock.js";
import { applySecurityHeaders } from "./securityHeaders.js";
import { createRateLimiter } from "../lib/rateLimit.js";
import { createCheckinService } from "../services/checkinService.js";

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
});

export function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(payload));
  res.end(payload);
}

export function sendError(res, statusCode, code, message, details) {
  const error = { code, message };
  if (details && Object.keys(details).length > 0) error.details = details;
  sendJson(res, statusCode, { error });
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  if (chunks.length === 0) return undefined;

  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim() === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError("Request body contains invalid JSON", "BAD_JSON");
  }
}

export function createApp(options = {}) {
  const publicDir = path.resolve(
    options.publicDir ?? path.resolve(process.cwd(), "public"),
  );
  const router =
    options.router instanceof Router
      ? options.router
      : options.router ?? createRouter();

  if (!router.routes) {
    throw new TypeError("router must be a Router");
  }

  router.get("/health", (_req, res) => {
    sendJson(res, 200, { status: "ok" });
  });

  if (options.registerApi !== false) {
    const repository =
      options.repository ?? new MemoryRepository();
    const paymentGateway =
      options.paymentGateway ?? new MockPaymentGateway();
    const eventService =
      options.eventService ?? createEventService(repository);
    const waitlistService =
      options.waitlistService ??
      createWaitlistService(repository, options.clock ?? systemClock);
    const checkinService =
      options.checkinService ??
      createCheckinService(repository, {
        secret: options.ticketTokenSecret,
        clock: options.clock ?? systemClock,
      });
    const rateLimiter =
      options.rateLimiter ??
      createRateLimiter({
        limits: options.rateLimits,
        now: options.clock
          ? () => options.clock.now()
          : Date.now,
      });
    const bookingService =
      options.bookingService ??
      createBookingService(repository, paymentGateway, {
        clock: options.clock,
        waitlistService,
      });
    const authService =
      options.authService ??
      createAuthService(repository, { clock: options.clock });
    registerApiRoutes(
      router,
      eventService,
      bookingService,
      waitlistService,
      checkinService,
      rateLimiter,
      authService,
      options.clock ?? systemClock,
    );
    registerAuthRoutes(router, authService, repository, rateLimiter);
  }

  return http.createServer(async (req, res) => {
    applySecurityHeaders(res);
    try {
      const method = String(req.method ?? "GET").toUpperCase();
      const url = new URL(req.url ?? "/", "http://localhost");

      if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        req.body = await readJsonBody(req);
      }

      const handled = await router.handle(req, res);
      if (handled) return;

      if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
        sendError(res, 404, "NOT_FOUND", "Unknown API path");
        return;
      }

      if (method !== "GET" && method !== "HEAD") {
        sendError(res, 404, "NOT_FOUND", "Route not found");
        return;
      }

      let decodedPath;
      try {
        decodedPath = decodeURIComponent(url.pathname);
      } catch {
        sendError(res, 400, "BAD_REQUEST", "Invalid path");
        return;
      }

      const relativePath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
      if (relativePath.split("/").includes("..") || relativePath.includes("\\..\\")) {
        sendError(res, 403, "FORBIDDEN", "Path is outside the public directory");
        return;
      }
      const filePath = path.resolve(publicDir, relativePath);
      if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${path.sep}`)) {
        sendError(res, 403, "FORBIDDEN", "Path is outside the public directory");
        return;
      }

      try {
        const stat = await fs.stat(filePath);
        if (!stat.isFile()) throw new Error("Not a file");
        const content = await fs.readFile(filePath);
        res.statusCode = 200;
        res.setHeader(
          "Content-Type",
          MIME_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
        );
        res.setHeader("Content-Length", content.length);
        res.end(method === "HEAD" ? undefined : content);
      } catch (error) {
        if (error && error.code === "ENOENT" || error && error.code === "ENOTDIR") {
          if (options.spaFallback && method === "GET") {
            try {
              const indexPath = path.resolve(publicDir, "index.html");
              const indexContent = await fs.readFile(indexPath);
              res.statusCode = 200;
              res.setHeader("Content-Type", "text/html; charset=utf-8");
              res.setHeader("Content-Length", indexContent.length);
              res.end(indexContent);
              return;
            } catch {
              // Fall through to the standard 404 response.
            }
          }
          sendError(res, 404, "NOT_FOUND", "File not found");
        } else {
          sendError(res, 404, "NOT_FOUND", "File not found");
        }
      }
    } catch (error) {
      if (error instanceof DomainError) {
        const statusByCode = {
          VALIDATION: 400,
          BAD_JSON: 400,
          BAD_REQUEST: 400,
          NOT_FOUND: 404,
          SOLD_OUT: 409,
          INVALID_STATE: 409,
          CONFLICT: 409,
          INVALID_TRANSITION: 409,
          EVENT_STARTED: 409,
          BOOKING_EXPIRED: 409,
          NOT_SOLD_OUT: 409,
          ALREADY_ON_WAITLIST: 409,
          OFFER_EXPIRED: 409,
          INVALID: 400,
          WRONG_EVENT: 409,
          DUPLICATE: 409,
          RATE_LIMITED: 429,
          PAYMENT_DECLINED: 402,
          FORBIDDEN: 403,
          UNAUTHENTICATED: 401,
          INVALID_CREDENTIALS: 401,
          EMAIL_TAKEN: 409,
          USERNAME_TAKEN: 409,
          INVITE_INVALID: 400,
        };
        const statusCode = statusByCode[error.code] ?? 400;
        sendError(res, statusCode, error.code, error.message, error.details);
      } else {
        sendError(res, 500, "INTERNAL_ERROR", "An unexpected error occurred");
      }
    }
  });
}

export const createServer = createApp;
