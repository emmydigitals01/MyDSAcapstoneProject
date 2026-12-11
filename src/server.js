import { pathToFileURL } from "node:url";
import { getConfig } from "./config.js";
import { createApp } from "./http/app.js";

export function startServer(options = {}) {
  const config = options.config ?? getConfig();
  const server = options.server ?? createApp(options.appOptions);

  server.listen(config.port, () => {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : config.port;
    console.log(`Server listening on http://localhost:${port}`);
  });

  return server;
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  startServer();
}
