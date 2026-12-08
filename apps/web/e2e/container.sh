#!/usr/bin/env bash
# Runs the browser tests of the website in Firefox and WebKit, desktop and
# phone, inside the official Playwright image, against the Compose stack
# running on the host. Arguments are passed to `playwright test`.
#
# - The container shares the host's network, so the website and Directus are
#   reached on the ports of the stack's environment file, as on the host.
# - The repository is mounted at its own path so that every link of
#   node_modules resolves as on the host; E2E_ENV_FILE, when it names a file
#   outside the repository, is mounted at its own path too.
# - The image has no audio output, and Firefox only starts an AudioContext
#   when one exists, so PulseAudio is installed and started with a null sink.
# - The stack tests stop and start containers: they run on the host only.
set -euo pipefail

image="mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5"
browsers="firefox,firefox-mobile,webkit,webkit-mobile"
web_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repository_dir="$(cd "$web_dir/../.." && pwd)"

volumes=(--volume "$repository_dir:$repository_dir")
environment=(--env CI=1 --env "E2E_BROWSERS=$browsers")
if [[ -n "${E2E_ENV_FILE:-}" ]]; then
	env_file="$(cd "$(dirname "$E2E_ENV_FILE")" && pwd)/$(basename "$E2E_ENV_FILE")"
	volumes+=(--volume "$env_file:$env_file:ro")
	environment+=(--env "E2E_ENV_FILE=$env_file")
fi
for name in HTTP_PROXY HTTPS_PROXY NO_PROXY http_proxy https_proxy no_proxy; do
	if [[ -n "${!name:-}" ]]; then
		environment+=(--env "$name")
	fi
done

projects=()
IFS=',' read -ra names <<<"$browsers"
for name in "${names[@]}"; do
	projects+=("--project=$name")
done

docker run --rm --init --ipc=host --network host \
	"${volumes[@]}" \
	"${environment[@]}" \
	--workdir "$web_dir" \
	"$image" \
	bash -euo pipefail -c '
		apt-get update >/dev/null 2>&1 || true
		DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends pulseaudio >/dev/null
		pulseaudio --daemonize --exit-idle-time=-1 2>/dev/null
		pactl load-module module-null-sink sink_name=null >/dev/null
		pactl set-default-sink null
		node ./node_modules/@playwright/test/cli.js test "$@"
	' bash "${projects[@]}" "$@"
