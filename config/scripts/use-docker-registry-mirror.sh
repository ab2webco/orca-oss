#!/usr/bin/env bash
set -euo pipefail

# Points the runner's Docker daemon at a Docker Hub registry mirror, so every docker.io pull and
# Dockerfile FROM tries the mirror first and Docker Hub only when the mirror lacks the image.
# Why (ORCA-1784): Docker Hub refused the runners' anonymous pulls (401, then 429) and turned
# merge-queue groups red with no test behind it. Existing daemon.json keys are kept.

mirror=${DOCKER_REGISTRY_MIRROR:-https://mirror.gcr.io}
daemon_json=${DOCKER_DAEMON_JSON:-/etc/docker/daemon.json}

merged=$(sudo cat "$daemon_json" 2> /dev/null || echo '{}')
merged=$(MIRROR="$mirror" node -e '
  const config = JSON.parse(require("fs").readFileSync(0, "utf8").trim() || "{}")
  const mirrors = config["registry-mirrors"] ?? []
  config["registry-mirrors"] = [process.env.MIRROR, ...mirrors.filter((m) => m !== process.env.MIRROR)]
  process.stdout.write(JSON.stringify(config, null, 2) + "\n")
' <<< "$merged")
printf '%s' "$merged" | sudo tee "$daemon_json" > /dev/null
sudo systemctl restart docker

for _ in $(seq 1 30); do
  if mirrors=$(docker info --format '{{json .RegistryConfig.Mirrors}}' 2> /dev/null); then
    case "$mirrors" in
      *"${mirror%/}"*)
        echo "Docker registry mirrors: $mirrors"
        exit 0
        ;;
    esac
    echo "Docker restarted without the mirror; registry mirrors: $mirrors" >&2
    exit 1
  fi
  sleep 1
done
echo 'Docker did not come back within 30 s of the restart' >&2
exit 1
