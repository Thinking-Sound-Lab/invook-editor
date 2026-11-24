<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Architecture decision records

These records start from the decisions in section 18.1 of the [design document](../design/platform-plan.md). Status is accepted. The date is 2026-11-23.

A later change to a port, the project document schema, the scene authoring API, the public tool contract, a security control, or the governance rules adds the next number. An ADR wins over the design document where they disagree.

| ADR                                                                                   | Title                                                                   |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [0001-build-our-own-engine](0001-build-our-own-engine.md)                             | Build Invook's own engine                                               |
| [0002-no-gsap](0002-no-gsap.md)                                                       | Scenes stay on OSI-licensed building blocks                             |
| [0003-self-host-first](0003-self-host-first.md)                                       | Self-host first, multi-user, no billing                                 |
| [0004-apache-2-0](0004-apache-2-0.md)                                                 | Licence the project under Apache-2.0                                    |
| [0005-region-ap-south-1](0005-region-ap-south-1.md)                                   | Deploy in ap-south-1 with default CloudFront domains                    |
| [0006-supabase-and-s3](0006-supabase-and-s3.md)                                       | Supabase for data and auth, S3 for files                                |
| [0007-hosted-supabase](0007-hosted-supabase.md)                                       | Use hosted Supabase, and keep the data layer portable                   |
| [0008-temporal-cloud](0008-temporal-cloud.md)                                         | Use Temporal Cloud as the workflow engine                               |
| [0009-view-only-timeline](0009-view-only-timeline.md)                                 | The first release has a view-only timeline                              |
| [0010-no-hosted-sandboxes](0010-no-hosted-sandboxes.md)                               | Do not adopt a hosted sandbox service                                   |
| [0011-external-frames](0011-external-frames.md)                                       | Accept frames made outside Invook                                       |
| [0012-solid-and-open-source-practice](0012-solid-and-open-source-practice.md)         | Apply SOLID and the open-source baseline from the first commit          |
| [0013-separate-worker-service](0013-separate-worker-service.md)                       | Run the worker as its own service from the same image                   |
| [0014-temporal-for-background-jobs](0014-temporal-for-background-jobs.md)             | Run ingest, URL import, and transcription on Temporal                   |
| [0015-temporal-api-key-auth](0015-temporal-api-key-auth.md)                           | Authenticate to Temporal Cloud with a namespace API key                 |
| [0016-dco-and-maintainer-governance](0016-dco-and-maintainer-governance.md)           | Use the DCO and maintainer-led governance                               |
| [0017-image-sequences-and-alpha-proxies](0017-image-sequences-and-alpha-proxies.md)   | Upload image sequences as one archive and preview alpha through a proxy |
| [0018-sse-live-preview](0018-sse-live-preview.md)                                     | Sync the live preview over Invook's own SSE channel                     |
| [0019-cpu-rendering](0019-cpu-rendering.md)                                           | Render on CPU                                                           |
| [0020-dashboard-without-prompt-box](0020-dashboard-without-prompt-box.md)             | The dashboard connects an agent and shows videos                        |
| [0021-agent-connection-is-phase-one](0021-agent-connection-is-phase-one.md)           | Ship the agent connection in phase one                                  |
| [0022-cdk-default-vpc](0022-cdk-default-vpc.md)                                       | Deploy with CDK into the default VPC and create no networking           |
| [0023-marketing-site-nextjs](0023-marketing-site-nextjs.md)                           | Build the marketing site with Next.js static export                     |
| [0024-project-is-open-source](0024-project-is-open-source.md)                         | The whole project is open source                                        |
| [0025-defer-codeql-and-dependency-review](0025-defer-codeql-and-dependency-review.md) | Defer CodeQL and dependency review until the repository can run them    |
| [0026-project-document-schema](0026-project-document-schema.md)                       | Project document schema version 1                                       |
| [0027-ports-and-local-adapters](0027-ports-and-local-adapters.md)                     | Ports ship with a local adapter and a fake                              |
| [0028-public-tool-contract](0028-public-tool-contract.md)                             | One registry for MCP, REST and the CLI                                  |
| [0029-schematic-frame-stand-in](0029-schematic-frame-stand-in.md)                     | Schematic frame stand-in until the engine renderer lands                |
| [0030-activity-heartbeat](0030-activity-heartbeat.md)                                 | Two-minute heartbeat timeout and TRY_CANCEL cancellation                |
| [0031-ingest-artifacts](0031-ingest-artifacts.md)                                     | Ingest returns the proxy, the soundtrack and the frames                 |
| [0032-preview-read-and-sandbox](0032-preview-read-and-sandbox.md)                     | Preview read access and the composition sandbox                         |
| [0033-cut-chat](0033-cut-chat.md)                                                     | Cut a phone video in a chat                                             |
| [0034-cut-transcript](0034-cut-transcript.md)                                         | Transcribe words before a chat cut                                      |
