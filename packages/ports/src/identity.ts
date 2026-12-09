// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Permission } from "@invook/schema";

export interface VerifiedToken {
  readonly userId: string;
  readonly email: string | null;
  readonly clientId: string | null;
  readonly audience: string;
  readonly expiresAt: string;
}

/** Checks a bearer token and returns the identity it names. Permissions are loaded separately. */
export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken | null>;
}

export interface DirectoryUser {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
}

export interface IdentityDirectory {
  getUser(userId: string): Promise<DirectoryUser | null>;
}

export interface Principal {
  readonly userId: string;
  readonly email: string | null;
  readonly clientId: string | null;
  readonly permissions: readonly Permission[];
  /**
   * oauth: an AI client signed in through Invook's authorization server, acting under a grant.
   * api-key: a key made on the Connect page, for the CLI and agents.
   * dev: the web app's local sign-in when Supabase is off (INVOOK_DEV only).
   */
  readonly tokenKind: "api-key" | "supabase" | "oauth" | "dev";
}
