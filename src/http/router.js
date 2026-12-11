export class Router {
  constructor() {
    this.routes = [];
  }

  add(method, path, handler) {
    if (typeof method !== "string" || typeof path !== "string") {
      throw new TypeError("Router method and path must be strings");
    }
    if (typeof handler !== "function") {
      throw new TypeError("Router handler must be a function");
    }

    const segments = path.split("/").filter((segment) => segment !== "");
    this.routes.push({
      method: method.toUpperCase(),
      path,
      segments,
      handler,
    });
    return this;
  }

  register(method, path, handler) {
    return this.add(method, path, handler);
  }

  get(path, handler) {
    return this.add("GET", path, handler);
  }

  post(path, handler) {
    return this.add("POST", path, handler);
  }

  put(path, handler) {
    return this.add("PUT", path, handler);
  }

  patch(path, handler) {
    return this.add("PATCH", path, handler);
  }

  delete(path, handler) {
    return this.add("DELETE", path, handler);
  }

  match(method, pathname) {
    const actualSegments = String(pathname).split("/").filter((segment) => segment !== "");
    const normalizedMethod = String(method).toUpperCase();

    for (const route of this.routes) {
      if (route.method !== normalizedMethod) continue;
      if (route.segments.length !== actualSegments.length) continue;

      const params = {};
      let matches = true;
      for (let index = 0; index < route.segments.length; index += 1) {
        const expected = route.segments[index];
        if (expected.startsWith(":")) {
          params[expected.slice(1)] = decodeURIComponent(actualSegments[index]);
        } else if (expected !== actualSegments[index]) {
          matches = false;
          break;
        }
      }

      if (matches) {
        return { handler: route.handler, params };
      }
    }
    return null;
  }

  async handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const match = this.match(req.method, url.pathname);
    if (!match) return false;

    req.params = match.params;
    req.query = Object.fromEntries(url.searchParams.entries());
    await match.handler(req, res);
    return true;
  }
}

export function createRouter() {
  return new Router();
}
