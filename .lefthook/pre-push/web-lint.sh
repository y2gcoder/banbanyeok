#!/usr/bin/env bash
# lefthook pre-push 스크립트(lefthook.yml): push되는 커밋을 웹 린트한다. 작업 트리가 아니라 커밋을 본다(작업 트리에서만 고친 위반, 다른 브랜치 push를 놓치지 않게).
# 커밋마다 깨끗한 임시 worktree를 만들고 지금 체크아웃의 node_modules를 빌려 쓴다. 의존성(pnpm-lock.yaml)이 다르면 빌릴 수 없어 멈춘다.
# 입력: git pre-push 표준 입력(<local ref> <local sha> <remote ref> <remote sha>).
# 웹 변경이 없는 push는 건너뛴다. 범위는 원격에 그 ref가 있으면 <remote sha>..<local sha>, 새 ref면 어느 원격 추적 ref에도 없는 커밋이다.
set -euo pipefail

# 웹 린트 결과를 바꿀 수 있는 경로.
WEB_PATHS=(web pnpm-lock.yaml pnpm-workspace.yaml package.json)

# $1(local sha)까지 push되는 커밋이 WEB_PATHS를 바꾸는가. $2는 remote sha.
touches_web() {
  local local_sha=$1 remote_sha=$2
  if [[ ! "$remote_sha" =~ ^0+$ ]] && git cat-file -e "$remote_sha^{commit}" 2>/dev/null; then
    if git diff --quiet "$remote_sha" "$local_sha" -- "${WEB_PATHS[@]}"; then return 1; fi
  else
    [[ -n "$(git log -n1 --format=%H "$local_sha" --not --remotes -- "${WEB_PATHS[@]}")" ]]
  fi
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
