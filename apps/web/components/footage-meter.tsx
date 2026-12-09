// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { footageLabel } from "@invook/schema/plans";
import { cn } from "@invook/ui/lib/utils";
import { shortDate, type FootageAllowance, type PlanState } from "@/lib/billing";

/** "2 h 14 min of 10 h used · resets Jan 5", over a bar that fills as footage is used. */
export function FootageMeter(props: {
  readonly footage: FootageAllowance;
  readonly state: PlanState;
  readonly className?: string;
}) {
  const { footage } = props;
  const share =
    footage.limitSeconds > 0 ? Math.min(1, footage.usedSeconds / footage.limitSeconds) : 1;
  const full = footage.usedSeconds >= footage.limitSeconds;
  const resets =
    props.state === "trialing"
      ? `trial ends ${shortDate(footage.resetsAt)}`
      : `resets ${shortDate(footage.resetsAt)}`;
  return (
    <div className={cn("flex flex-col gap-2", props.className)}>
      <div
        role="meter"
        aria-label="Footage used"
        aria-valuemin={0}
        aria-valuemax={footage.limitSeconds}
        aria-valuenow={Math.min(footage.usedSeconds, footage.limitSeconds)}
        aria-valuetext={`${footageLabel(footage.usedSeconds)} of ${footageLabel(footage.limitSeconds)} used`}
        className="h-2 overflow-hidden rounded-full bg-site-surface ring-1 ring-site-line"
      >
        <span
          className={cn(
            "block h-full rounded-full transition-[width]",
            full ? "bg-destructive" : "bg-[linear-gradient(225deg,#f770e3_0%,#dd41c6_100%)]",
          )}
          style={{ width: `${Math.round(share * 100)}%` }}
        />
      </div>
      <p className="text-[13px] text-site-weak">
        <span className="font-medium text-site-strong tabular-nums">
          {footageLabel(footage.usedSeconds)}
        </span>{" "}
        of {footageLabel(footage.limitSeconds)} used · {resets}
      </p>
    </div>
  );
}
