<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# Architecture decision records

These records start from the decisions in section 18.1 of the [design document](../design/platform-plan.md). Status is accepted. The date is 2026-11-23 unless a record says otherwise.

A later change to a port, the project document schema, the public tool contract, a security control, or the governance rules adds the next number. An ADR wins over the design document where they disagree. The current product is [0041](0041-talking-head-editor.md): a talking-head editor in the web app that makes the rough cut on upload and fixes it on a timeline. The rough cut also drops retakes with a language model ([0042](0042-retakes-with-a-language-model.md)), and exports run on the device's GPU with the server as the fallback ([0043](0043-export-on-the-device.md)). Captions and zooms are editable layers on the timeline, pinned to source time ([0045](0045-editable-layers.md)), held as items on generic layer tracks with presets as data ([0046](0046-tracks-and-items.md)). Text, motion written as code and templates are in [0047](0047-text-motion-and-templates.md). The same tools reach AI agents through the MCP servers and the CLI from [0039](0039-agent-first-mcp-and-cli.md). Agents sign in through [0040](0040-mcp-sign-in.md). The web app's stack is [0036](0036-web-app-nextjs-shadcn.md). The timeline tools began in [0037](0037-own-agent-harness.md). The chat in [0038](0038-agent-chat.md) was deleted. [0035](0035-cut-first-draft.md) still sets the upload limits. Hosted Invook sells three plans through Dodo Payments, measured in footage hours, and a server without billing keys limits nothing ([0050](0050-paid-plans-with-dodo-payments.md)).

| ADR                                                                                   | Title                                                                  |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [0003-self-host-first](0003-self-host-first.md)                                       | Self-host first, multi-user, no billing                                |
| [0004-apache-2-0](0004-apache-2-0.md)                                                 | Licence the project under Apache-2.0                                   |
| [0005-region-ap-south-1](0005-region-ap-south-1.md)                                   | Deploy in ap-south-1 with default CloudFront domains                   |
| [0006-supabase-and-s3](0006-supabase-and-s3.md)                                       | Supabase for data and auth, S3 for files                               |
| [0007-hosted-supabase](0007-hosted-supabase.md)                                       | Use hosted Supabase, and keep the data layer portable                  |
| [0012-solid-and-open-source-practice](0012-solid-and-open-source-practice.md)         | Apply SOLID and the open-source baseline from the first commit         |
| [0016-dco-and-maintainer-governance](0016-dco-and-maintainer-governance.md)           | Use the DCO and maintainer-led governance                              |
| [0020-dashboard-without-prompt-box](0020-dashboard-without-prompt-box.md)             | The dashboard connects an agent and shows videos                       |
| [0021-agent-connection-is-phase-one](0021-agent-connection-is-phase-one.md)           | Ship the agent connection in phase one                                 |
| [0023-marketing-site-nextjs](0023-marketing-site-nextjs.md)                           | Build the marketing site with Next.js static export                    |
| [0024-project-is-open-source](0024-project-is-open-source.md)                         | The whole project is open source                                       |
| [0025-defer-codeql-and-dependency-review](0025-defer-codeql-and-dependency-review.md) | Defer CodeQL and dependency review until the repository can run them   |
| [0026-project-document-schema](0026-project-document-schema.md)                       | Project document schema version 1                                      |
| [0027-ports-and-local-adapters](0027-ports-and-local-adapters.md)                     | Ports ship with a local adapter and a fake                             |
| [0028-public-tool-contract](0028-public-tool-contract.md)                             | One registry for MCP, REST and the CLI                                 |
| [0033-cut-chat](0033-cut-chat.md)                                                     | Cut a phone video in a chat                                            |
| [0035-cut-first-draft](0035-cut-first-draft.md)                                       | Draft a cut from the spoken words                                      |
| [0036-web-app-nextjs-shadcn](0036-web-app-nextjs-shadcn.md)                           | Build the web app with Next.js and the shadcn preset, hosted on Vercel |
| [0037-own-agent-harness](0037-own-agent-harness.md)                                   | Run our own editing agent on the AI SDK, editing a timeline            |
| [0038-agent-chat](0038-agent-chat.md)                                                 | Run the editing agent behind the Cut chat, on any configured model     |
| [0039-agent-first-mcp-and-cli](0039-agent-first-mcp-and-cli.md)                       | Agent first: the editing tools over MCP and the CLI                    |
| [0040-mcp-sign-in](0040-mcp-sign-in.md)                                               | Sign MCP clients in with Invook's own OAuth server                     |
| [0041-talking-head-editor](0041-talking-head-editor.md)                               | A talking-head editor in the web app                                   |
| [0042-retakes-with-a-language-model](0042-retakes-with-a-language-model.md)           | Cut retakes with a language model                                      |
| [0043-export-on-the-device](0043-export-on-the-device.md)                             | Export on the device's GPU, and render faster on the server            |
| [0044-premium-website](0044-premium-website.md)                                       | A neutral, premium look for the website and the app                    |
| [0045-editable-layers](0045-editable-layers.md)                                       | Editable layers on the timeline, starting with captions and zooms      |
| [0046-tracks-and-items](0046-tracks-and-items.md)                                     | Generic tracks and items, with presets as data                         |
| [0047-text-motion-and-templates](0047-text-motion-and-templates.md)                   | Text, motion code and templates                                        |
| [0048-sign-in-with-google](0048-sign-in-with-google.md)                               | Sign in with Google through Supabase                                   |
| [0049-tight-first-pass-in-story-order](0049-tight-first-pass-in-story-order.md)       | A tight first pass, in story order                                     |
| [0050-paid-plans-with-dodo-payments](0050-paid-plans-with-dodo-payments.md)           | Paid plans with Dodo Payments, measured in footage hours               |
| [0051-speed-pictures-and-sound](0051-speed-pictures-and-sound.md)                     | Speed, pictures and added sound                                        |
| [0052-host-on-aws](0052-host-on-aws.md)                                               | Host on AWS, with the web app as static files                          |
