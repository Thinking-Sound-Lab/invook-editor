// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as tables from "./schema.js";

export type Database = PostgresJsDatabase<typeof tables>;

/** Who the current transaction is. User requests are subject to row-level security. */
export type Actor =
  { readonly kind: "system" } | { readonly kind: "user"; readonly userId: string };

/**
 * Opens a transaction, switches role, and sets the JWT claims the policies read.
 * SET LOCAL lasts until the transaction ends, so a pooled connection cannot leak
 * one user's identity into the next request.
 */
export async function withActor<T>(
  db: Database,
  actor: Actor,
  fn: (tx: Database) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const scoped = tx as unknown as Database;
    if (actor.kind === "user") {
      const claims = JSON.stringify({ sub: actor.userId, role: "authenticated" });
      await scoped.execute(sql`select set_config('request.jwt.claims', ${claims}, true)`);
      await scoped.execute(sql`select set_config('request.jwt.claim.sub', ${actor.userId}, true)`);
      // Not Supabase's `authenticated`, which its Data API hands to anyone signed in (ADR 0049).
      await scoped.execute(sql`set local role invook_user`);
    } else {
      await scoped.execute(sql`set local role invook_system`);
    }
    return fn(scoped);
  });
}
