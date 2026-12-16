#!/bin/sh
# Runs migrations and the category seed, then starts the server. Both steps are idempotent.
set -eu
pnpm db:migrate
pnpm db:seed
exec node server.js
