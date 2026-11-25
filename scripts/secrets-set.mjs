// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

console.error(`secrets:set does not write cloud secrets.

The local loop needs none of these. Sign-in and file storage, when hosted, need:
  DATABASE_URL
  INVOOK_SUPABASE_URL
  INVOOK_BUCKET

This command exits without writing secrets or calling the network.`);
process.exitCode = 1;
