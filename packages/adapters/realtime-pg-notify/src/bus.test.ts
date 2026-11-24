// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { realtimeBusContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import { createPgNotifyBus, type NotifyClient } from "./index.js";

describe("postgres notify bus", () => {
  it("delivers a payload to the topic subscriber", async () => {
    const listeners = new Map<string, (payload: string) => void>();
    const client: NotifyClient = {
      async listen(channel, onNotify) {
        listeners.set(channel, onNotify);
      },
      async unlisten(channel) {
        listeners.delete(channel);
      },
      async notify(channel, payload) {
        listeners.get(channel)?.(payload);
      },
    };
    const bus = createPgNotifyBus(client);
    await realtimeBusContract(bus);
    expect(listeners.size).toBe(0);
  });
});
