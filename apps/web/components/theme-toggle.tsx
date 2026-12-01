// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@invook/ui/components/button";
import { cn } from "@invook/ui/lib/utils";
import { useHydrated } from "@/hooks/use-hydrated";

/** One button that flips between light and dark. */
export function ThemeToggle(props: { readonly className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useHydrated();
  const dark = hydrated && resolvedTheme === "dark";
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={props.className}
      aria-label={dark ? "Use light theme" : "Use dark theme"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

const choices = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

/** Light, dark, or follow the device. */
export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
      {choices.map((choice) => {
        const selected = hydrated && theme === choice.value;
        return (
          <button
            key={choice.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(choice.value)}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-lg border border-border px-3 py-3 text-sm transition-colors hover:bg-muted",
              selected && "border-primary bg-primary/10 font-medium",
            )}
          >
            <choice.icon className="size-4" />
            {choice.label}
          </button>
        );
      })}
    </div>
  );
}
