<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0030: Activity heartbeat and cancellation

Plan section 9.3 keeps a 2 minute `heartbeatTimeout`. The activity calls `heartbeat()` about once a minute. The Temporal TypeScript SDK forwards a heartbeat to the server at most every 80% of that timeout, about 96 seconds, however often the activity calls it. Each heartbeat that reaches the server is a billed Temporal action. A 10 minute chunk therefore bills about 6 heartbeats. A worker that dies is noticed within 2 minutes, and the chunk is handed to another attempt.

Cancellation does not wait for that heartbeat. Chunk activities set `cancellationType` to `TRY_CANCEL`, which is the SDK default and is named in the workflow so the choice is visible. `TRY_CANCEL` fails the activity call inside the workflow as soon as cancel is requested. The workflow then runs `cancelRender` in a scope that cannot itself be cancelled, and that step writes the cancel marker. The activity learns about the cancel only when its next heartbeat reaches the server, which can be about 96 seconds later. The render loop stops when it sees the marker, without waiting for that heartbeat.

The earlier draft of this record used a 30 second timeout so a cancel would arrive sooner. That traded a faster activity-side notification for about four times as many billed heartbeats, and it is not what section 9.3 specifies. The workflow-side cancel is prompt either way once `TRY_CANCEL` is set.

Cloud action totals are still estimates. Milestone 0 metered a local development server, not Temporal Cloud.
