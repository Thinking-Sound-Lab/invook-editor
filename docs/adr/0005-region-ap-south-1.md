<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0005: Deploy in ap-south-1 with default CloudFront domains

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The operator asked for Mumbai, and for CloudFront's default domains so a custom domain is optional.

## Decision

AWS resources are in ap-south-1. CloudFront uses its default domain. A custom domain is optional.

## Consequences

Supabase is the hosted Mumbai project. Temporal's namespace is in ap-south-1. Prices and service limits in the design document are for that region.
