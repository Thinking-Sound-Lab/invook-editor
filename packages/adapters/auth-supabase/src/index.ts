// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { DirectoryUser, IdentityDirectory, TokenVerifier } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export const packageId = "@invook/auth-supabase" as const;
export const adapterId = "auth-supabase" as const;
export const dependsOn = [portsPackageId] as const;

export function createSupabaseTokenVerifier(options: {
  readonly issuer: string;
  readonly audience: string;
  readonly jwks: JWTVerifyGetKey;
}): TokenVerifier {
  return {
    async verify(token) {
      try {
        const result = await jwtVerify(token, options.jwks, {
          issuer: options.issuer,
          audience: options.audience,
        });
        const userId = typeof result.payload.sub === "string" ? result.payload.sub : null;
        if (!userId) {
          return null;
        }
        const email = typeof result.payload.email === "string" ? result.payload.email : null;
        const clientId =
          typeof result.payload.client_id === "string" ? result.payload.client_id : null;
        const expiresAt = result.payload.exp
          ? new Date(result.payload.exp * 1000).toISOString()
          : new Date(0).toISOString();
        return { userId, email, clientId, audience: options.audience, expiresAt };
      } catch {
        return null;
      }
    },
  };
}

export function createRemoteSupabaseVerifier(options: {
  readonly issuer: string;
  readonly audience: string;
  readonly jwksUrl: string;
}): TokenVerifier {
  return createSupabaseTokenVerifier({
    ...options,
    jwks: createRemoteJWKSet(new URL(options.jwksUrl)),
  });
}

export function createSupabaseDirectory(
  fetchUser: (userId: string) => Promise<DirectoryUser | null>,
): IdentityDirectory {
  return { getUser: (userId) => fetchUser(userId) };
}
