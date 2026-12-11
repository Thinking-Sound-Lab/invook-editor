// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** A value in a log line. Fields left undefined are not written. */
export type LogValue = string | number | boolean | null | undefined;
export type LogFields = Readonly<Record<string, LogValue>>;

/**
 * The API's logs: one JSON object per line, on stdout, and on stderr for
 * errors. On AWS the container's log driver sends each line to CloudWatch
 * Logs, where Logs Insights reads the fields (docs/deploy.md); in Docker,
 * `docker compose logs api` shows them. Every part of the API that logs is
 * handed one; none makes its own.
 */
export interface Logger {
  info(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export type Level = "info" | "error";

/** Writes nothing. Tests hand it to the parts of the API whose lines they do not read. */
export const silentLogger: Logger = {
  info: () => undefined,
  error: () => undefined,
};

/** Lines as JSON, each passed to `write` with its level, stamped with `now`. */
export function jsonLogger(write: (line: string, level: Level) => void, now: () => Date): Logger {
  const emit = (level: Level, event: string, fields: LogFields = {}) => {
    const line: Record<string, LogValue> = { time: now().toISOString(), level, event };
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && !(key in line)) {
        line[key] = value;
      }
    }
    write(JSON.stringify(line), level);
  };
  return {
    info: (event, fields) => emit("info", event, fields),
    error: (event, fields) => emit("error", event, fields),
  };
}

/** Info lines to stdout, error lines to stderr: what the container's log driver reads. */
export function writeToProcess(line: string, level: Level): void {
  (level === "error" ? process.stderr : process.stdout).write(`${line}\n`);
}

/** An error's message and stack, for an error line. */
export function errorFields(error: unknown): LogFields {
  return error instanceof Error
    ? { error: error.message, stack: error.stack }
    : { error: String(error) };
}

/** Whole milliseconds since `started`, a `performance.now()` reading. */
export function elapsed(started: number): number {
  return Math.round(performance.now() - started);
}
