// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/db-postgres" as const;
export const adapterId = "db-postgres" as const;
export const dependsOn = [portsPackageId] as const;

export {
  createPostgresGateway,
  createPostgresRepositories,
  createRepositories,
  execSql,
} from "./repositories.js";
export type { Actor, Database, Repositories } from "./repositories.js";
