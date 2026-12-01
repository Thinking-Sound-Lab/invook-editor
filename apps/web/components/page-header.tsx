// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from "react";
import { LogoMark } from "@/components/logo";

/** Title row for an app page. On phones it also carries the logo, which the rail holds on large screens. */
export function PageHeader(props: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: ReactNode;
}) {
  return (
    <header className="flex items-center gap-3">
      <LogoMark className="lg:hidden" />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">{props.title}</h1>
        {props.description ? (
          <p className="truncate text-sm text-muted-foreground">{props.description}</p>
        ) : null}
      </div>
      {props.action}
    </header>
  );
}
