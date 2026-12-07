// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type ErrorCode =
  | "E_CONFLICT"
  | "E_VALIDATION"
  | "E_NOT_FOUND"
  | "E_FORBIDDEN"
  | "E_UNAUTHORIZED"
  /** The person's plan does not cover this, or they have no plan (ADR 0049). */
  | "E_PAYMENT_REQUIRED";

export interface LintFinding {
  readonly severity: "error" | "warning";
  readonly path: string;
  readonly message: string;
}

export class InvookError extends Error {
  readonly code: ErrorCode;
  readonly lint: readonly LintFinding[];

  constructor(code: ErrorCode, message: string, lint: readonly LintFinding[] = []) {
    super(message);
    this.name = "InvookError";
    this.code = code;
    this.lint = lint;
  }
}
