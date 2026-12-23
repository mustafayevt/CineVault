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
detail=$(tail -n 48 "$log" | cut -c1-300 | sed -E $'s/\033\\[[0-9;]*m//g')
detail=${detail//'%'/'%25'}
detail=${detail//$'\r'/'%0D'}
detail=${detail//$'\n'/'%0A'}
printf '::error::%s\n' "$detail"
exit "$status"
