// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { composition } from "./composition.js";
import "./index.css";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root");
}

document.documentElement.dataset.shell = composition.shell;
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
