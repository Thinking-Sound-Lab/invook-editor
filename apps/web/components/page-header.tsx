// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from "react";

/** Title row for an app page, in the website's headline face. */
export function PageHeader(props: {
  readonly title: string;
  readonly description?: string | undefined;
  readonly action?: ReactNode;
}) {
  return (
    <header className="flex items-end gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h1 className="truncate font-title text-[28px] leading-[1.1] tracking-[-0.025em] text-site-strong md:text-[34px]">
          {props.title}
        </h1>
        {props.description ? (
          <p className="text-[15px] text-pretty text-site-normal">{props.description}</p>
        ) : null}
      </div>
      {props.action}
    </header>
  );
}
