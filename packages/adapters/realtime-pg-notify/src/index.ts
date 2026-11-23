// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { RealtimeBus } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";
import postgres from "postgres";

export const packageId = "@invook/realtime-pg-notify" as const;
export const adapterId = "realtime-pg-notify" as const;
export const dependsOn = [portsPackageId] as const;

export interface NotifyClient {
  listen(channel: string, onNotify: (payload: string) => void): Promise<void>;
  unlisten(channel: string): Promise<void>;
  notify(channel: string, payload: string): Promise<void>;
}

export function createPgNotifyBus(client: NotifyClient): RealtimeBus {
  const topics = new Map<string, Set<(payload: unknown) => void>>();
  return {
    async publish(message) {
      await client.notify(channel(message.topic), JSON.stringify(message.payload));
    },
    async subscribe(topic, listener) {
      const set = topics.get(topic) ?? new Set();
      const first = set.size === 0;
      set.add(listener);
      topics.set(topic, set);
      if (first) {
        await client.listen(channel(topic), (payload) => {
          const parsed = JSON.parse(payload) as unknown;
          for (const current of topics.get(topic) ?? []) {
            current(parsed);
          }
        });
      }
      return async () => {
        set.delete(listener);
        if (set.size === 0) {
          topics.delete(topic);
          await client.unlisten(channel(topic));
        }
      };
    },
  };
}

/**
 * LISTEN only works on a session-mode connection. Supabase's session pooler is
 * port 5432. Port 6543 is transaction mode: it drops the session, and with it
 * the subscription, after each statement. Milestone 0 did not measure the
 * pooler; this guard keeps the wrong port from looking like a working bus.
 */
export function assertSessionMode(connectionString: string): void {
  const host = connectionString.slice(connectionString.lastIndexOf("@") + 1);
  const port = /:(\d+)/.exec(host)?.[1] ?? "5432";
  if (port === "6543") {
    throw new Error(
      "LISTEN needs the Postgres session pooler on port 5432. Port 6543 is transaction mode and does not keep LISTEN.",
    );
  }
}

export function createPostgresNotify(
  connectionString: string,
): NotifyClient & { close(): Promise<void> } {
  assertSessionMode(connectionString);
  const sql = postgres(connectionString, { max: 1 });
  const stops = new Map<string, () => Promise<void>>();
  return {
    async listen(channelName, onNotify) {
      const subscription = await sql.listen(channelName, (payload) => onNotify(payload));
      stops.set(channelName, () => subscription.unlisten());
    },
    async unlisten(channelName) {
      const stop = stops.get(channelName);
      stops.delete(channelName);
      await stop?.();
    },
    async notify(channelName, payload) {
      await sql.notify(channelName, payload);
    },
    close: () => sql.end(),
  };
}

function channel(topic: string): string {
  return `invook_${topic.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}
