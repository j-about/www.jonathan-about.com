#!/usr/bin/env bash
# Runs the browser tests of this package in Chromium, Firefox and WebKit inside
# the official Playwright image. Arguments are passed to `playwright test`.
#
# The image has no audio output, and Firefox only starts an AudioContext when
# one exists, so PulseAudio is installed and started with a null sink first.
# The repository is mounted at its own path so that every link of
# node_modules resolves as on the host.
set -euo pipefail

image="mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5"
package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repository_dir="$(cd "$package_dir/../.." && pwd)"

docker run --rm --init --ipc=host \
	--volume "$repository_dir:$repository_dir" \
	--workdir "$package_dir" \
	--env CI=1 \
	"$image" \
	bash -euo pipefail -c '
		apt-get update >/dev/null 2>&1 || true
		DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends pulseaudio >/dev/null
		pulseaudio --daemonize --exit-idle-time=-1 2>/dev/null
		pactl load-module module-null-sink sink_name=null >/dev/null
		pactl set-default-sink null
		node ./node_modules/@playwright/test/cli.js test "$@"
	' bash "$@"
