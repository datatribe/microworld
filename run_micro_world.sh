#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v deno >/dev/null 2>&1; then
    printf 'Error: Deno is not installed or is not on PATH.\n' >&2
    printf 'Install Deno, then run this script again.\n' >&2
    exit 127
fi

cd "$SCRIPT_DIR"
exec deno run --allow-net --allow-read micro_world.ts
