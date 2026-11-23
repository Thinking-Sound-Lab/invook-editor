// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as playerPackageId } from "@invook/player";
import { packageId as sdkPackageId } from "@invook/sdk";
import { packageId as uiPackageId } from "@invook/ui";

export const composition = {
  shell: "web",
  dependsOn: [uiPackageId, sdkPackageId, playerPackageId],
} as const;
