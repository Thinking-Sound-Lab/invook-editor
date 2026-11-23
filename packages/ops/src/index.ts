// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/ops" as const;
export const dependsOn = [schemaPackageId] as const;

export { describeActivity, formatTimecode } from "./activity.js";
export { applyOperations } from "./apply.js";
export type {
  ApplyFailure,
  ApplyOutcome,
  ApplySuccess,
  DocumentOperation,
  OpResult,
} from "./operations.js";
