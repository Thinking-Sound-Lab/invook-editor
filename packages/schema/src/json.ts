// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type JsonValue =
  null | string | number | boolean | JsonValue[] | { readonly [key: string]: JsonValue };
