#!/usr/bin/env bash
# Audits a running website with Lighthouse CI on an emulated phone:
#
# 1. every page of the sitemap, with the session cookie that marks the intro
#    as seen (`lighthouse/content.json`);
# 2. the gate a first visit gets on the home page (`lighthouse/gate.json`).
#
# Usage: scripts/lighthouse.sh [base URL], by default
# http://localhost:${WEB_PORT:-3000}. CHROME_PATH selects the Chrome or
# Chromium binary. Reports go to .lighthouseci/content and .lighthouseci/gate;
# the exit status is 1 when an assertion of either audit fails.
set -euo pipefail

web_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
base_url="${1:-http://localhost:${WEB_PORT:-3000}}"
base_url="${base_url%/}"
lhci="$web_dir/node_modules/.bin/lhci"

sitemap="$(curl --fail --silent --show-error "$base_url/sitemap.xml")"
mapfile -t paths < <(
	printf '%s\n' "$sitemap" |
		grep -o '<loc>[^<]*</loc>' |
		sed -E 's#</?loc>##g; s#^https?://[^/]+##'
)
if [[ ${#paths[@]} -eq 0 ]]; then
	echo "The sitemap of $base_url lists no page." >&2
	exit 1
fi
content_urls=()
for path in "${paths[@]}"; do
	content_urls+=("--collect.url=$base_url${path:-/}")
done

options=()
if [[ "$(id -u)" == "0" ]]; then
	options+=("--collect.settings.chromeFlags=--no-sandbox")
fi

cd "$web_dir"
status=0
"$lhci" autorun --config=lighthouse/content.json "${content_urls[@]}" "${options[@]}" || status=1
"$lhci" autorun --config=lighthouse/gate.json "--collect.url=$base_url/" "${options[@]}" || status=1
exit "$status"
