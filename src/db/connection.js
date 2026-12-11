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
  return database;
}

export function getDefaultDatabasePath() {
  return defaultDatabasePath;
}
