#!/bin/sh
# Deploys a commit of main to /opt/polyshelf and waits until the services are healthy.
# GitHub Actions runs a copy of this script at /usr/local/sbin/polyshelf-deploy
# through a forced-command SSH key. The SSH command is the commit SHA to deploy.
set -eu

APP_DIR=/opt/polyshelf
sha=${SSH_ORIGINAL_COMMAND:-}
if [ -n "$sha" ] && ! printf '%s' "$sha" | grep -Eqx '[0-9a-f]{40}'; then
  echo "Refusing to deploy: the SSH command is not a full commit SHA" >&2
  exit 2
fi

# A second deploy waits until the first one ends.
exec 9>/run/lock/polyshelf-deploy.lock
flock 9

cd "$APP_DIR"
git fetch --quiet origin main
target=${sha:-$(git rev-parse origin/main)}
if ! git merge-base --is-ancestor "$target" origin/main; then
  echo "Refusing to deploy: $target is not on origin/main" >&2
  exit 2
fi
git merge --ff-only --quiet "$target"
echo "Deploying $(git log --oneline -1)"

docker compose build --quiet
docker compose up -d --wait --wait-timeout 300
docker image prune -f >/dev/null
docker compose ps --format '{{.Service}}: {{.Status}}'
