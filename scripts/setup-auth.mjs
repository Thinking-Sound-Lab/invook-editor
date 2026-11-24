// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

console.error(`setup:auth does not contact Supabase.

The section 5.2 thin authorization server was not chosen. The API stays a
protected resource and verifies Supabase access tokens itself.

Local stand-in:
  npx supabase start
  # then set SUPABASE_URL and point the API at the local JWKS

To verify the hosted adapter, supply:
  SUPABASE_URL              project URL
  SUPABASE_SERVICE_ROLE_KEY service role, only on a machine you control
  INVOOK_SUPABASE_JWKS_URL  the project's JWKS
  INVOOK_JWT_AUDIENCE       usually "authenticated", or the MCP resource URL

This command exits without writing secrets or calling the network.`);
process.exitCode = 1;
