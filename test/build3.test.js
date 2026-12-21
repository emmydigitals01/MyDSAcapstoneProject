import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { DomainError } from "../src/domain/errors.js";
import {
  STATES,
  ALLOWED_TRANSITIONS,
  canTransition,
  assertTransition,
} from "../src/domain/bookingStateMachine.js";
import { Router } from "../src/http/router.js";
import { createApp, sendJson } from "../src/http/app.js";
import { getConfig } from "../src/config.js";
import { getTokenSecret } from "../src/lib/token.js";

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function request(port, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: options.path ?? "/",
        method: options.method ?? "GET",
        headers: options.headers,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.once("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

test("booking state machine lists all five states", () => {
  assert.deepEqual(STATES, [
    "pending",
    "paid",
    "cancelled",
    "refunded",
    "checked_in",
  ]);
});

test("every allowed booking move succeeds", () => {
  for (const [from, destinations] of Object.entries(ALLOWED_TRANSITIONS)) {
    for (const to of destinations) {
      assert.equal(canTransition(from, to), true);
      assert.equal(assertTransition(from, to), to);
    }
  }
});

test("every illegal and unknown booking move throws INVALID_TRANSITION", () => {
  for (const from of [...STATES, "unknown"]) {
    for (const to of [...STATES, "unknown"]) {
      if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
        assert.equal(canTransition(from, to), false);
        assert.throws(
          () => assertTransition(from, to),
          (error) =>
            error instanceof DomainError &&
            error.code === "INVALID_TRANSITION",
        );
      }
    }
  }
});

test("router matches method, exact path, and named parameters", async () => {
  const router = new Router();
  router.get("/events/:eventId", (_req, res) => {
    sendJson(res, 200, { eventId: _req.params.eventId });
  });

  assert.equal(router.match("POST", "/events/123"), null);
  const match = router.match("GET", "/events/123");
  assert.equal(match.params.eventId, "123");
  assert.equal(typeof match.handler, "function");

  const server = createApp({ router });
  const port = await listen(server);
  try {
    const response = await request(port, { path: "/events/123" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { eventId: "123" });
  } finally {
    await close(server);
  }
});

test("unknown /api paths return the standard JSON 404 shape", async () => {
  const server = createApp();
  const port = await listen(server);
  try {
    const response = await request(port, { path: "/api/missing" });
    assert.equal(response.statusCode, 404);
    assert.deepEqual(JSON.parse(response.body), {
      error: { code: "NOT_FOUND", message: "Unknown API path" },
    });
  } finally {
    await close(server);
  }
});

test("bad JSON returns the standard JSON 400 shape", async () => {
  const server = createApp();
  const port = await listen(server);
  try {
    const response = await request(port, {
      path: "/api/test",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    assert.equal(response.statusCode, 400);
    const body = JSON.parse(response.body);
    assert.equal(body.error.code, "BAD_JSON");
    assert.equal(typeof body.error.message, "string");
  } finally {
    await close(server);
  }
});

test("static files are served and path traversal is refused", async () => {
  const server = createApp();
  const port = await listen(server);
  try {
    const response = await request(port, { path: "/" });
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /Event Ticketing/);

    const traversal = await request(port, { path: "/..%2fpackage.json" });
    assert.equal(traversal.statusCode, 403);
  } finally {
    await close(server);
  }
});

test("GET /health is reachable by one real HTTP request", async () => {
  const server = createApp();
  const port = await listen(server);
  try {
    const response = await request(port, { path: "/health" });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body), { status: "ok" });
  } finally {
    await close(server);
  }
});

test("config uses PORT and defaults to 3000", () => {
  assert.deepEqual(getConfig({}), { port: 3000 });
  assert.deepEqual(getConfig({ PORT: "4567" }), { port: 4567 });
  assert.deepEqual(
    getConfig({ PORT: "4567", PUBLIC_DIR: "vite-project/dist" }),
    { port: 4567, publicDir: "vite-project/dist" },
  );
  assert.throws(() => getConfig({ PORT: "not-a-port" }), /PORT/);
});

test("React SPA routes fall back to index and production login secrets are required", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "event-ticketing-spa-"));
  fs.writeFileSync(path.join(tempDir, "index.html"), "<div>React App</div>");
  const server = createApp({ publicDir: tempDir, spaFallback: true });
  const port = await listen(server);
  try {
    const response = await request(port, { path: "/tickets" });
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /React App/);
  } finally {
    await close(server);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  const previous = process.env.NODE_ENV;
  const previousTokenSecret = process.env.TOKEN_SECRET;
  process.env.NODE_ENV = "production";
  delete process.env.TOKEN_SECRET;
  try {
    assert.throws(() => getTokenSecret(), /TOKEN_SECRET/);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
    if (previousTokenSecret === undefined) delete process.env.TOKEN_SECRET;
    else process.env.TOKEN_SECRET = previousTokenSecret;
  }
});
