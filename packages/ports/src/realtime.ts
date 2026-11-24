// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export interface RealtimeMessage {
  readonly topic: string;
  readonly payload: unknown;
}

export interface RealtimeBus {
  publish(message: RealtimeMessage): Promise<void>;
  subscribe(topic: string, listener: (payload: unknown) => void): Promise<() => Promise<void>>;
}
