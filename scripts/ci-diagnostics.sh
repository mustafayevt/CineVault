#!/usr/bin/env bash
# Include the compiler or test failure in the PR check, even when the log archive
# is unavailable. Preserve the full log and the command's exit status.
set -euo pipefail
log=$(mktemp)
trap 'rm -f "$log"' EXIT
if "$@" 2>&1 | tee "$log"; then
  exit 0
else
  status=$?
fi
# Escape workflow command data so paths and multiline messages stay literal.
# With --no-fail-fast the last lines are often successful doctests. Prefer
# the failing tests and their assertion messages, including any binding diff.
excerpt() {
  if grep -q 'panicked at' "$log"; then
    grep -A 38 'panicked at' "$log" | sed -n '1,60p'
  else
    tail -n 48 "$log"
  fi
}
detail=$(excerpt | cut -c1-500 | sed -E $'s/\033\\[[0-9;]*m//g')
detail=${detail//'%'/'%25'}
detail=${detail//$'\r'/'%0D'}
detail=${detail//$'\n'/'%0A'}
printf '::error::%s\n' "$detail"
exit "$status"
