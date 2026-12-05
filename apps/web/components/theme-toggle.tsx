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

/** Light, dark, or follow the device, each shown as a small picture of the app. */
export function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const hydrated = useHydrated();
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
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
              "group flex flex-col gap-2.5 rounded-lg p-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-site-brand",
            )}
          >
            <span
              className={cn(
                "relative block aspect-[4/3] overflow-hidden rounded-md ring-1 transition-shadow",
                selected
                  ? "ring-2 ring-site-brand"
                  : "ring-site-line group-hover:ring-site-line-strong",
              )}
            >
              {choice.value === "system" ? (
                <>
                  <ThemePreview dark={false} />
                  <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">
                    <ThemePreview dark />
                  </span>
                </>
              ) : (
                <ThemePreview dark={choice.value === "dark"} />
              )}
            </span>
            <span className="flex items-center gap-1.5 px-0.5 text-[13.5px] font-medium text-site-strong">
              <choice.icon className="size-3.5 text-site-weak" />
              {choice.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A tiny app: sidebar, a heading and two cards. */
function ThemePreview(props: { readonly dark: boolean }) {
  const tone = props.dark
    ? { chrome: "#0b0b0b", panel: "#1c1c1c", line: "#2c2c2c", text: "#eeeeee", soft: "#3a3a3a" }
    : { chrome: "#f2f2f2", panel: "#ffffff", line: "#e6e6e6", text: "#171717", soft: "#dcdcdc" };
  return (
    <span className="absolute inset-0 flex gap-[6%] p-[7%]" style={{ background: tone.chrome }}>
      <span className="flex w-[22%] flex-col gap-[10%] pt-[4%]">
        {[0, 1, 2].map((key) => (
          <span
            key={key}
            className="h-[7%] min-h-1 rounded-full"
            style={{ background: tone.soft }}
          />
        ))}
      </span>
      <span
        className="flex flex-1 flex-col gap-[9%] rounded-[4px] p-[9%]"
        style={{ background: tone.panel, boxShadow: `0 0 0 1px ${tone.line}` }}
      >
        <span className="h-[10%] w-3/4 rounded-full" style={{ background: tone.text }} />
        <span className="h-[7%] w-1/2 rounded-full bg-[#da5cc7]" />
        <span className="flex flex-1 gap-[8%]">
          <span className="flex-1 rounded-[3px]" style={{ background: tone.soft }} />
          <span className="flex-1 rounded-[3px]" style={{ background: tone.soft }} />
        </span>
      </span>
    </span>
  );
}
