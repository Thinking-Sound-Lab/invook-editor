// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  adapterId,
  createSupabaseDirectory,
  createSupabaseTokenVerifier,
  dependsOn,
  packageId,
} from "./index.js";

describe("@invook/auth-supabase", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/auth-supabase");
    expect([...dependsOn]).toEqual(["@invook/ports"]);
    expect(adapterId).toBe("auth-supabase");
  });

  it("verifies a local Supabase-shaped JWT and refuses another", async () => {
    const keys = await generateKeyPair("RS256");
    const jwk = await exportJWK(keys.publicKey);
    jwk.kid = "local";
    jwk.alg = "RS256";
    const verifier = createSupabaseTokenVerifier({
      issuer: "http://127.0.0.1:54321/auth/v1",
      audience: "authenticated",
      jwks: createLocalJWKSet({ keys: [jwk] }),
    });
    const token = await new SignJWT({ email: "a@example.com", client_id: "mcp" })
      .setProtectedHeader({ alg: "RS256", kid: "local" })
      .setSubject("user_1")
      .setIssuer("http://127.0.0.1:54321/auth/v1")
      .setAudience("authenticated")
      .setExpirationTime("2h")
      .sign(keys.privateKey);
    expect((await verifier.verify(token))?.userId).toBe("user_1");
    expect(await verifier.verify("nope")).toBeNull();
    const directory = createSupabaseDirectory(async (id) =>
      id === "user_1" ? { id, email: "a@example.com", displayName: "A" } : null,
    );
    expect((await directory.getUser("user_1"))?.email).toBe("a@example.com");
  });
});
