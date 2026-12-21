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
  if (!userColumns.has("username")) database.exec("ALTER TABLE users ADD COLUMN username TEXT");
  if (!userColumns.has("account_status")) {
    database.exec("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'");
  }
  database.exec(
    `UPDATE users
     SET username = lower('legacy_' || id)
     WHERE username IS NULL OR length(trim(username)) = 0`,
  );
  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique_idx
     ON users(lower(username)) WHERE username IS NOT NULL`,
  );
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email) WHERE email IS NOT NULL");

  const eventColumns = new Set(
    database.prepare("PRAGMA table_info(events)").all().map((column) => column.name),
  );
  if (!eventColumns.has("organizer_id")) {
    database.exec("ALTER TABLE events ADD COLUMN organizer_id TEXT");
  }
  if (!eventColumns.has("workspace_id")) {
    database.exec("ALTER TABLE events ADD COLUMN workspace_id TEXT");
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

  const legacyAccounts = database
    .prepare(
      `SELECT id, username, created_at
       FROM users
       WHERE email IS NOT NULL AND password_hash IS NOT NULL`,
    )
    .all();
  const insertWorkspace = database.prepare(
    `INSERT OR IGNORE INTO workspaces (id, name, owner_user_id, created_at)
     VALUES (?, ?, ?, ?)`,
  );
  const insertOwnerMembership = database.prepare(
    `INSERT OR IGNORE INTO workspace_memberships
      (id, workspace_id, user_id, event_id, role, status, created_by, created_at)
     VALUES (?, ?, ?, NULL, 'owner', 'active', ?, ?)`,
  );
  for (const account of legacyAccounts) {
    const workspaceId = `legacy-workspace-${account.id}`;
    const createdAt = account.created_at ?? new Date().toISOString();
    insertWorkspace.run(
      workspaceId,
      `${account.username}'s workspace`,
      account.id,
      createdAt,
    );
    insertOwnerMembership.run(
      `legacy-owner-${account.id}`,
      workspaceId,
      account.id,
      account.id,
      createdAt,
    );
  }
  database.exec(
    `UPDATE events
     SET workspace_id = (
       SELECT id FROM workspaces WHERE owner_user_id = events.organizer_id
     )
     WHERE workspace_id IS NULL AND organizer_id IS NOT NULL`,
  );
  return database;
}

export function getDefaultDatabasePath() {
  return defaultDatabasePath;
}
