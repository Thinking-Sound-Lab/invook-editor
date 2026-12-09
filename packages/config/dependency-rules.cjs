// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Dependency rules for section 13 of the design document.
 * Arrows in the layer diagram point from a module to the module it imports.
 * Apps are the only composition roots that may import an adapter.
 */

const domain = "^packages/(schema|renderer)/";

const adapterEntry = "^packages/adapters/[^/]+/src/index\\.ts$";

const cloudModule =
  "(^|/)node_modules/(@aws-sdk|aws-sdk|@supabase|@temporalio|drizzle-orm|aws-cdk-lib|constructs)(/|$)|^(?:@aws-sdk/|aws-sdk$|@supabase/|@temporalio/|drizzle-orm$|aws-cdk-lib|constructs$)";

/** @type {import("dependency-cruiser").IForbiddenRuleType[]} */
const forbidden = [
  {
    name: "domain-not-to-outer-layer",
    severity: "error",
    comment:
      "Domain and engine code imports no ports, application packages, adapters, apps or functions.",
    from: { path: domain },
    to: {
      path: "^packages/(ports|core|contract|adapters|testing|sdk|ui)/|^apps/|^functions/|^infra/",
    },
  },
  {
    name: "domain-not-to-cloud-sdk",
    severity: "error",
    comment: "AWS, Supabase, Temporal, Drizzle and CDK stay out of the domain.",
    from: { path: domain },
    to: { path: cloudModule },
  },
  {
    name: "domain-not-to-framework",
    severity: "error",
    comment: "The domain does not import an application framework.",
    from: { path: domain },
    to: {
      path: "(^|/)node_modules/(react|react-dom|hono|next)(/|$)|^(react|react-dom|hono|next)$",
    },
  },
  {
    name: "core-not-to-adapter",
    severity: "error",
    comment: "Core depends on ports, never on an adapter.",
    from: { path: "^packages/core/" },
    to: { path: adapterEntry },
  },
  {
    name: "core-not-to-app",
    severity: "error",
    from: { path: "^packages/core/" },
    to: { path: "^apps/|^functions/|^infra/" },
  },
  {
    name: "core-not-to-cloud-sdk",
    severity: "error",
    from: { path: "^packages/core/" },
    to: { path: cloudModule },
  },
  {
    name: "ports-only-to-domain",
    severity: "error",
    comment: "Ports are interfaces. They may depend on domain types and nothing outward.",
    from: { path: "^packages/ports/" },
    to: {
      path:
        "^packages/(core|contract|adapters|testing|sdk|ui)/|^apps/|^functions/|^infra/|" +
        cloudModule,
    },
  },
  {
    name: "only-apps-depend-on-adapters",
    severity: "error",
    comment: "Nothing points at an adapter except an app. An adapter may import its own modules.",
    from: { pathNot: "^apps/|^packages/adapters/" },
    to: { path: adapterEntry },
  },
  {
    name: "adapter-not-to-other-adapter",
    severity: "error",
    comment: "One adapter does not import another. Apps compose them.",
    from: { path: "^packages/adapters/([^/]+)/" },
    to: {
      path: "^packages/adapters/",
      pathNot: "^packages/adapters/$1/",
    },
  },
  {
    name: "adapter-not-to-core-or-app",
    severity: "error",
    from: { path: "^packages/adapters/" },
    to: { path: "^packages/(core|contract|sdk)/|^apps/|^functions/|^infra/" },
  },
  {
    name: "testing-not-to-implementations",
    severity: "error",
    from: { path: "^packages/testing/" },
    to: { path: "^packages/(adapters|core)/|^apps/|^functions/|" + cloudModule },
  },
  {
    name: "contract-not-to-runtime-edge",
    severity: "error",
    from: { path: "^packages/contract/" },
    to: { path: "^packages/(core|adapters|sdk)/|^apps/|^functions/" },
  },
  {
    name: "sdk-not-to-server",
    severity: "error",
    from: { path: "^packages/sdk/" },
    to: { path: "^packages/(core|adapters|ports)/|^apps/|^functions/" },
  },
  {
    name: "ui-not-to-server",
    severity: "error",
    from: { path: "^packages/ui/" },
    to: {
      path: "^packages/(schema|renderer|core|ports|adapters|contract|sdk)/|^apps/",
    },
  },
  {
    name: "apps-not-to-other-apps",
    severity: "error",
    from: { path: "^apps/([^/]+)/" },
    to: { path: "^apps/", pathNot: "^apps/$1/" },
  },
  {
    name: "aws-sdk-only-in-aws-adapters",
    severity: "error",
    from: {
      pathNot: "^packages/adapters/storage-s3/",
    },
    to: { path: "(^|/)node_modules/(@aws-sdk|aws-sdk)(/|$)|^(@aws-sdk/|aws-sdk$)" },
  },
  {
    name: "temporal-sdk-only-in-workflow-adapter",
    severity: "error",
    from: { pathNot: "^packages/adapters/workflow-temporal/" },
    to: { path: "(^|/)node_modules/@temporalio/|^@temporalio/" },
  },
  {
    name: "supabase-sdk-only-in-auth-and-web",
    severity: "error",
    comment: "supabase-js is for Auth in its adapter and for sign-in in the web app.",
    from: { pathNot: "^packages/adapters/auth-supabase/|^apps/web/" },
    to: { path: "(^|/)node_modules/@supabase/|^@supabase/" },
  },
  {
    name: "dodo-sdk-only-in-billing-adapter",
    severity: "error",
    comment: "Dodo Payments is reached through the BillingProvider port (ADR 0050).",
    from: { pathNot: "^packages/adapters/billing-dodo/" },
    to: { path: "(^|/)node_modules/dodopayments(/|$)|^dodopayments$" },
  },
  {
    name: "drizzle-only-in-db-adapter",
    severity: "error",
    from: { pathNot: "^packages/adapters/db-postgres/" },
    to: { path: "(^|/)node_modules/drizzle-orm(/|$)|^drizzle-orm$" },
  },
  {
    name: "cdk-only-in-infra",
    severity: "error",
    from: { pathNot: "^infra/" },
    to: { path: "(^|/)node_modules/(aws-cdk-lib|constructs)(/|$)|^(aws-cdk-lib|constructs)$" },
  },
  {
    name: "no-circular",
    severity: "error",
    from: {},
    to: { circular: true },
  },
  {
    name: "not-to-unresolvable",
    severity: "error",
    from: {},
    to: { dependencyTypes: ["unknown"] },
  },
  {
    name: "not-to-dev-dep",
    severity: "error",
    comment:
      "Production modules do not import a devDependency. Tests may. A peer that is also installed for local builds is allowed.",
    from: { pathNot: "\\.test\\.tsx?$" },
    to: {
      dependencyTypes: ["npm-dev"],
      dependencyTypesNot: ["npm-peer"],
    },
  },
];

exports.forbidden = forbidden;
