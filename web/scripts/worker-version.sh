#!/usr/bin/env bash
# Worker 버전 기록·되돌리기·배포된 커밋 읽기(.github/workflows/deploy-web.yml·deploy.yml이 부른다. web/ 에서 실행한다).
#
#   name             빌드 없이 cloudflare.config.ts에서 Worker 이름을 읽는다.
#   uploaded-id <tag> <message>  해당 태그와 업로드 메시지에 일치하는 버전 UUID를 읽는다.
#   current          배포 직전에 부른다. 되돌릴 버전 id(트래픽을 가장 많이 받는 버전)를 한 줄로 출력한다.
#                    배포 기록이 **확실히 없을 때만**(배포 목록이 비었거나 Worker가 아직 없음: 10007) 빈 출력·0으로 끝난다.
#                    그 밖에 읽지 못하면(인증·권한·네트워크·형식 오류) 재시도 뒤 1 → 워크플로는 배포 전에 멈춘다.
#                    트래픽이 나뉘어 있으면 경고하고 가장 큰 비중의 버전을 고른다. 되돌릴 때는 그 버전을 **100%**로 만든다.
#   deployed-tag     지금 100% 트래픽을 받는 버전 하나의 tag(배포 때 `--tag <커밋 7자>`)를 출력한다. 모르면 1(plan은 웹을 배포한다).
#   deploy <id> <message> [candidate-id]  <id>를 100%로 배포한다. candidate-id가 있으면 0%로 함께 등록한다.
#   rollback <id>    <id>를 100% 트래픽으로 되돌린다(cf workers deployments create).
#                    직전 조회에 승격이 아직 반영되지 않았을 수 있으므로 롤백 요청을 먼저 보낸다.
#                    끝나고 현재 상태가 정말 <id> 단독 100%인지 다시 읽어 확인한다(재시도). 아니면 실패한다.
# 환경 변수:
#   CF_BIN        cf 실행 파일(기본 ./node_modules/.bin/cf)
#   ROLLBACK_MESSAGE  되돌리기 메시지(120자 이하)
#   RETRIES / RETRY_SLEEP  cf 호출마다 재시도 횟수(기본 3)·간격 초(기본 5)
# 인증은 CLOUDFLARE_API_TOKEN·CLOUDFLARE_ACCOUNT_ID 환경 변수로 한다(출력하지 않는다). 버전 id·tag는 비밀이 아니다.
# 배포 JSON은 출력하지 않는다(작성자 메일 주소가 들어 있다). versions[].version_id·percentage와 annotations의 tag만 읽는다.
set -uo pipefail

CF_BIN="${CF_BIN:-./node_modules/.bin/cf}"
RETRIES="${RETRIES:-3}"
RETRY_SLEEP="${RETRY_SLEEP:-5}"
ROLLBACK_MESSAGE="${ROLLBACK_MESSAGE:-auto-rollback: post-deploy check failed (${GITHUB_SHA:-manual})}"
ROLLBACK_MESSAGE="${ROLLBACK_MESSAGE:0:120}"
uuid_re='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

worker="$(node --input-type=module -e '
  import config from "./cloudflare.config.ts";
  const name = config.worker?.name;
  if (typeof name !== "string" || !/^[a-z0-9-]+$/.test(name)) throw new Error("Worker 이름이 필요합니다.");
  console.log(name);
')" || exit 1
err_file="$(mktemp)" || exit 1
trap 'rm -f "$err_file"' EXIT

# 배포 상태를 한 번 읽는다. STATUS_KIND=ok|none|error, ok면 STATUS_JSON에 검증된 JSON.
read_status_once() {
  local json
  STATUS_JSON=""
  if ! json="$("$CF_BIN" workers deployments list --worker "$worker" 2>"$err_file")"; then
    if grep -Fq '[10007]' "$err_file"; then STATUS_KIND=none; return; fi
    STATUS_KIND=error
    echo "cf에서 배포 상태를 읽지 못했습니다." >&2
    return
  fi
  if ! json="$(jq -c '.deployments | if type != "array" then error("deployments") elif length == 0 then false elif (.[0] | type == "object") then .[0] else error("deployment") end' <<<"$json" 2>/dev/null)"; then
    STATUS_KIND=error
    echo "배포 상태 응답의 형식이 예상과 다릅니다(deployments)." >&2
    return
  fi
  if [ "$json" = false ]; then STATUS_KIND=none; return; fi
  if ! jq -e --arg re "$uuid_re" '
      (.versions | type == "array" and length > 0)
      and all(.versions[]; (.version_id | type == "string" and test($re)) and (.percentage | type == "number" and . >= 0 and . <= 100))
      and (([.versions[].version_id] | unique | length) == (.versions | length))
      and (([.versions[].percentage] | add) as $s | ($s - 100) * ($s - 100) < 0.0001)' <<<"$json" >/dev/null 2>&1; then
    STATUS_KIND=error
    echo "배포 상태 응답의 형식이 예상과 다릅니다(versions[].version_id·percentage)." >&2
    return
  fi
  STATUS_KIND=ok
  STATUS_JSON="$json"
}

# 조회 오류나 배포 상태가 아직 요청과 다르면 RETRIES번까지 다시 읽는다.
read_status() {
  local expected="${1:-}" attempt=1
  while :; do
    read_status_once
    if [ -z "$expected" ]; then
      [ "$STATUS_KIND" != error ] && return 0
    elif [ "$STATUS_KIND" = ok ] && jq -e --argjson expected "$expected" '
      (.versions | map({version_id, percentage}) | sort_by(.version_id)) == ($expected | sort_by(.version_id))
    ' <<<"$STATUS_JSON" >/dev/null; then
      return 0
    fi
    [ "$attempt" -ge "$RETRIES" ] && return 1
    echo "  다시 시도합니다($attempt/$RETRIES)" >&2
    attempt=$((attempt + 1))
    sleep "$RETRY_SLEEP"
  done
}

# 단독 100% 버전 id(없으면 빈 문자열)
sole_version() { jq -r 'if (.versions | length) == 1 and .versions[0].percentage == 100 then .versions[0].version_id else "" end' <<<"$STATUS_JSON"; }
# 가장 큰 비중의 버전 id
top_version() { jq -r '.versions | max_by(.percentage) | .version_id' <<<"$STATUS_JSON"; }

deployment_versions() {
  jq -cn --arg target "$1" --arg candidate "$2" '
    [{version_id: $target, percentage: 100}]
    + if $candidate == "" then [] else [{version_id: $candidate, percentage: 0}] end
  '
}

create_deployment() {
  local versions="$1" message="$2" body
  shift 2
  body="$(jq -cn --argjson versions "$versions" --arg message "$message" '
    {strategy: "percentage", versions: $versions, annotations: {"workers/message": $message}}
  ')" || return 1
  if ! "$CF_BIN" workers deployments create --worker "$worker" --body "$body" "$@" >/dev/null 2>"$err_file"; then
    echo "cf에서 Worker 배포를 생성하지 못했습니다." >&2
    return 1
  fi
}

cmd="${1:-}"
case "$cmd" in
  name)
    echo "$worker"
    ;;
  uploaded-id)
    tag="${2:?업로드 태그가 필요합니다}"
    message="${3:?업로드 메시지가 필요합니다}"
    for ((attempt = 1; attempt <= RETRIES; attempt++)); do
      if version="$("$CF_BIN" workers versions list --worker "$worker" --per-page 100 2>"$err_file" |
        jq -er --arg tag "$tag" --arg message "$message" --arg re "$uuid_re" '
          select(type == "array")
          | map(select(.annotations["workers/tag"] == $tag and .annotations["workers/message"] == $message))
          | select(length == 1) | .[0].id | strings | select(test($re))
        ' 2>/dev/null)"; then
        echo "$version"
        exit 0
      fi
      if [ "$attempt" -lt "$RETRIES" ]; then sleep "$RETRY_SLEEP"; fi
    done
    exit 1
    ;;
  current)
    read_status
    case "$STATUS_KIND" in
      none) exit 0 ;;
      error) echo "FAIL 지금 Worker 버전을 확인하지 못했습니다. 되돌릴 곳을 모르므로 배포하지 않습니다." >&2; exit 1 ;;
    esac
    if [ -z "$(sole_version)" ]; then
      echo "::warning::여러 버전이 트래픽을 나눠 받는 중입니다($(jq -r '[.versions[] | "\(.version_id[0:8]) \(.percentage)%"] | join(", ")' <<<"$STATUS_JSON")). 실패하면 가장 큰 비중의 버전을 100%로 되돌립니다." >&2
    fi
    top_version
    exit 0
    ;;
  current-single)
    read_status
    [ "$STATUS_KIND" = ok ] && version="$(sole_version)" && [ -n "$version" ] || {
      echo "FAIL 준비 확인 전에 현재 Worker 단독 100% 버전이 필요합니다." >&2
      exit 1
    }
    echo "$version"
    ;;
  deployed-tag)
    read_status
    [ "$STATUS_KIND" = ok ] || exit 1
    id="$(sole_version)"
    [ -n "$id" ] || { echo "100% 트래픽을 받는 버전이 하나가 아닙니다" >&2; exit 1; }
    if ! tag="$("$CF_BIN" workers versions get "$id" --worker "$worker" 2>"$err_file" | jq -er '.annotations["workers/tag"] // empty' 2>/dev/null)"; then
      echo "버전 $id 의 tag를 읽지 못했습니다" >&2; exit 1
    fi
    [[ "$tag" =~ ^[0-9a-f]{7,40}$ ]] || { echo "버전 $id 의 tag가 커밋 SHA가 아닙니다" >&2; exit 1; }
    echo "$tag"
    exit 0
    ;;
  deploy)
    target="${2:-}" message="${3:-}" candidate="${4:-}"
    if ! [[ "$target" =~ $uuid_re && -n "$message" && "$target" != "$candidate" &&
        ( -z "$candidate" || "$candidate" =~ $uuid_re ) ]]; then
      echo "배포할 버전 UUID와 메시지가 필요합니다." >&2
      exit 2
    fi
    versions="$(deployment_versions "$target" "$candidate")" || exit 1
    create_deployment "$versions" "$message" || exit 1
    if ! read_status "$versions"; then
      echo "FAIL 현재 Worker 배포 목록에서 요청한 버전과 트래픽 비율을 확인하지 못했습니다." >&2
      exit 1
    fi
    ;;
  rollback)
    target="${2:-}"
    [[ "$target" =~ $uuid_re ]] || { echo "되돌릴 버전 id가 필요합니다(UUID)" >&2; exit 2; }
    versions="$(deployment_versions "$target" "")" || exit 1
    attempt=1
    while :; do
      if create_deployment "$versions" "$ROLLBACK_MESSAGE"; then break; fi
      # Cloudflare blocks restoring a version with changed secrets unless forced (10220).
      if grep -Fq '[10220]' "$err_file" &&
          create_deployment "$versions" "$ROLLBACK_MESSAGE" --bypass-deployment-checks; then break; fi
      echo "되돌리기 실패($attempt/$RETRIES)" >&2
      if [ "$attempt" -ge "$RETRIES" ]; then
        echo "FAIL 자동 되돌리기에 실패했습니다. 직접 확인하세요(web/ 에서): bash scripts/worker-version.sh rollback $target" >&2
        exit 1
      fi
      attempt=$((attempt + 1))
      sleep "$RETRY_SLEEP"
    done
    if read_status "$versions"; then
      echo "ok   Worker가 버전 $target (100%) 으로 되돌려졌습니다"
      exit 0
    fi
    if [ "$STATUS_KIND" = ok ]; then
      echo "FAIL 되돌린 뒤 상태가 $target 단독 100%가 아닙니다($(jq -r '[.versions[] | "\(.version_id) \(.percentage)%"] | join(", ")' <<<"$STATUS_JSON")). 직접 확인하세요." >&2
    else
      echo "FAIL 되돌린 뒤 상태를 확인하지 못했습니다. 직접 확인하세요(web/ 에서): pnpm exec cf workers deployments list --worker $worker" >&2
    fi
    exit 1
    ;;
  *)
    echo "사용법: worker-version.sh name | uploaded-id <tag> <message> | current | current-single | deployed-tag | deploy <version-id> <message> [candidate-id] | rollback <version-id>" >&2
    exit 2
    ;;
esac
