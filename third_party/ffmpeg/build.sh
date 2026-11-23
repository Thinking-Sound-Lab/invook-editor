#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "ffmpeg is built as a separate image from pinned source tarballs."
echo "Pins are not set in the scaffold. See ${root}/README.md."
echo "Do not commit an ffmpeg binary, and do not depend on a package that bundles one."
exit 1
