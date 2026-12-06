// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { listenOptions } from "./serve.js";
import { localSupabaseVerifier } from "./services.js";

describe("listenOptions", () => {
  it("binds the dev server to loopback", async () => {
    expect(listenOptions(3000, { INVOOK_DEV: "1" })).toEqual({
      hostname: "127.0.0.1",
      port: 3000,
    });
    const server = serve({
      fetch: new Hono().fetch,
      ...listenOptions(0, { INVOOK_DEV: "1" }),
    });
    await new Promise<void>((resolve, reject) => {
      server.once("listening", () => resolve());
      server.once("error", reject);
    });
    expect(server.address()).toMatchObject({ address: "127.0.0.1" });
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("does not pin a hostname when dev mode is off", () => {
    expect(listenOptions(3000, {})).toEqual({ port: 3000 });
  });
});

describe("localSupabaseVerifier", () => {
  it("checks Supabase user tokens only when a project is named", () => {
    expect(localSupabaseVerifier({})).toBeNull();
    expect(localSupabaseVerifier({ SUPABASE_URL: "https://abc.supabase.co/" })).toEqual({
      issuer: "https://abc.supabase.co/auth/v1",
      audience: "authenticated",
      jwksUrl: "https://abc.supabase.co/auth/v1/.well-known/jwks.json",
    });
    expect(
      localSupabaseVerifier({
        SUPABASE_URL: "http://127.0.0.1:54321",
        INVOOK_JWT_AUDIENCE: "custom",
        INVOOK_SUPABASE_JWKS_URL: "http://127.0.0.1:54321/keys",
      }),
    ).toMatchObject({ audience: "custom", jwksUrl: "http://127.0.0.1:54321/keys" });
  });
});
