// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn.js";

const buttonVariants = cva(
  "inline-flex items-center justify-center rounded-md px-3 py-2 text-sm font-medium",
  {
    variants: {
      variant: {
        default: "bg-neutral-900 text-white",
        outline: "border border-neutral-300 bg-white text-neutral-900",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    readonly asChild?: boolean;
  };

export function Button({
  className,
  variant = "default",
  asChild = false,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant }), className);
  if (asChild) {
    return <Slot className={classes} {...props} />;
  }
  return <button className={classes} type={type ?? "button"} {...props} />;
}
