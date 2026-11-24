// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as playerPackageId } from "@invook/player";
import { packageId as runtimePackageId } from "@invook/runtime";

const root = document.querySelector("#root");
if (!(root instanceof HTMLElement)) {
  throw new Error("Missing #root");
}

const heading = document.createElement("h1");
heading.textContent = "Invook preview";
const note = document.createElement("p");
note.textContent = "The sandbox-origin player is added in a later milestone.";
root.replaceChildren(heading, note);

if (playerPackageId.length === 0 || runtimePackageId.length === 0) {
  throw new Error("Preview packages are missing");
}
