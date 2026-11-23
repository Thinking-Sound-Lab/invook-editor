#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { run } from "./main.js";

const result = await run(process.argv.slice(2));
process.stdout.write(result.stdout);
process.exitCode = result.exitCode;
