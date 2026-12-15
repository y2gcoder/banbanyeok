#!/usr/bin/env bash
# lefthook pre-push 스크립트(lefthook.yml): push되는 커밋을 웹 린트한다. 작업 트리가 아니라 커밋을 본다(작업 트리에서만 고친 위반, 다른 브랜치 push를 놓치지 않게).
# 커밋마다 깨끗한 임시 worktree를 만들고 지금 체크아웃의 node_modules를 빌려 쓴다. 의존성(pnpm-lock.yaml)이 다르면 빌릴 수 없어 멈춘다.
# 입력: git pre-push 표준 입력(<local ref> <local sha> <remote ref> <remote sha>).
# 웹 변경이 없는 push만 건너뛴다. 범위는 <remote sha>..<local sha>이고, 범위를 확정할 수 없으면(새 ref, 로컬에 없는 remote sha)
# 건너뛰지 않고 린트한다. 다른 원격 추적 ref로 빼면 그 원격에는 있어도 push 대상에는 처음 들어가는 웹 변경을 놓친다.
set -euo pipefail

# 웹 린트 결과를 바꿀 수 있는 경로.
WEB_PATHS=(web pnpm-lock.yaml pnpm-workspace.yaml package.json)

# $1(local sha)까지 push되는 커밋이 WEB_PATHS를 바꿀 수 있는가. $2는 remote sha. 범위를 모르면 바꿀 수 있다고 본다.
touches_web() {
  local local_sha=$1 remote_sha=$2
  [[ "$remote_sha" =~ ^0+$ ]] && return 0
  git cat-file -e "$remote_sha^{commit}" 2>/dev/null || return 0
  ! git diff --quiet "$remote_sha" "$local_sha" -- "${WEB_PATHS[@]}"
}

root=$(git rev-parse --show-toplevel)
status=0
checked=" "
while read -r local_ref local_sha _remote_ref remote_sha; do
  [[ -z "${local_sha:-}" || "$local_sha" =~ ^0+$ ]] && continue # 브랜치 삭제
  if ! touches_web "$local_sha" "${remote_sha:-0}"; then
    echo "pre-push: $local_ref(${local_sha:0:8})는 웹 변경이 없어 건너뛴다."
    continue
  fi
  [[ "$checked" == *" $local_sha "* ]] && continue
  checked+="$local_sha "
  if ! git diff --quiet "$local_sha" -- pnpm-lock.yaml; then
    echo "pre-push: $local_ref의 pnpm-lock.yaml이 지금 체크아웃과 달라 린트할 수 없다. 그 브랜치를 체크아웃하고 pnpm install 뒤 push한다." >&2
    status=1
    continue
  fi
  tmp=$(mktemp -d)
  cleanup() { git -C "$root" worktree remove --force "$tmp/wt" >/dev/null 2>&1 || true; rm -rf "$tmp"; }
  trap cleanup EXIT
  git -C "$root" worktree add --quiet --detach "$tmp/wt" "$local_sha"
  ln -s "$root/node_modules" "$tmp/wt/node_modules"
  ln -s "$root/web/node_modules" "$tmp/wt/web/node_modules"
  echo "pre-push: $local_ref(${local_sha:0:8}) 웹 린트"
  if ! (cd "$tmp/wt/web" && pnpm lint); then
    echo "pre-push: $local_ref(${local_sha:0:8})에 웹 린트 위반이 있다. 커밋을 고친 뒤 push한다." >&2
    status=1
  fi
  cleanup
  trap - EXIT
done
exit "$status"
