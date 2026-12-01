import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import pg from "pg";
import { databaseName, resolveTestDatabaseUrl, TEST_RUNTIME_ROLE } from "./test-database.js";

/** Creates the isolated test database if needed and applies every committed migration to it. */
export default async function setup(): Promise<void> {
  const url = resolveTestDatabaseUrl();
  const name = databaseName(url); // validated by resolveTestDatabaseUrl: [a-z0-9_]+_test

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (existing.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }

  execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });

  // The API under test connects as a non-superuser member of leaf_root_runtime (created by the
  // migrations), so grants and row-level security are exercised exactly as in production.
  const owner = new pg.Client({ connectionString: url });
  await owner.connect();
  try {
    const { user, password } = TEST_RUNTIME_ROLE;
    const role = await owner.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [user]);
    if (role.rowCount === 0) await owner.query(`CREATE ROLE "${user}" LOGIN PASSWORD '${password}' NOSUPERUSER`);
    await owner.query(`GRANT leaf_root_runtime TO "${user}"`);
  } finally {
    await owner.end();
  }
}
