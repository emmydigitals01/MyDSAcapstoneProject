import { pathToFileURL } from "node:url";
import { getConfig } from "./config.js";
import { createApp } from "./http/app.js";
import { openDatabase } from "./db/connection.js";
import { SQLiteRepository } from "./repositories/sqlite.js";
import { runMaintenance } from "./jobs/maintenance.js";
import { systemClock } from "./lib/clock.js";

export function startServer(options = {}) {
  const config = options.config ?? getConfig();
  let database = options.database ?? null;
  let server = options.server ?? null;
  let maintenanceRepository = options.appOptions?.repository ?? null;

  if (!server) {
    const appOptions = { ...options.appOptions };
    if (options.publicDir || config.publicDir) {
      appOptions.publicDir = options.publicDir ?? config.publicDir;
      appOptions.spaFallback = true;
    }
    if (!appOptions.repository) {
      database ??= openDatabase(options.databasePath);
      appOptions.repository = new SQLiteRepository(database);
    }
    maintenanceRepository = appOptions.repository;
    server = createApp(appOptions);
  }

  server.listen(config.port, () => {
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : config.port;
    console.log(`Server listening on http://localhost:${port}`);
  });

  if (!options.disableMaintenanceJob) {
    if (maintenanceRepository) {
      const interval = setInterval(() => {
        runMaintenance(maintenanceRepository, options.clock ?? systemClock).catch((error) => {
          console.error("Maintenance job failed:", error);
        });
      }, options.maintenanceIntervalMs ?? 30 * 1000);
      server.once("close", () => clearInterval(interval));
    }
  }

  if (database && options.closeDatabaseOnServerClose !== false) {
    server.once("close", () => database.close());
  }

  return server;
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  startServer();
}
