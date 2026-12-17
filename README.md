# Polyshelf

A self-hosted library for 3D models. It has a web UI, a REST API at `/api/v1`, and an MCP server at `/api/mcp`. Users sign in with Google. Search combines keyword search with semantic search.

The stack runs in Docker Compose: Caddy, the Next.js app, a worker, Postgres with pgvector, and SeaweedFS for file storage.

## Requirements

- A Linux host with Docker Engine and the Docker Compose plugin.
- Two DNS names that point to the host, for example `library.example.com` and `files.example.com`. Caddy gets a TLS certificate for each name.
- Ports 80 and 443 open on the host. Caddy is the only service that publishes ports.
- A Google Cloud project for sign-in. See [Google OAuth](#google-oauth).
- Optional: a Voyage AI API key for semantic search. Without it, search uses keywords only.

## Setup

1. Copy the example file and edit every value.

   ```sh
   cp .env.example .env
   ```

   Never commit `.env`. Git ignores it.

2. Set the variables in [Configuration](#configuration). Use long random values for `BETTER_AUTH_SECRET`, `IP_HASH_SALT`, `POSTGRES_PASSWORD`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`.
   - Use only letters, digits, `-`, `_`, and `.` in `POSTGRES_PASSWORD` and in the two S3 keys.
   - Write the same `POSTGRES_PASSWORD` value inside `DATABASE_URL`.
   - Set `S3_PUBLIC_ENDPOINT` to `https://` plus `FILES_DOMAIN`.
   - Set `BETTER_AUTH_URL` to `https://` plus `APP_DOMAIN`.

3. Start the stack.

   ```sh
   docker compose up -d
   ```

   The `app` container runs the database migrations and creates the 12 starting categories each time it starts. The `worker` container starts after `app` is healthy. The first start takes a few minutes while the images build.

4. Open `https://<APP_DOMAIN>`.

To try the stack on one machine, set `APP_DOMAIN=localhost`, `FILES_DOMAIN=files.localhost`, `BETTER_AUTH_URL=https://localhost`, and `S3_PUBLIC_ENDPOINT=https://files.localhost`. Caddy then uses its own local certificate authority.

## Configuration

| Variable                 | Purpose                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `APP_DOMAIN`             | Host name of the web app and the API. Caddy serves it.                              |
| `FILES_DOMAIN`           | Host name for file downloads and uploads. Caddy proxies it to SeaweedFS.            |
| `POSTGRES_PASSWORD`      | Password of the `library` Postgres user. Compose refuses to start without it.       |
| `DATABASE_URL`           | Postgres connection string. It must use the same password as `POSTGRES_PASSWORD`.   |
| `BETTER_AUTH_SECRET`     | Secret that signs sessions. Use a long random string.                               |
| `BETTER_AUTH_URL`        | Public URL of the app, for example `https://library.example.com`.                   |
| `GOOGLE_CLIENT_ID`       | Google OAuth client ID.                                                             |
| `GOOGLE_CLIENT_SECRET`   | Google OAuth client secret.                                                         |
| `ADMIN_EMAILS`           | Comma-separated email addresses that become admins.                                 |
| `S3_ENDPOINT`            | Internal SeaweedFS S3 URL. Keep `http://seaweedfs:8333`.                            |
| `S3_PUBLIC_ENDPOINT`     | Public URL of the `files.` domain. Browsers use it for presigned URLs.              |
| `S3_REGION`              | S3 region name. Keep `us-east-1`.                                                   |
| `S3_ACCESS_KEY_ID`       | Access key for SeaweedFS. Compose refuses to start without it.                      |
| `S3_SECRET_ACCESS_KEY`   | Secret key for SeaweedFS. Compose refuses to start without it.                      |
| `S3_BUCKET`              | Bucket name. The app creates it when it is missing.                                 |
| `VOYAGE_API_KEY`         | Voyage AI key for semantic search. Leave it empty to turn semantic search off.      |
| `IP_HASH_SALT`           | Salt for the hash of client IP addresses. The system never stores raw IP addresses. |
| `MAX_GLB_BYTES`          | Largest GLB upload in bytes. Default 209715200.                                     |
| `MAX_EXTRA_FILE_BYTES`   | Largest extra file upload in bytes. Default 209715200.                              |
| `MAX_IMAGE_BYTES`        | Largest image upload in bytes. Default 20971520.                                    |
| `USER_STORAGE_CAP_BYTES` | Storage limit for each user in bytes. Default 5368709120.                           |
| `USER_DAILY_UPLOADS`     | Upload limit for each user each day. Default 50.                                    |

Caddy limits request bodies on the `files.` domain to 256 MB. If you raise `MAX_GLB_BYTES` or `MAX_EXTRA_FILE_BYTES` above that, raise `max_size` in `Caddyfile` too.

## Google OAuth

1. Open the Google Cloud console and select or create a project.
2. Configure the OAuth consent screen.
3. Create an OAuth client ID of type **Web application**.
4. Add this authorized redirect URI. Replace the prefix with your `BETTER_AUTH_URL`.

   ```text
   <BETTER_AUTH_URL>/api/auth/callback/google
   ```

   Example: `https://library.example.com/api/auth/callback/google`.
5. Copy the client ID and the client secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
6. Run `docker compose up -d` again so that the containers read the new values.

## First admin

Put your Google email address in `ADMIN_EMAILS`, then restart the stack. The account becomes an admin the next time you sign in. The **Admin** entry then appears in the account menu. The `/admin` page lets admins resolve reports, hide and unhide models, search users and change their role, and merge categories. Each admin action writes a row to the audit log.

## Demo data

To load a few demo models, run this command after the stack is healthy.

```sh
docker compose exec app pnpm db:seed:demo
```

The demo models use a placeholder user. If `VOYAGE_API_KEY` is set, the command sends the demo titles, descriptions, tags, and prompts to Voyage AI.

## MCP client setup

The MCP server uses Streamable HTTP at `https://<APP_DOMAIN>/api/mcp`. It accepts only an API key in the `Authorization: Bearer` header. It never accepts session cookies.

1. Sign in and open `/dashboard`.
2. Create an API key with the **read** or **read+write** permission. The site shows the key once.
3. Add the server to your MCP client. Replace `<YOUR_API_KEY>` with the key.

   ```json
   {
     "mcpServers": {
       "polyshelf": {
         "type": "http",
         "url": "https://library.example.com/api/mcp",
         "headers": { "Authorization": "Bearer <YOUR_API_KEY>" }
       }
     }
   }
   ```

The `/docs` page lists the REST overview, the OpenAPI document at `/api/v1/openapi.json`, and the MCP tools. Do not put a real key in a file that you commit.

## Kits

An owner groups up to 50 of their own models into a kit. A kit has a title, a description, a cover, an order, and a visibility of public, unlisted, or private. Kit reads follow the kit visibility.

Visitors download a kit as one ZIP. The worker builds the ZIP 30 s after the last change. The ZIP key is `kits/{kitId}/{hash}-{buildId}.zip`. The queue `remove-kit-zip` deletes old ZIPs.

`GET /api/v1/kits/{id}/download` answers as follows:

| Status | Body                                           | Meaning                                       |
| ------ | ---------------------------------------------- | --------------------------------------------- |
| 200    | Presigned URL                                  | The ZIP matches the current members.          |
| 202    | `{ status: "building" }` and `Retry-After: 30` | The worker is building the ZIP.               |
| 409    | `{ status: "failed", reason }`                 | The build failed. The kit stores `zip_error`. |

## Collections

A signed-in user saves any visible model to a collection. A new collection is private. The owner can set it to public or unlisted. Only the owner and admins see a private collection. `GET /api/v1/collections` lists only the caller's collections. Deleting a collection is permanent.

## Search

Search finds models, kits, and public collections. It matches partial words, words without accents, and words with a small typo. Quoted phrases and `-` exclusions work. Each result has a plain-text `snippet` and `highlights` as character ranges. An empty search returns an empty page. Voyage AI vectors apply to models only.

## Request notes and images

A model request can hold a private note and up to 5 reference images. The note is visible only to the requester, the claimer, and admins. The note never goes to embeddings, logs, metrics, or external services. Everyone who can see the request can see its images.

## Owner MCP tools

An API key with `read+write` permission lets an agent manage what its owner has. The tools list the owner's models and check upload status. They delete files and media and set the thumbnail. They manage kits and collections, search kits and collections, and edit the owner's open requests. Read keys can call the `list_*`, `get_*`, `search_*`, and `download_kit` tools. The `/docs` page lists every tool.

## Monitoring

`docker compose up` also starts Prometheus, Loki, Grafana Alloy, a read-only docker socket proxy, node-exporter, and Grafana. Prometheus scrapes the app on port 9464, the worker on port 9465, and node-exporter. Alloy sends container logs to Loki with the labels `service` and `container`. Compose publishes no port for any of these services.

The `/admin` page has a **Status** tab. It shows queue depth, failed jobs with a retry button, and storage use. It also shows recent errors from Loki and Voyage usage from Prometheus. A retry writes a `job.retry` row to the audit log. The app reads Loki and Prometheus through `LOKI_URL` and `PROMETHEUS_URL`, which `compose.yaml` sets. If a source is down, its panel shows "unavailable". The error panel shows only the time, level, message, route, and request ID of each log line.

All monitoring variables in `.env.example` are optional. Without them the app starts, Grafana denies every sign-in, and Telegram alerts do not send.

### Google OAuth client for Grafana

1. In Google Cloud Console, create an OAuth client of type "Web application". Do not reuse the app client.
2. Add the redirect URI `https://grafana-polyshelf.miseops.site/login/google`.
3. Set `GRAFANA_DOMAIN`, `GRAFANA_GOOGLE_CLIENT_ID`, and `GRAFANA_GOOGLE_CLIENT_SECRET` in `.env`.
4. Set `GRAFANA_ROLE_ATTRIBUTE_PATH` to an expression that lists the admin emails, as in `.env.example`. Keep the value in double quotes. Grafana denies every account that the expression does not match.
5. Set `GRAFANA_ADMIN_PASSWORD`. The login form is off, so the password is not used for sign-in.

### Telegram bot

1. In Telegram, message `@BotFather` and run `/newbot`. Copy the token to `TELEGRAM_BOT_TOKEN`.
2. Send any message to the bot from the chat that must receive alerts.
3. Read the chat ID from `https://api.telegram.org/bot<token>/getUpdates` and set `TELEGRAM_CHAT_ID`.

The 5 alert rules are: target down or not ready for 2 minutes, 5xx ratio above 5% for 5 minutes, oldest queued job older than 15 minutes, a job that failed for good, and less than 15% free disk. If Telegram is down, alerts stay pending in Grafana.

### Reach Grafana in production

1. Create `compose.override.yaml` next to `compose.yaml` on the server. Do not add it to the repository.

   ```yaml
   services:
     grafana:
       ports:
         - "100.106.163.28:3001:3000"
   ```

2. Run `docker compose up -d grafana`.
3. In NPMplus, add the proxy host `grafana-polyshelf.miseops.site`. Point it to `http://100.106.163.28:3001`. Turn on WebSocket support and the TLS certificate.

## Continuous deployment

The workflow `.github/workflows/ci.yml` runs lint, typecheck, unit, integration, and e2e tests on every pull request and on every push to `main`. After the tests pass on `main`, the `deploy` job connects to the server with SSH and passes the commit SHA.

The deploy key can run only `/usr/local/sbin/polyshelf-deploy`, which is a copy of `scripts/deploy.sh`. The script fast-forwards `/opt/polyshelf` to that commit, builds the image, and waits until the services are healthy. The workflow cannot change the server in any other way.

Set up the server once:

1. Install the script: `install -m 755 scripts/deploy.sh /usr/local/sbin/polyshelf-deploy`.
2. Create a key pair: `ssh-keygen -t ed25519 -N '' -C github-actions-polyshelf-deploy -f deploy_key`.
3. Add this line to `/root/.ssh/authorized_keys`, with the content of `deploy_key.pub` at the end:
   `restrict,command="/usr/local/sbin/polyshelf-deploy" ssh-ed25519 AAAA... github-actions-polyshelf-deploy`
4. In the GitHub environment `production`, which allows only the `main` branch, set these secrets:
   - `DEPLOY_SSH_KEY`: the content of `deploy_key`.
   - `DEPLOY_HOST`: the public IP address or name of the server.
   - `DEPLOY_KNOWN_HOSTS`: the output of `ssh-keyscan -t ed25519 <host>`.
5. Delete the local `deploy_key` file.

If you change `scripts/deploy.sh`, install it again on the server. The deploy does not update the installed copy.

## Backup and restore

The data lives in two places: the Postgres volume and the SeaweedFS volume. Back up both. A backup of only one of them is not enough to restore the library.

### Backup

```sh
sh scripts/backup.sh
```

The script writes `backups/<timestamp>/db.dump` (a `pg_dump` custom-format file) and `backups/<timestamp>/seaweedfs.tar.gz`. It stops SeaweedFS for the time of the archive and starts it again. During that time uploads and downloads fail. Copy the backup directory to a different machine. The directory is not encrypted and the database dump holds user email addresses, so keep it private. Git and Docker ignore `backups/`.

### Restore

Run these commands on a stack that has the same `.env` values. Set `DIR` to the absolute path in the last line that `scripts/backup.sh` printed, for example `/srv/library/backups/20261216T120000Z`. The directory must hold `db.dump` and `seaweedfs.tar.gz`.

```sh
DIR=/absolute/path/to/backups/<timestamp>
docker compose stop app worker \
  && docker compose exec -T postgres psql -U library -d postgres -c 'DROP DATABASE library WITH (FORCE)' -c 'CREATE DATABASE library' \
  && docker compose exec -T postgres pg_restore -U library -d library --no-owner --single-transaction < "$DIR/db.dump" \
  && docker compose stop seaweedfs \
  && docker compose run --rm --no-deps -v "$DIR":/backup --entrypoint sh seaweedfs \
    -c 'find /data -mindepth 1 -delete && tar xzf /backup/seaweedfs.tar.gz -C /data' \
  && docker compose up -d
```

The restore replaces the current database and all current files, so use it only on the stack that you want to overwrite. The `&&` operators stop the sequence at the first failed command. The database restore runs in one transaction into a new empty database. If it fails, the SeaweedFS files stay unchanged. In that case the `library` database is empty, so fix the error and run the block again from the start. Do not start `app` before the restore succeeds.

## Risks to know before you open the library

- **Moderation.** Any Google account can upload models. The server can host illegal or infringing content. The **Report** button and admin hiding reduce this risk only partly. Models are visible right after upload, before any admin looks at them. Assign an admin who reads the reports in `/admin` on a regular schedule. Check your local law on hosting user content.
- **Data sent to Voyage AI.** If you set `VOYAGE_API_KEY`, the worker sends the title, description, tags, and prompt of each model to Voyage AI, an external service, to compute embeddings. The app also sends each search query. This is a data transfer to a third party. Notes are never sent. If you must not send this data, leave `VOYAGE_API_KEY` empty. Search then uses keywords only.
- **Search cost.** Anonymous search can raise Voyage AI cost. Rate limits and a query cache reduce this risk.
- **Storage.** `USER_STORAGE_CAP_BYTES` and `USER_DAILY_UPLOADS` limit each user. Watch the disk space of the SeaweedFS volume.

## Development

```sh
pnpm install
docker compose -f compose.test.yaml up -d --wait
pnpm lint && pnpm typecheck && pnpm test
pnpm test:integration
pnpm e2e:install && pnpm test:e2e
```

The tests use fake values from `.env.test`. They never call Google or Voyage AI.
