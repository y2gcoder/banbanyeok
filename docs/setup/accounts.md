# 직접 만들어야 할 계정과 키

작성 2026-11-12. 모든 키와 토큰의 원본은 **개인 1Password의 `banbanyeok` vault**에 둔다. 이 문서에는 값을 절대 적지 않는다. 항목 이름만 적는다.

상태: ⬜ 안 함 · 🟨 진행 중 · ✅ 완료

## 지금 필요 (웨이브 0~1)

| 상태 | 계정 / 키 | 왜 필요한가 | 언제 | 1Password 항목 | 비용 | 링크 |
|---|---|---|---|---|---|---|
| ✅ | GitHub SSH 서명·인증 키 | 커밋 서명(Verified) | 완료 | `Dev / github-y2gcoder` | 0 | — |
| ✅ | 1Password `banbanyeok` vault | 비밀값 원본 | 완료 | — | 0 | — |
| ✅ | GitHub 저장소 `y2gcoder/banbanyeok` (퍼블릭, AGPL-3.0) | 모노레포 | 2026-11-12 공개. secret scanning·push protection·Dependabot 알림 켬 | — | 0 | https://github.com/new |
| ✅ (2026-11-14, 일반 인증키) | 서울 열린데이터광장 인증키 | 전체 지하철 시간표, 역 정보, 최단경로 대조 (`sample` 키는 5건 제한) | 웨이브 1 (P2 파이프라인) | `seoul-opendata` | 0 | https://data.seoul.go.kr |
| ✅ (2026-11-15, 개발계정 하루 약 10,000건) | 공공데이터포털 TAGO 지하철정보 활용신청 | 서울 외 수도권 노선 시간표 (개발계정 자동승인). `.env.tpl`의 `TAGO_SERVICE_KEY`, 사용처는 `tago-fetch`뿐([d1-notes](d1-notes.md)) | D1 | `data-go-kr-tago` | 0 | https://www.data.go.kr/data/15098554/openapi.do |

## 배포 단계에서 필요 (웨이브 2, P8)

| 상태 | 계정 / 키 | 왜 필요한가 | 1Password 항목 | 비용 | 메모 |
|---|---|---|---|---|---|
| ✅ | GCP 프로젝트 `banbanyeok-7eoxn` + 전용 결제 계정 `banbanyeok` | Cloud Run(서버), GCS(데이터 산출물), Secret Manager, WIF(키 없는 배포) | `gcp-project` (프로젝트 ID만) | 무료 구간 내 0원 목표 | 2026-11-13 완료. 예산 알림 월 5천 원(50·90·100%, 예측 100%). gcloud 구성 `banbanyeok`(서울 리전), 저장소 폴더에서는 `mise.local.toml`로 자동 선택. API: run, artifactregistry, secretmanager, storage, iamcredentials, sts, billingbudgets |
| ✅ | Postgres: Supabase 무료(서울), 세션 풀러 | 방, 참여자, 익명 사용자 | 비밀번호는 Secret Manager `database-password`(원본 1Password). URL·사용자는 저장소 변수 `DATABASE_URL`·`DATABASE_USER` | 무료 | 2026-11-14 P8a 배포 완료. 7일 비활동 일시정지는 매일 cleanup Job의 DB 질의로 방지(보장은 아님, p8a-notes 3.5) |
| ✅ | Cloudflare 계정 (Workers) | 웹 호스팅 (Next.js + OpenNext). 상업 이용 가능 | `cloudflare-api-token` (CI 배포용, Edit Cloudflare Workers 템플릿·All zones) | 무료, 필요 시 월 5달러 | 2026-11-14 `banbanyeok-web` 배포 완료(deploy-web 워크플로, 저장소 secret `CLOUDFLARE_API_TOKEN`·`PROXY_SHARED_SECRET`, 변수 `CLOUDFLARE_ACCOUNT_ID`). **무료 플랜 CPU 한도(10ms)를 동적 OG·서버 렌더 페이지가 넘는다 → 유료($5/월) 권고**, 근거는 [p8b-notes](p8b-notes.md) 3절 |
| ⬜ | PostHog | 사용 통계 | `posthog-project-key` (공개되는 `phc_` 키), `posthog-personal-api-key` (필요할 때만) | 무료 (월 100만 이벤트) | US/EU 리전은 S0에서 결정 |
| ✅ | 도메인 `banbanyeok.app` | 공유 링크 신뢰감, 앱 링크(유니버설 링크) 연결 | — | 연 1~2만 원 | 2026-11-14 Cloudflare Registrar에서 구매(zone active, Free). Workers Custom Domain(apex + www)으로 연결, www·workers.dev는 301로 정식 주소 이동. `.app`은 HSTS 내장(https 전용). 저장소 변수 `SITE_DOMAIN` |
| ⬜ | 1Password 서비스 계정 (`banbanyeok-ci`) | CI가 비밀값을 1Password에서 바로 읽기 | 토큰은 GitHub Environment secret으로만 | 0 | **개인 플랜에서 생성 가능한지 확인 필요.** 안 되면 Environment secrets에 수동 동기화 |

## 선택

| 상태 | 계정 / 키 | 왜 | 메모 |
|---|---|---|---|
| ✅ (2026-11-17, #56) | Kakao Developers 앱 | 카카오톡 공유 API(공유 카드 커스텀) | 카카오톡 공유용 앱과 JavaScript 키가 있다. 키는 저장소 변수 `KAKAO_JS_KEY`로 웹 빌드에 들어간다(`deploy-web.yml`). JS 키는 공개되는 값이므로 도메인 제한을 건다. 배포 스모크가 카카오가 이 키와 배포 도메인을 받는지 확인한다 |
| ⬜ | KTDB GTFS 자료 신청 | 초기 그래프 구축 대조용 | 상업 이용·재배포 범위가 확인되기 전에는 사용·커밋하지 않음 |

## 앱 단계에서 필요 (후속)

| 상태 | 계정 | 비용 | 메모 |
|---|---|---|---|
| ⬜ | Google Play Console | 1회 25달러 | 개인 계정은 비공개 테스트 12명 × 14일 요건이 있을 수 있음 (출시 일정에 반영) |
| ⬜ | Apple Developer Program | 연 99달러 | iOS 출시 시점에 가입. 서명 자료는 `banbanyeok-release` vault |

## 체크 규칙

- 키를 발급하면 1Password에 먼저 넣고, 이 표의 상태를 바꾼다.
- 클라이언트(웹/앱)에 들어가는 키는 공개되는 값이다. 숨기지 말고 도메인이나 번들 ID로 제한한다.
- 커밋된 키는 지워도 기록에 남는다. 커밋됐다면 즉시 재발급한다.

## GCP 리소스 (2026-11-14)

| 리소스 | 값 | 메모 |
|---|---|---|
| 데이터 산출물 버킷 | `gs://banbanyeok-7eoxn-artifacts` (서울, 비공개, 균일 접근, soft delete 끔) | 해시 이름 산출물 + `manifest.json`. 오래된 버전 정리는 발행기가 "최근 N개 보관"으로 한다(나이 기반 자동 삭제는 쓰지 않음: 데이터가 오래 안 바뀌면 현재 버전이 지워질 수 있음) |
| OIDC (WIF) | 풀 `github`, 공급자 `banbanyeok-repo`, 저장소 ID 조건 | `gcp-auth-check` 워크플로로 토큰 발급 확인 |
| 배포 서비스 계정 | `github-deployer` | 아직 프로젝트 권한 없음. P8에서 최소 권한 부여 |
| 웹 배포 저장소 설정 | secrets `CLOUDFLARE_API_TOKEN`, `PROXY_SHARED_SECRET`. 변수 `CLOUDFLARE_ACCOUNT_ID`, `POSTHOG_PROJECT_KEY`, `POSTHOG_HOST`, `SERVER_ORIGIN`, `SITE_DOMAIN`, `SITE_INDEX`(출시 스위치, 비어 있으면 noindex) | 값은 문서에 적지 않는다. [p8b-notes](p8b-notes.md) |
| GitHub 저장소 변수 | `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `GCP_ARTIFACT_BUCKET` | 비밀이 아닌 식별자라 secrets가 아닌 variables |
| main 브랜치 보호 | PR 필수(승인 0), `ci-ok`·`gitleaks` 필수, 서명 커밋, 일직선 이력, squash 병합만 | 관리자는 우회 가능 |

### P8a 추가 리소스 (2026-11-14, `infra/gcp/bootstrap.sh`로 생성)

| 리소스 | 값 | 메모 |
|---|---|---|
| Artifact Registry | `asia-northeast3-docker.pkg.dev/banbanyeok-7eoxn/server` (이미지 `server`, `migrate`) | 이미지별 최근 3개 유지 |
| Cloud Run 서비스 | `server` (1 vCPU·512Mi·동시성 40·max 2·min 0·boost, 공개 호출) | 앞단이 `/healthz`를 예약하므로 `/v1/healthz` 사용 |
| Cloud Run Job | `migrate`(Liquibase), `cleanup`(서버 이미지, 인자 `cleanup`), `db-backup`(pg_dump 17) | |
| Cloud Scheduler | `cleanup-daily`(매일 04:00 KST), `db-backup-weekly`(월 03:17 KST) | 만료 정리 + DB 깨우기 / 주간 백업. 무료 3개 한도 중 2개 |
| 서비스 계정 | `server-runtime`, `db-migrator`, `db-backup`, `scheduler-invoker` | 권한 표: [p8a-notes](p8a-notes.md) 2절 |
| 백업 버킷 | `gs://banbanyeok-7eoxn-backups` (비공개, 30일 후 삭제, soft delete 끔) | 주 1회 Cloud Run Job `db-backup`(Scheduler `db-backup-weekly`, 월 03:17 KST). 이미지 `server/backup` |
| 로그 | 일반 로그 버킷 `default-seoul`(서울, 30일). `_Required`(감사)는 global 고정 | p8a-notes 3.8 |
| Secret Manager | `database-password`, `token-pepper`, `proxy-shared-secret` | 값은 1Password가 원본, 코드·로그에 없음 |
| 저장소 변수 추가 | `DATABASE_URL`, `DATABASE_USER` (선택 `CORS_ALLOWED_ORIGINS`, `RATE_LIMIT_CLIENT_IP_SOURCE`) | 비밀 아님 |
