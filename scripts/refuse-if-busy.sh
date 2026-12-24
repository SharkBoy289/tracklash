#!/usr/bin/env bash
# Succeeds only when the server clearly says that no game is running. No answer counts as "don't".
set -euo pipefail
answer=$(curl --fail --silent --show-error --max-time 15 --retry 2 "${1%/}/healthz") || { echo "The game didn't answer. If it is really down, tick \"server_is_down\"."; exit 1; }
case "$(jq -r '.busy' <<<"$answer" 2>/dev/null)" in
  false) echo "No game is running." ;;
  true) echo "A game is running. Try again when it is over."; exit 1 ;;
  *) echo "The answer made no sense, so nothing was deployed."; exit 1 ;;
esac
