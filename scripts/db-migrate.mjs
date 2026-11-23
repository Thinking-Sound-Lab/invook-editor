#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(
  new URL("../packages/adapters/db-postgres/package.json", import.meta.url),
);
const postgres = require("postgres");

const adminUrl = process.env.INVOOK_DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
if (!adminUrl) {
  console.error("Set INVOOK_DATABASE_ADMIN_URL to a superuser Postgres URL, then re-run.");
  process.exit(1);
}

const directory = new URL("../supabase/migrations/", import.meta.url);
const files = readdirSync(directory)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const sql = postgres(adminUrl, { max: 1, onnotice: () => undefined });
try {
  for (const name of files) {
    await sql.unsafe(readFileSync(join(directory.pathname, name), "utf8"));
    console.log(`applied ${name}`);
  }
  if (process.env.INVOOK_LOCAL_DB === "1") {
    await sql.unsafe("ALTER ROLE invook_login WITH LOGIN PASSWORD 'invook'");
    console.log("invook_login can sign in on this local database");
  }
} finally {
  await sql.end({ timeout: 5 });
}
