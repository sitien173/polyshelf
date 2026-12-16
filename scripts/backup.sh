#!/bin/sh
# Writes a Postgres dump and a SeaweedFS volume archive to backups/<timestamp>/.
# Run it from the project directory on the Docker host: sh scripts/backup.sh [output-dir]
# SeaweedFS is stopped while the archive is written so that the archive is consistent.
set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

stamp=$(date -u +%Y%m%dT%H%M%SZ)
dest=${1:-backups}/$stamp
mkdir -p "$dest"
dest=$(CDPATH= cd -- "$dest" && pwd)

echo "Dumping Postgres to $dest/db.dump"
docker compose exec -T postgres pg_dump -U library -d library --format=custom >"$dest/db.dump"

echo "Archiving the SeaweedFS volume to $dest/seaweedfs.tar.gz"
docker compose stop seaweedfs
trap 'docker compose start seaweedfs' EXIT
docker compose run --rm --no-deps -v "$dest":/backup --entrypoint tar seaweedfs \
  czf /backup/seaweedfs.tar.gz -C /data .

echo "Backup written to $dest"
