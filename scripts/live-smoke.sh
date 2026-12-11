#!/usr/bin/env bash
set -euo pipefail
command -v gog >/dev/null
gog --version
gog auth status --json --no-input --wrap-untrusted
