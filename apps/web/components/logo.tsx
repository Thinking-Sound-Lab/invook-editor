// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Scissors } from "lucide-react";
import { cn } from "@invook/ui/lib/utils";

export function LogoMark(props: { readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground",
        props.className,
      )}
    >
      <Scissors className="size-4" />
    </span>
  );
}

export function Logo(props: { readonly className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 font-semibold tracking-tight", props.className)}>
      <LogoMark />
      <span className="text-lg">Invook</span>
    </span>
  );
}
