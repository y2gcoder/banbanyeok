# banbanyeok (반반역)

대중교통 이동 부담을 기준으로 만날 지하철역을 추천하는 서비스다(https://banbanyeok.app). Kotlin/Gradle(KMP `shared`, Ktor `server`, `pipeline`), Next.js `web`(pnpm), Python 참조 오라클(`prototype`)로 된 모노레포다.

이 파일은 Codex와 Claude Code가 둘 다 직접 읽는다. `CLAUDE.md`는 만들지 않는다.

## 먼저 읽을 것

- `README.md`: 개발 시작, 로컬 실행, 배포.
- `docs/01-synthesis.md`: 확정된 설계 결정 요약. 근거 조사는 `docs/research/`에 있다.
- 작업하는 폴더에 `AGENTS.md`가 있으면 그것도 따른다(예: `web/AGENTS.md`는 이 저장소의 Next.js 버전 안내다).

## 시작

- 처음 한 번 `mise run setup`, 작업을 시작할 때마다 `mise run doctor`를 실행한다. 태스크 목록은 `mise tasks`로 본다.
- 비밀값이 필요한 명령은 `op run --env-file=.env.tpl -- <명령>`으로 실행한다. 값은 1Password `banbanyeok` vault에만 둔다.

## 변경 흐름

- main은 보호돼 있다. 모든 변경은 브랜치와 PR로 넣고, CI의 `ci-ok`와 `gitleaks`가 통과해야 squash로 병합된다.
- 브랜치 이름은 `y2gcoder/<name>`으로 짓는다. Orca 워크트리가 이 이름으로 만들고, Claude Code 서브에이전트 격리 워크트리도 같은 접두사를 쓴다. 이 접두사가 아닌 브랜치의 커밋은 1Password 서명 승인을 기다리므로 사용자가 자리에 없으면 멈춘다.
- Claude Code 서브에이전트 격리 워크트리(`.claude/worktrees/`)는 그 세션 안에서 PR로 내거나 지운다.
- 커밋은 lefthook 훅(gitleaks, 스테이징된 Kotlin 파일의 ktlint)을 통과시켜서 한다.
- 작업 보고(한 일, 검증, 남은 일)는 PR 본문에 쓴다. `docs/setup/*-notes.md`는 지금까지의 작업 기록이며 새 노트는 만들지 않는다.

## 검증

- PR 전에 `mise run verify`를 돌린다. Gradle 빌드·정적 검사·테스트, Python 오라클 테스트, `golden:check`, 웹 `typecheck`·`lint`·`test`·`check:contracts`를 차례로 돌리고 하나라도 실패하면 멈춘다. 따로 돌릴 것은 웹 `pnpm --filter web e2e`와 Docker가 필요한 `./gradlew integrationTest`다.
- push할 때 lefthook pre-push 훅이 push되는 커밋을 임시 worktree에서 웹 `pnpm lint`한다. 웹 린트 위반은 CI보다 먼저 여기서 멈춘다.
- 사용자 화면 흐름을 바꾸면 같은 PR에서 [검증 스킬](.claude/skills/verify-banbanyeok/SKILL.md)의 [기능 지도](.claude/skills/verify-banbanyeok/features/README.md)와 관련 여정 스크립트를 확인한다. 진입 경로나 선택자가 바뀌면 함께 고치고, 해당 여정을 폰과 데스크톱에서 검증한다.
- 추천 알고리즘이나 골든 데이터를 바꾸면 `mise run golden:regen`으로 다시 만들고 diff를 사용자가 검토하게 한다. 확인만 할 때는 `mise run golden:check`.
- 웹-서버 계약의 원본은 `contracts/openapi.yaml`이다. 계약을 바꾸면 양쪽 생성물(`pnpm --filter web gen:api` 등)을 함께 갱신한다.

## 빌드 자원

여러 작업자가 한 맥의 메모리를 나눠 쓴다. Gradle 데몬과 Kotlin 데몬은 각각 `-Xmx3g`까지 쓴다(`gradle.properties`, Kotlin 데몬은 같은 값을 물려받는다).

- Gradle은 mise가 설치한 JDK로 실행한다(`mise run`, `mise exec`). 임시 디렉터리에 설치한 JDK(`mktemp`, 세션 scratchpad, 임시 `MISE_DATA_DIR`)로 Gradle을 실행할 때는 `env GRADLE_OPTS=-Dorg.gradle.daemon=false 'ORG_GRADLE_PROJECT_kotlin.compiler.execution.strategy=in-process' <명령>`으로 실행한다. 환경 변수라서 mise 태스크 안의 `gradlew`에도 전달되고, 빌드가 끝날 때 Gradle·Kotlin 데몬이 함께 내려간다. JDK 디렉터리를 지운 뒤 남은 Gradle 데몬은 유휴 종료 검사가 계속 실패해서 힙을 쥔 채 남는다(Gradle 9.7.0에서 확인).
- 이 맥은 `~/.gradle/gradle.properties`에서 Gradle 데몬 유휴 시간을 15분으로 정해 두어, mise JDK로 띄운 Gradle 데몬은 쓰지 않으면 스스로 내려간다(Kotlin 데몬은 자기 유휴 시간을 따로 따른다). 다른 작업자의 빌드도 같은 데몬을 쓰므로 그대로 둔다. `gradlew --stop`은 같은 Gradle 버전·같은 Gradle 사용자 홈을 쓰는 모든 작업자의 데몬을 끈다.

## 스킬

- 먼저 호출 범위를 정한다. 이 저장소에 의존하는 스킬은 여기에 둔다. 여러 개인 저장소에서 같은 작업을 직접 호출해야 하면 mstack 또는 dotfiles에서 원본을 관리하고 실제로 쓰는 에이전트의 사용자 경로에 설치한다.
- Claude Code용 스킬은 `.claude/skills/<name>/`, Codex용 스킬은 `.agents/skills/<name>/`에 둔다. 맥의 사용자 경로는 각각 `~/.claude/skills/`, `~/.agents/skills/`다. 호출 조건, 작업 절차, 완료 기준을 두 에이전트에서 같이 쓸 수 있으면 원본 경로 한 곳을 정하고 다른 쪽에서 원본을 가리키는 상대 심볼릭 링크를 둘 수 있다. 기존 원본이 있으면 그 위치를 우선한다.
- 한 에이전트에서만 필요한 절차는 해당 경로에 둔다. 두 에이전트의 도구·훅·권한이나 결과를 만드는 절차가 달라지면 각 경로에 독립적인 `SKILL.md`를 두고 공통 스크립트나 자료는 공유한다. 같은 결과를 여는 방식만 다르면 공통 스킬 안에 도구별 안내를 둔다.

## 기록

- 되돌리기 어렵고, 맥락 없이 보면 의아하고, 실제 트레이드오프가 있었던 결정은 `docs/adr/NNNN-slug.md`에 짧게 남긴다. 지금까지의 결정은 `docs/01-synthesis.md`와 작업 노트에 있으므로 옮기지 않고, 그 부분을 다시 바꿀 때 필요하면 ADR로 남긴다.
- 그 결정이 걸린 부분을 바꾸기 전에 관련 ADR과 `docs/01-synthesis.md`를 읽는다. 결정을 바꾸면 새 ADR을 쓰고 기존 것은 `superseded by ADR-NNNN`으로 표시한다.

## 의존성과 도구

- 게시 후 7일이 지난 버전만 쓴다(mise, `pnpm-workspace.yaml`의 `minimumReleaseAge`, Dependabot cooldown이 같은 규칙이다). 알려진 취약점을 고친 판은 예외로 바로 올리고, 고정한 줄 옆에 CVE나 이슈 번호를 남긴다(예: `mise.toml`의 JDK 주석).
- 도구 버전은 `mise.toml`에 정확히 고정한다. 호환성 때문에 고른 버전은 근거 URL과 확인일을 주석으로 남긴다.

## 외부 쓰기와 위임

이 저장소에서는 push·PR 생성·외부 게시 전에 사용자에게 먼저 확인한다. 아래 작업은 사용자 확인 없이 할 수 있다.

- 작업자 브랜치 `y2gcoder/*`에 커밋·push, `gh pr create`(초안 포함), `gh pr checks --watch`.
- 이 저장소 GitHub 이슈의 생성·댓글·라벨·닫기(닫을 때는 요약 댓글과 함께).
- 병합은 코디네이터만 한다. 사용자 확인 없이 병합할 수 있는 PR은 동작을 바꾸지 않는 리팩터링, 의도한 동작으로 되돌리는 버그 수정(화면 문구·공개 범위·데이터가 바뀌지 않는 것), 배포·CI·지표 스크립트, 문서·조사 기록이다. 조건은 CI 초록 + 다른 계열 모델(Codex↔Claude)의 독립 검토에서 막는 지적이 없는 것.
- 그 밖(기능, 화면 문구, 처리방침, 데이터·막차 노선, 서버 계약 변경, 화면·공개 범위·데이터가 바뀌는 버그 수정)은 사용자가 "머지해"라고 한 뒤에 병합한다.
- 배포: main push가 `.github/workflows/deploy.yml`로 자동 배포한다(기본 서버→웹, PR 라벨 `deploy:web-first`면 웹→서버). 자세한 내용은 `docs/setup/d104-notes.md`.
- 수동 배포 실행과 인프라 변경(gcloud 쓰기)은 코디네이터만 한다. 작업자는 gcloud·배포를 실행하지 않는다.

## 하지 말 것

- main에 직접 커밋·push(코디네이터 포함. 병합은 PR로).
- `--no-verify`, 커밋 명령에 서명 옵션 덧붙이기, 비밀값 출력, `pkill`.
- 키가 필요한 외부 API 호출(작업 지시에 있을 때만 한다).
- 공개 저장소이므로 커밋·PR·이슈에 절대 경로, 로컬 사용자명, 메일을 넣지 않는다.

## 작업 관례

- PR에는 분류 라벨 하나를 붙인다(릴리즈 노트 분류용).
- PR 본문에 `Closes #N`. 여러 단계 이슈는 앞 PR에 `Refs #N`, 마지막 PR에 `Closes #N`.
- 이슈를 만들 때 담당자를 지정한다: `gh issue create --assignee @me`. 맡은 일이 사람 계정으로 남아, 작업 기록과 회고에서 "내가 한 일"을 찾는 기준이 된다. 담당자 없이 만든 이슈는 같은 세션에서 `gh issue edit <N> --add-assignee @me`로 채운다.
- 동작 불변 리팩터는 특성 테스트를 첫 커밋으로 두고, 구조 규칙(Konsist/depcruise)을 같은 PR에 넣는다.
- 처리방침은 기능 PR에서 같이 고치고 병합일에 바로 시행한다.
  - 변경 이력 한 줄과 이전 판 링크는 항상 남긴다.
  - 화면 안내는 중요한 변경(수집 정보, 다른 사람에게 보이는 범위, 외부 전송)만 한다.
  - 이용 통계 항목·목적이 바뀌면 재동의를 받는다.
- 막차: 오차는 반드시 이른 쪽으로 난다. 모르면 끈다.
- 공평 순위(minimax)는 다른 기능 때문에 바뀌면 안 된다.
- Claude Code 작업자는 mstack의 moonpa-mode(`/mstack:moonpa-mode`)로 일한다. 이 항목과 다음 항목은 Claude Code 작업자에게 적용한다.
- Claude Code 작업자는 PR을 올리기 전에 변경 크기에 맞는 mstack 자기 점검을 한다. 작은 변경은 `blast-radius`, 동작·계약·보안이 걸린 변경은 `interrogate`. 결과는 PR 본문 '사전 점검' 절에 짧게 적는다.
- 자기 점검은 다른 계열 모델의 독립 검토를 대신하지 않는다. 목적은 그 검토에서 막는 지적이 되풀이되는 것을 PR 전에 줄이는 것이다.
- moonpa-mode로 Claude Code 작업자를 띄우는 코디네이터는 [작업자 시작 절차](README.md#에이전트-작업자코디네이터용)를 따른다.
