// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata } from "next";
import { Suspense } from "react";
import { PlansPage } from "@/components/plans-page";

export const metadata: Metadata = { title: "Plans" };

// PlansPage reads ?checkout=done&subscription_id= when the checkout sends people back.
export default function Page() {
  return (
    <Suspense>
      <PlansPage />
    </Suspense>
  );
}
