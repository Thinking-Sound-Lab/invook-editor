// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

console.error(`secrets:set does not write cloud secrets.

The local loop needs none of these. A hosted deploy, later, needs:
  AWS_REGION
  AWS_ACCESS_KEY_ID
  AWS_SECRET_ACCESS_KEY
  INVOOK_BUCKET
  DATABASE_URL
  INVOOK_SUPABASE_URL
  TEMPORAL_ADDRESS
  TEMPORAL_NAMESPACE
  TEMPORAL_API_KEY

This command exits without writing secrets or calling the network.`);
process.exitCode = 1;
