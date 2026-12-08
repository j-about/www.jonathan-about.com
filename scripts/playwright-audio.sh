#!/usr/bin/env bash
# Runs `playwright test` from the current directory inside the official
# Playwright image, with an audio output, as the user of the host. Arguments
# are passed to `playwright test`.
#
# The container starts as root: the script installs PulseAudio, because the
# image has no audio output and Firefox only starts an AudioContext when one
# exists, then runs itself again as HOST_UID:HOST_GID. As that user it starts
# PulseAudio with a null sink and runs Playwright, so that every file the
# tests write in the mounted repository belongs to the user of the host.
set -euo pipefail

: "${HOST_UID:?HOST_UID must be the user ID of the host}"
: "${HOST_GID:?HOST_GID must be the group ID of the host}"

if [[ "${PLAYWRIGHT_AUDIO_STAGE:-root}" == root ]]; then
	apt-get update >/dev/null 2>&1 || true
	DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends pulseaudio >/dev/null
	runtime_dir="/tmp/runtime-$HOST_UID"
	install -d -m 0700 -o "$HOST_UID" -g "$HOST_GID" "$runtime_dir"
	exec setpriv --reuid="$HOST_UID" --regid="$HOST_GID" --clear-groups \
		env PLAYWRIGHT_AUDIO_STAGE=user HOME=/tmp XDG_RUNTIME_DIR="$runtime_dir" "$0" "$@"
fi

pulseaudio --daemonize --exit-idle-time=-1 2>/dev/null
pactl load-module module-null-sink sink_name=null >/dev/null
pactl set-default-sink null
exec node ./node_modules/@playwright/test/cli.js test "$@"
