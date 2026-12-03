#!/usr/bin/env bash
# Existing Worker only. The workflow records the active 100% version before invoking this script
# and runs its separate rollback job if this script or post-deployment verification fails.
set -euo pipefail
previous="${PREVIOUS_VERSION:?현재 100% Worker 버전이 필요합니다}"
base="${BASE_URL:?Worker의 실제 서비스 출처가 필요합니다}"
site="${SITE_URL:-}"
tag="${GITHUB_SHA:?커밋 SHA가 필요합니다}"
: "${PROXY_SHARED_SECRET:?Worker 프록시 설정이 필요합니다}"
export PROXY_SHARED_SECRET

tmp="$(mktemp -d)"
trap 'rm -r "$tmp"' EXIT
printf 'PROXY_SHARED_SECRET=%s%s\n' '$' '{PROXY_SHARED_SECRET}' > "$tmp/secrets.env"
worker="$(jq -er .name wrangler.json)"
bundle="$(jq -er .base_dir wrangler.json)"
main="$(jq -er .main wrangler.json)"
assets="$(jq -er .assets.directory wrangler.json)"
if [[ "$main" != "$bundle/"* || ! -f "$main" || ! -d "$assets" ]]; then
  echo "Worker 엔트리와 정적 자산이 있는 빌드가 필요합니다." >&2
  exit 1
fi
# Wrangler uses wrangler.json, whereas the Vite project's Build Output is for cf.
# Use an explicit Wrangler project outside the build tree with the same built files.
project="$tmp/wrangler"
mkdir "$project"
cp -R "$bundle" "$project/bundle"
cp -R "$assets" "$project/assets"
relative_main="${main#"$bundle/"}"
jq --arg main "bundle/$relative_main" \
  'del(."$schema") | .main = $main | .base_dir = "bundle" | .assets.directory = "assets"' \
  wrangler.json > "$project/wrangler.json"

wrangler_bin="${WRANGLER_BIN:-$PWD/node_modules/.bin/wrangler}"
wrangler() (
  cd "$project"
  "$wrangler_bin" "$@" --config wrangler.json
)
WRANGLER_OUTPUT_FILE_PATH="$tmp/output.jsonl" wrangler versions upload \
  --secrets-file "$tmp/secrets.env" --message "${tag:0:7}" --tag "${tag:0:7}" \
  --var "API_ORIGIN:${SERVER_ORIGIN:-}" --var "CANONICAL_HOST:${site#*://}"
candidate="$(jq -ers '[.[] | select(.type == "version-upload")] | last | .version_id' "$tmp/output.jsonl")"
uuid_re='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
[[ "$candidate" =~ $uuid_re && "$previous" =~ $uuid_re && "$candidate" != "$previous" ]]

wrangler versions deploy "$previous@100" "$candidate@0" --yes --message "verify ${tag:0:7}"
args=()
if [ -n "$site" ]; then args+=(--site-url "$site"); fi
if [ -n "${SERVER_ORIGIN:-}" ]; then args+=(--api-connected); fi
if [ -z "${SITE_URL:-}" ] || [ -n "${SITE_NOINDEX:-}" ]; then args+=(--noindex); fi
python3 -B scripts/check-worker-candidate.py "$base" "$worker" "$candidate" "$project/assets" ${args[@]+"${args[@]}"}

wrangler versions deploy "$candidate@100" --yes --message "${tag:0:7}"
