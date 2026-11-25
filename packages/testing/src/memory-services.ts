// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { IdentityDirectory, TokenVerifier } from "@invook/ports";

export function createFixedUserVerifier(input: {
  readonly token: string;
  readonly userId: string;
  readonly email: string | null;
  readonly clientId: string | null;
  readonly audience: string;
}): TokenVerifier {
  return {
    async verify(token) {
      if (token !== input.token) {
        return null;
      }
      return {
        userId: input.userId,
        email: input.email,
        clientId: input.clientId,
        audience: input.audience,
        expiresAt: "2099-01-01T00:00:00.000Z",
      };
    },
  };
}

export function createFixedDirectory(input: {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
}): IdentityDirectory {
  return {
    async getUser(userId) {
      if (userId !== input.id) {
        return null;
      }
      return input;
    },
  };
}
