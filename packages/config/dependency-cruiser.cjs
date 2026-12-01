// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

const { forbidden } = require("./dependency-rules.cjs");

// Own build output, fixtures and declaration files stay out of the graph.
// A published package often resolves inside node_modules/.../dist. Matching
// every "dist" directory drops that edge, so the rules never see it.
const notInNodeModules = "^(?!.*(?:^|/)node_modules(?:/|$))";
const ownTreeOnly = `${notInNodeModules}.*(?:^|/)(?:fixtures|dist|coverage|\\.next|out)(?:/|$)|${notInNodeModules}.*\\.d\\.ts$`;

/** @type {import("dependency-cruiser").IConfiguration} */
module.exports = {
  forbidden,
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: ownTreeOnly,
    },
    tsPreCompilationDeps: true,
    // The web app's tsconfig holds the only path aliases in the tree: `@/*` for
    // the Next.js app and `@invook/ui/*` for shadcn components.
    tsConfig: { fileName: "apps/web/tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["development", "import", "default"],
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"],
    },
  },
};
