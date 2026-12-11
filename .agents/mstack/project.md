# Adapter for y2gcoder/banbanyeok

## Verification surface

`AGENTS.md`의 검증 절을 따른다. 사용자 화면 흐름 변경은 `.agents/skills/verify-banbanyeok/SKILL.md`의 기능 지도에서 관련 여정을 골라 실제 웹·서버·DB를 띄우고 폰과 데스크톱에서 확인한다.

## Pre-PR review

Codex는 기본 커밋 전 diff 검토를 수행한다. 화면 변경의 인터페이스 검토는 `README.md`의 인터페이스 리뷰 스킬 절을 참고한다. Claude Code 작업자의 사전 점검은 `AGENTS.md`의 작업 관례를 따른다.

## Opening a PR

`gh`를 사용하고 PR 본문, 이슈 연결, 분류 라벨은 `AGENTS.md`의 변경 흐름과 작업 관례를 따른다. `issue-to-pr`에서 배정받은 구현자는 `.agents/skills/issue-to-pr/SKILL.md`에 따라 초안 PR에서 결과를 회신한다.

## Shipping and merge

병합 권한은 기본 브랜치의 `AGENTS.md` 중 ‘위임’을 따른다. 병합 절차는 `.agents/skills/issue-to-pr/SKILL.md`를 참고한다. 병합 준비를 보고하기 전에 `ci-ok`, `gitleaks`, 실행 증거, 현재 PR 헤드 SHA에 대한 다른 계열 모델의 독립 리뷰를 확인한다.

## Plan unit

작업 단위당 PR 하나를 사용한다. 여러 단계 이슈의 연결 표기는 `AGENTS.md`의 작업 관례를 따른다.

## Worker prohibitions

작업자 브리프에 `AGENTS.md`의 금지 사항과 작업자의 수동 배포·인프라 변경 금지를 전달한다.

## Checkpoint location

Orca의 `issue-to-pr` 작업은 `.agents/skills/issue-to-pr/SKILL.md`에 따라 해당 워크트리 코멘트와 PR 기록을 사용한다. 그 외에는 mstack 기본 위치를 따른다.

## Worktree setup

- `mise trust`
- `mise run setup`
- `mise run doctor`

## Task tracker

`github`
