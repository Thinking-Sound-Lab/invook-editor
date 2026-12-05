// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";

type Variant = "primary" | "brand" | "secondary" | "ghost" | "light";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  // Near-black, turning magenta on hover.
  primary:
    "bg-site-inverted text-site-on-inverted shadow-[0_1px_2px_rgb(0_0_0/0.14)] hover:text-white",
  // Magenta from the start, for the one action a section asks for.
  brand: "text-white shadow-[0_1px_2px_rgb(170_40_150/0.3),inset_0_1px_0_rgb(255_255_255/0.2)]",
  secondary:
    "bg-site-raised text-site-strong shadow-[inset_0_0_0_1px_var(--site-line)] hover:bg-site-surface hover:shadow-[inset_0_0_0_1px_var(--site-line-strong)]",
  ghost: "text-site-normal hover:bg-site-surface hover:text-site-strong",
  // White on a dark or coloured panel.
  light: "bg-white text-[#171717] shadow-[0_1px_2px_rgb(0_0_0/0.2)] hover:bg-white/90",
};

const BRAND_GRADIENT = "bg-[linear-gradient(225deg,#f770e3_0%,#dd41c6_100%)]";

/** The classes of the website's button, for a link or a `<button>`. */
export function siteButtonClass(
  variant: Variant = "primary",
  size: Size = "md",
  className?: string,
) {
  return cn(
    "group/cta relative isolate inline-flex shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-md font-medium whitespace-nowrap transition-[background-color,box-shadow,color] duration-200 outline-none select-none focus-visible:ring-2 focus-visible:ring-site-brand focus-visible:ring-offset-2 focus-visible:ring-offset-site-canvas disabled:pointer-events-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0",
    size === "sm" && "h-8 px-3 text-[13px]",
    size === "md" && "h-9 px-3.5 text-sm",
    size === "lg" && "h-11 px-5 text-[15px]",
    variants[variant],
    variant === "brand" && BRAND_GRADIENT,
    className,
  );
}

/** What goes inside the button: the hover layer, a leading icon, the rolling label and a trailing icon. */
function ButtonContent(props: {
  readonly variant: Variant;
  readonly label: string;
  readonly lead?: ReactNode;
  readonly icon?: ReactNode;
}) {
  return (
    <>
      {props.variant === "primary" ? (
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 -z-10 opacity-0 transition-opacity duration-300 group-hover/cta:opacity-100",
            BRAND_GRADIENT,
          )}
        />
      ) : null}
      {props.variant === "brand" ? (
        <span
          aria-hidden
          className="absolute inset-0 -z-10 bg-white/0 transition-colors duration-300 group-hover/cta:bg-white/10"
        />
      ) : null}
      {props.lead}
      <RollingLabel>{props.label}</RollingLabel>
      {props.icon ? (
        <span className="transition-transform duration-300 group-hover/cta:translate-x-0.5 motion-reduce:transition-none">
          {props.icon}
        </span>
      ) : null}
    </>
  );
}

/**
 * The website's button: a link with a small radius whose label rolls up on
 * hover. Internal paths go through next/link; anchors and other sites are plain links.
 */
export function SiteButton(props: {
  readonly href: string;
  readonly children: string;
  readonly variant?: Variant;
  readonly size?: Size;
  readonly lead?: ReactNode;
  readonly icon?: ReactNode;
  readonly className?: string;
}) {
  const variant = props.variant ?? "primary";
  const className = siteButtonClass(variant, props.size, props.className);
  const content = (
    <ButtonContent variant={variant} label={props.children} lead={props.lead} icon={props.icon} />
  );
  if (props.href.startsWith("/")) {
    return (
      <Link href={props.href} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <a href={props.href} className={className}>
      {content}
    </a>
  );
}

/** The same button as a `<button>`, for forms and actions. */
export function SiteActionButton(
  props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> & {
    readonly children: string;
    readonly variant?: Variant;
    readonly size?: Size;
    readonly lead?: ReactNode;
    readonly icon?: ReactNode;
    readonly className?: string;
  },
) {
  const { children, variant = "primary", size, lead, icon, className, type, ...rest } = props;
  return (
    <button type={type ?? "button"} className={siteButtonClass(variant, size, className)} {...rest}>
      <ButtonContent variant={variant} label={children} lead={lead} icon={icon} />
    </button>
  );
}

/** The label twice, stacked; hover slides the second copy up into view. */
function RollingLabel(props: { readonly children: string }) {
  const motion =
    "block transition-transform duration-[400ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none";
  return (
    <span className="relative block overflow-hidden">
      <span
        className={cn(motion, "group-hover/cta:-translate-y-full motion-reduce:translate-y-0!")}
      >
        {props.children}
      </span>
      <span
        aria-hidden
        className={cn(
          motion,
          "absolute inset-0 translate-y-full group-hover/cta:translate-y-0 motion-reduce:hidden",
        )}
      >
        {props.children}
      </span>
    </span>
  );
}
