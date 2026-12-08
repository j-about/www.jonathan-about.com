#!/usr/bin/env bash
# Runs the browser tests of this package in the Chromium of the official
# Playwright image, which matches the pinned Playwright version. Arguments are
# passed to `playwright test`. The repository is mounted at its own path so
# that every link of node_modules resolves as on the host, and the container
# runs as the current user so that the screenshots and measurements it writes
# belong to that user.
set -euo pipefail

image="mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5"
package_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repository_dir="$(cd "$package_dir/../.." && pwd)"

docker run --rm --init --ipc=host \
	--user "$(id -u):$(id -g)" \
	--env HOME=/tmp \
	--env CI=1 \
	--volume "$repository_dir:$repository_dir" \
	--workdir "$package_dir" \
	"$image" \
	node ./node_modules/@playwright/test/cli.js test "$@"
