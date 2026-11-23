// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/contract" as const;
export const dependsOn = [schemaPackageId] as const;

export { authoringGuide, makeVideoPrompt } from "./guide.js";
export {
  matchRest,
  operationByName,
  operationByTool,
  operations,
  publicClipSchema,
  publicOperationSchema,
} from "./registry.js";
export type {
  OperationDefinition,
  OperationName,
  PublicClip,
  PublicOperation,
} from "./registry.js";
