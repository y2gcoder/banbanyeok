#!/usr/bin/env bash
# Existing Worker only. The workflow records the active 100% version before invoking this script
# and runs its separate rollback job if this script or post-deployment verification fails.
set -euo pipefail
previous="${PREVIOUS_VERSION:?현재 100% Worker 버전이 필요합니다}"
base="${BASE_URL:?Worker의 실제 서비스 출처가 필요합니다}"
site="${SITE_URL:-}"
tag="${GITHUB_SHA:?커밋 SHA가 필요합니다}"
tag="${tag:0:7}"
: "${PROXY_SHARED_SECRET:?Worker 프록시 설정이 필요합니다}"
export PROXY_SHARED_SECRET

output=".cloudflare/output/v1/workers/default"
assets="$output/assets"
worker="$(jq -er '.name | strings' wrangler.json)"
main="$(jq -er --arg worker "$worker" 'select(.name == $worker) | .manifest.mainModule | strings' "$output/worker.config.json")"
uuid_re='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
if ! [[ "$previous" =~ $uuid_re && -f "$output/bundle/$main" && -d "$assets" ]]; then
  echo "직전 버전 UUID와 Worker 번들·정적 자산이 있는 Build Output이 필요합니다." >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -r "$tmp"' EXIT
printf '%s\n' 'PROXY_SHARED_SECRET=${PROXY_SHARED_SECRET}' > "$tmp/secrets.env"
# cf releases the prebuilt version ID via the Workers upload JSONL output hook.
if ! WRANGLER_OUTPUT_FILE_PATH="$tmp/output.jsonl" "${CF_BIN:-./node_modules/.bin/cf}" workers versions create \
  --prebuilt --worker "$worker" --secrets-file "$tmp/secrets.env" --message "$tag" --tag "$tag" > "$tmp/upload.log" 2>&1; then
  echo "cf에서 Worker 사전 빌드 버전을 업로드하지 못했습니다." >&2
  exit 1
fi
if ! candidate="$(jq -ers --arg worker "$worker" --arg re "$uuid_re" '
    [.[] | select(.type == "version-upload" and .worker_name == $worker)]
    | select(length == 1) | .[0].version_id | strings | select(test($re))
  ' "$tmp/output.jsonl" 2>/dev/null)" || [ "$candidate" = "$previous" ]; then
  echo "cf 업로드 응답에서 새 Worker 버전 UUID를 확인하지 못했습니다." >&2
  exit 1
fi

echo "직전 Worker 버전 $previous / 후보 Worker 버전 $candidate"
bash scripts/worker-version.sh deploy "$previous" "verify $tag" "$candidate"
args=()
if [ -n "$site" ]; then args+=(--site-url "$site"); fi
if [ -n "${SERVER_ORIGIN:-}" ]; then args+=(--api-connected); fi
if [ -z "$site" ] || [ -n "${SITE_NOINDEX:-}" ]; then args+=(--noindex); fi
python3 -B scripts/check-worker-candidate.py "$base" "$worker" "$candidate" "$assets" ${args[@]+"${args[@]}"}

bash scripts/worker-version.sh deploy "$candidate" "$tag"
