import { mkdirSync } from "node:fs";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(moduleDirectory, "schema.sql");
const defaultDatabasePath = path.resolve(moduleDirectory, "../../data/ticketing.sqlite");

export function openDatabase(databasePath = defaultDatabasePath) {
  const resolvedPath =
    databasePath === ":memory:" ? databasePath : path.resolve(databasePath);

  if (resolvedPath !== ":memory:") {
    mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const database = new DatabaseSync(resolvedPath);
  database.exec(readFileSync(schemaPath, "utf8"));
  database.exec("PRAGMA foreign_keys = ON");
  const userColumns = new Set(
    database.prepare("PRAGMA table_info(users)").all().map((column) => column.name),
  );
  if (!userColumns.has("email")) database.exec("ALTER TABLE users ADD COLUMN email TEXT");
  if (!userColumns.has("password_hash")) database.exec("ALTER TABLE users ADD COLUMN password_hash TEXT");
  if (!userColumns.has("role")) {
    database.exec("ALTER TABLE users ADD COLUMN role TEXT");
  }
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL");

  const eventColumns = new Set(
    database.prepare("PRAGMA table_info(events)").all().map((column) => column.name),
  );
  if (!eventColumns.has("organizer_id")) {
    database.exec("ALTER TABLE events ADD COLUMN organizer_id TEXT");
  }
  const bookingColumns = new Set(
    database.prepare("PRAGMA table_info(bookings)").all().map((column) => column.name),
  );
  if (!bookingColumns.has("created_at")) {
    database.exec("ALTER TABLE bookings ADD COLUMN created_at TEXT");
  }
  if (!bookingColumns.has("cancellation_reason")) {
    database.exec("ALTER TABLE bookings ADD COLUMN cancellation_reason TEXT");
  }
  if (!bookingColumns.has("checked_in_at")) {
    database.exec("ALTER TABLE bookings ADD COLUMN checked_in_at TEXT");
  }
  if (!bookingColumns.has("checked_in_by")) {
    database.exec("ALTER TABLE bookings ADD COLUMN checked_in_by TEXT");
  }
  return database;
}

export function getDefaultDatabasePath() {
  return defaultDatabasePath;
}
