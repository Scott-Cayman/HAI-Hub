#!/usr/bin/env bash
set -Eeuo pipefail

release="${1:?release directory required}"
backup="${2:?backup directory required}"
current="/opt/agenthub"
pnpm_cli="/root/.cache/node/corepack/v1/pnpm/10.24.0/bin/pnpm.cjs"

release="$(realpath "$release")"
current="$(realpath "$current")"
case "$release" in /opt/agenthub-release-real-*) ;; *) echo "invalid release target" >&2; exit 2 ;; esac
case "$backup" in /opt/agenthub-backups/real-runtime-*) ;; *) echo "invalid backup target" >&2; exit 2 ;; esac
[[ "$current" == "/opt/agenthub" ]]
[[ -f "$release/apps/web/.next/BUILD_ID" ]]

mkdir -p "$backup"
cp -al "$current" "$backup/tree"
cp "$current/.env" "$backup/production.env"
set -a
. "$current/.env"
set +a
pg_dump "$DATABASE_URL" --format=custom --file="$backup/database.dump"

cd "$release"
node "$pnpm_cli" db:migrate

systemctl stop agenthub-worker agenthub-web
rsync -a --delete --exclude='.env' --exclude='.cache' --exclude='data' --exclude='node_modules' "$release/" "$current/"
cd "$current"
CI=true node "$pnpm_cli" install --offline --frozen-lockfile
chown -R agenthub:agenthub "$current"
systemctl start agenthub-web agenthub-worker

ok=0
for _attempt in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:3010/api/health/ready >/tmp/agenthub-health.json; then ok=1; break; fi
  sleep 2
done
if [[ "$ok" -ne 1 ]]; then
  echo "health check failed, rolling back" >&2
  systemctl stop agenthub-worker agenthub-web || true
  rsync -a --delete "$backup/tree/" "$current/"
  systemctl start agenthub-web agenthub-worker
  exit 1
fi

systemctl is-active agenthub-web agenthub-worker
cat /tmp/agenthub-health.json
echo DEPLOY_OK
