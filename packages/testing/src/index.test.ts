// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, it } from "vitest";
import {
  billingReposContract,
  createMemoryFootageRepo,
  createMemorySubscriptionRepo,
} from "./index.js";

describe("@invook/testing", () => {
  it("keeps plans and footage in memory like Postgres does", async () => {
    await billingReposContract(createMemorySubscriptionRepo(), createMemoryFootageRepo());
  });
});
