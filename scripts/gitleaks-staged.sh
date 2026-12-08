#!/usr/bin/env sh
# Scans the staged changes for secrets with Gitleaks. Uses a local gitleaks
# binary when one is installed, otherwise the pinned Gitleaks container image.
set -eu

GITLEAKS_IMAGE="zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"

if command -v gitleaks >/dev/null 2>&1; then
	exec gitleaks git --pre-commit --staged --redact --no-banner .
fi

if command -v docker >/dev/null 2>&1; then
	repo_root="$(git rev-parse --show-toplevel)"
	exec docker run --rm -v "${repo_root}:/repo" -w /repo "${GITLEAKS_IMAGE}" \
		git --pre-commit --staged --redact --no-banner /repo
fi

echo "gitleaks-staged: neither gitleaks nor docker is available; install one of them to commit." >&2
exit 1
