#!/usr/bin/env bash
# Runs the browser tests of this package in Chromium, Firefox and WebKit inside
# the official Playwright image. Arguments are passed to `playwright test`.
#
# The repository is mounted at its own path so that every link of
# node_modules resolves as on the host. `scripts/playwright-audio.sh` gives
# the container an audio output, which Firefox needs to start an
# AudioContext, and runs the tests as the user of the host, who keeps owning
# the files they write.
set -euo pipefail

image="mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5"
package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repository_dir="$(cd "$package_dir/../.." && pwd)"

docker run --rm --init --ipc=host \
	--volume "$repository_dir:$repository_dir" \
	--workdir "$package_dir" \
	--env CI=1 \
	--env "HOST_UID=$(id -u)" \
	--env "HOST_GID=$(id -g)" \
	"$image" \
	"$repository_dir/scripts/playwright-audio.sh" "$@"
