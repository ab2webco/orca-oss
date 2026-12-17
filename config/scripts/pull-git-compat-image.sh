#!/usr/bin/env bash
set -uo pipefail

# Pulls a Git compatibility image by digest from the first registry that serves it and prints
# the reference it pulled. Why (ORCA-1784): Docker Hub refused the runner's anonymous pulls and
# turned the merge queue red; mirror.gcr.io serves the same digests, so the leg still runs the
# exact image whichever registry answers.

usage='Usage: pull-git-compat-image.sh <repository> <sha256:digest>'
repository=${1:?$usage}
digest=${2:?$usage}
case "$digest" in
  sha256:*) ;;
  *)
    echo "$usage" >&2
    exit 2
    ;;
esac

registries=${ORCA_GIT_COMPAT_REGISTRIES:-mirror.gcr.io docker.io}
backoff=${ORCA_GIT_COMPAT_PULL_BACKOFF:-5}

for registry in $registries; do
  ref="$registry/$repository@$digest"
  for attempt in 1 2; do
    if docker pull --quiet "$ref" >&2; then
      printf '%s\n' "$ref"
      exit 0
    fi
    echo "pull of $ref failed (attempt $attempt)" >&2
    [ "$attempt" = 2 ] || sleep "$backoff"
  done
done

echo "no registry in '$registries' served $repository@$digest" >&2
exit 1
