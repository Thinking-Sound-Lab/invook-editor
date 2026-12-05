// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfilePage } from "@/components/profile-page";

export const metadata: Metadata = { title: "Settings" };

// ProfilePage reads ?code= to confirm a CLI pairing code.
export default function Page() {
  return (
    <Suspense>
      <ProfilePage />
    </Suspense>
  );
}
