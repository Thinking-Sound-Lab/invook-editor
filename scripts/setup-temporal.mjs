// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

console.error(`setup:temporal does not contact Temporal Cloud.

Local stand-in:
  temporal server start-dev
  TEMPORAL_ADDRESS=127.0.0.1:7233
  TEMPORAL_NAMESPACE=default
  node apps/worker/dist/bin.js

To verify Temporal Cloud, also supply:
  TEMPORAL_NAMESPACE   your namespace
  TEMPORAL_API_KEY     the namespace API key
  TEMPORAL_ADDRESS     the namespace gRPC address

This command exits without writing secrets or calling the network.`);
process.exitCode = 1;
