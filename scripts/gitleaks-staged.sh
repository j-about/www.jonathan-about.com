#!/usr/bin/env sh
# Scans the staged changes for secrets with Gitleaks. Uses a local gitleaks
# binary when one is installed, otherwise the pinned Gitleaks container image.
# The container sees the work tree and the repository's common Git directory
# at their own absolute paths, so that a linked worktree (whose `.git` file
# points into the common directory) resolves as it does on the host, and it
# runs as the current user, so that Git trusts the files it reads.
set -eu

GITLEAKS_IMAGE="zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"

if command -v gitleaks >/dev/null 2>&1; then
	exec gitleaks git --pre-commit --staged --redact --no-banner .
fi

if command -v docker >/dev/null 2>&1; then
	work_tree="$(cd "$(git rev-parse --show-toplevel)" && pwd -P)"
	common_dir="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)"
	set -- --volume "${work_tree}:${work_tree}"
	case "${common_dir}/" in
	"${work_tree}/"*) ;;
	*) set -- "$@" --volume "${common_dir}:${common_dir}" ;;
	esac
	exec docker run --rm --user "$(id -u):$(id -g)" "$@" --workdir "${work_tree}" "${GITLEAKS_IMAGE}" \
		git --pre-commit --staged --redact --no-banner "${work_tree}"
fi

echo "gitleaks-staged: neither gitleaks nor docker is available; install one of them to commit." >&2
exit 1
