<!--
SPDX-FileCopyrightText: 2026 Invook contributors
SPDX-License-Identifier: CC-BY-4.0
-->

# ADR 0022: Deploy with CDK into the default VPC and create no networking

- Status: accepted
- Date: 2026-11-23
- Source: design document, section 18.1

## Context

The operator asked for the account's default VPC and for Invook not to create subnets, NAT, or other networking.

## Decision

Infrastructure is AWS CDK in TypeScript. It looks up the default VPC in ap-south-1 and creates no networking. The design has to work with public subnets only.

## Consequences

`infra` is the package. The scaffold does not add `aws-cdk-lib` or run `cdk synth`, because there are no stacks and no credentials. The dependency rule already allows CDK only in `infra`.
