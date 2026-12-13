# P7 사용 통계(PostHog) 작업 노트

검증일: 2026-11-14. 범위는 웹 클라이언트 계측이다. 서버 계측은 이번 범위가 아니다(끝에 필요성만 제안).

## 한눈에

- **동의(옵트인) 전에는 꺼져 있다.** 키가 있어도 이용자가 동의하기 전에는 PostHog를 불러오지도 초기화하지도 않는다(요청 0건). 자세한 것은 아래 "동의(옵트인)".
- **키가 없으면 완전히 꺼진다.** PostHog 코드를 내려받지도, 초기화하지도, 요청을 보내지도, 저장소에 쓰지도 않는다(e2e로 확인).
- 이벤트 정의의 원천은 `contracts/events.json` 하나다. `pnpm gen:events`가 `web/src/lib/analytics/events.gen.ts`(TS 타입·검증표)를 만든다. `pnpm gen`과 `pnpm check:contracts`에 포함돼 최신이 아니면 CI가 실패한다.
- 금지 속성은 세 겹으로 막는다: ① 생성기가 계약의 금지 이름·조각을 발견하면 생성 실패, ② 추적 함수의 타입이 계약에 없는 속성을 컴파일 오류로 막음, ③ 실행 시 검증이 위반 이벤트를 보내지 않고 테스트 환경에서는 예외를 던짐.
- 익명 `distinct_id`로 시작하고 `identify`는 부르지 않는다.

## 설정

환경 변수(웹 빌드 때 번들에 박히므로 바꾸면 다시 빌드한다). 예시는 `web/.env.example`.

| 이름 | 설명 |
|---|---|
| `NEXT_PUBLIC_POSTHOG_KEY` | 프로젝트 토큰 `phc_…`. 공개돼도 되는 값이다. 개인 API 키 `phx_…`는 형식 검사로 거부한다 |
| `NEXT_PUBLIC_POSTHOG_HOST` | `https://us.i.posthog.com`(US) 또는 `https://eu.i.posthog.com`(EU)만 허용. 키만 있고 호스트가 없거나 다르면 **꺼 둔다**(리전을 추측하지 않는다) |
| `NEXT_PUBLIC_APP_VERSION` | 선택. 공통 속성 `app_version`(예: 커밋 해시). 없으면 `dev` |

- 브라우저의 출처가 `https://banbanyeok.app`인 운영 빌드에서만 수집한다(#294). 개발·로컬·미리보기에서는 키와 기존 동의가 있어도 SDK를 불러오지 않는다.
- 배포(Cloudflare): 빌드 환경 변수에 위 값을 넣는다. 토큰은 비밀이 아니므로 1Password·Secret Manager가 필요 없다(`.env.tpl`의 규칙과 같다).
- 리전(US/EU)은 사용자 결정이다(accounts.md "S0에서 결정"). 국외 이전 고지는 L1 개인정보처리방침과 함께 확인해야 한다.

### 운영자 브라우저 제외 (#294)

1. 배포 후 사용하는 브라우저 프로필마다 [제외 주소](https://banbanyeok.app/#internal-analytics=off)를 한 번 연다. 배포 전부터 열어 둔 탭은 새로고침하거나 닫는다.
2. 저장 후 주소에서 `#internal-analytics=off`가 사라진다. 개발자 도구의 로컬 저장소에서 `bby.analytics.internal-off` 값이 `1`인지 보고, 통계가 발생하는 기능을 써도 Network에 PostHog 요청이 없는지 확인한다.
3. [복원 주소](https://banbanyeok.app/#internal-analytics=on)를 열면 표시가 지워진다. 기존 동의 두 항목이 유효하고 DNT·GPC가 꺼져 있을 때부터 다시 수집한다. 새 프로필·인앱 브라우저·시크릿 창을 쓰거나 사이트 데이터를 지웠다면 제외를 다시 설정한다.

제외 기능은 브라우저에 식별자 없는 중지 표시 하나를 둔다. 제외를 켤 때 기존 통계 식별자가 기기에서 지워지므로, 과거 이벤트를 필터링하려면 먼저 `/privacy`의 ‘통계 설정’에서 자신의 식별자를 확인한다. 제외 전에 수집됐거나 SDK 전송 대기열에 들어간 이벤트는 아래 조회 필터로 다룬다. #221의 자체 합계는 기존 서버 요청에서 날짜·기능별 건수만 센다. 운영자 요청도 포함하며, 브라우저의 제외 상태는 서버에 보내지 않는다.

### PostHog 기본 필터 제안 (#294)

- 운영 프로젝트의 **Filter out internal and test users** 규칙에는 이벤트 속성 **Host**(`$host`)가 정확히 `banbanyeok.app`인 이벤트만 포함한다. `www`, 로컬·미리보기 호스트와 호스트 값이 없는 이벤트는 운영 웹 지표에서 제외한다. [PostHog 기본 이벤트 속성](https://posthog.com/docs/data/events#default-properties)
- 기존 이벤트는 운영자나 테스터 본인이 `/privacy`에서 확인한 **Distinct ID**만 정확히 일치할 때 제외한다. 앱은 이메일이나 사람 프로필을 수집하지 않는다. ID 목록은 운영 설정에서 관리하고 저장소·공개 이슈에 올리지 않는다. 확인되지 않은 ID는 그대로 집계한다.
- 프로젝트 설정에서 새 인사이트에 내부·테스트 제외가 기본 적용되도록 설정한다. 기존 인사이트와 대시보드 타일은 해당 필터가 켜져 있는지 확인한다. [PostHog 테스트 사용자 필터](https://posthog.com/tutorials/multiple-environments#filtering-internal-and-test-users)
- 주간 리포트의 raw HogQL에는 프로젝트 토글이 자동으로 들어간다고 가정하지 말고 각 이벤트 조회에 같은 조건을 명시한다. 예를 들어 `WHERE properties.$host = 'banbanyeok.app' AND distinct_id NOT IN ('<확인한 ID>')`를 적용한다. 확인된 ID가 없으면 ID 조건은 생략한다. 저장된 차트와 주간 SQL에서 같은 기간을 놓고 필터 전후를 비교해, 확인된 ID와 비운영 호스트만 빠졌는지 확인한다. [PostHog SQL 필터](https://posthog.com/docs/sql#sql-insights)

## 개인정보 최소화 (적용한 설정)

`web/src/lib/analytics/tracker.ts`의 `posthogOptions`에 모여 있고 단위 테스트가 값을 고정한다.

| 항목 | 설정 | 이유 |
|---|---|---|
| 자동 수집 | `autocapture: false`, `rageclick`/`capture_dead_clicks`/`capture_heatmaps`/`capture_exceptions`/`capture_performance` 모두 off | 클릭·입력창 텍스트 수집 방지 |
| 페이지뷰 | `capture_pageview: false`, `capture_pageleave: false` | `$current_url`의 쿼리에 출발역이 있다 |
| 세션 녹화·설문·실험·제품 투어·대화 | 모두 `disable_*` | 입력 화면 녹화 방지, 불필요 기능 |
| 외부 스크립트 | `posthog-js/no-external` 빌드 + `disable_external_dependency_loading` | 녹화·설문 코드를 아예 받지 않는다 |
| 시작 요청 | `advanced_disable_flags: true` | `/flags`(원격 설정) 요청 없음. 실제 나가는 요청은 이벤트 전송 `/e/` 하나뿐 |
| 사람 프로필 | `person_profiles: "identified_only"` | `identify` 전에는 익명 이벤트(`$process_person_profile: false`) |
| 저장 | `persistence: "localStorage"`, `save_referrer: false` | 쿠키 없음, 리퍼러 저장 안 함 |
| 추적 거부 | `respect_dnt: true` + 자체 검사로 GPC도 존중(`visit.ts`) | 신호가 있으면 아예 켜지 않는다 |
| URL 속성 | `before_send`(`redact.ts`)가 `$current_url`·`$referrer`·`$pathname`·`$session_entry_*` 등에서 쿼리·해시 제거, `/meet/<역>-<역>` 경로는 `/meet/[pair]`로 | 공유 링크 쿼리·SEO 조합의 역 코드를 남기지 않는다 |
| 원문 UA | `property_denylist: ["$raw_user_agent"]` | 식별력이 큰 값을 보내지 않는다(`$browser`·`$os` 분류는 남는다) |
| 위치 | `before_send`가 `$geoip_disable: true`를 붙인다 | GeoIP 보강 끔 |

### 클라이언트 IP를 저장하지 않는 방법

**SDK 설정으로는 할 수 없다.** posthog-js의 `ip` 옵션은 1.447.3 타입 정의에서 `@deprecated – THIS OPTION HAS NO EFFECT`이고, IP는 SDK가 아니라 수집 서버가 요청에서 읽는다. 공식 방법은 프로젝트 설정이다(출처: https://posthog.com/tutorials/web-redact-properties, "Hiding customer IP address"):

> PostHog 프로젝트 설정 → Data capture(Environment) → **Discard client IP data** 켜기

- **사용자가 해야 할 일**: 프로젝트를 만든 뒤 이 토글을 켠다. 코드로는 강제할 수 없고 이 PR은 PostHog 계정을 건드리지 않았다. 켜기 전에는 키를 배포 환경에 넣지 않는 것을 권한다.
- 코드가 하는 일: `$geoip_disable: true`로 위치 보강을 끈다. 이벤트 속성에 IP·좌표를 넣지 않는다.
- 로컬 저장소 참고: posthog-js가 방문자 브라우저의 localStorage(`ph_<토큰>_posthog`)에 첫 진입 URL(`$initial_person_info`)을 쿼리째 저장한다. 서버로는 보내지 않고(`before_send`가 지운 값이 나간다) 사용자 본인 기기에만 있다. `identify`를 도입할 때 이 값이 `$set_once`로 나가지 않는지 다시 확인한다.

## 이벤트 표

정의: `contracts/events.json`. 아래 "속성"은 계약의 이름이다. 모든 이벤트에 공통 속성 `platform=web`, `app_version`이 붙고, 결과를 본 뒤에는 `data_version`이 붙는다. 출발역(코드·이름)·사람 이름·링크 쿼리·방 ID는 어떤 이벤트에도 없다. **만날 역**은 장소라서 `top1_station_code`, `meeting_station_code`만 허용한다.

| 이벤트 | 속성 | 발생 위치 |
|---|---|---|
| `input_completed` | `participant_count`(2~4), `has_custom_name`(이름 입력 여부만), `mode`, `input_ms` | 입력 화면에서 "만날 역 찾기" 제출. `components/home/home-form.tsx` |
| `result_viewed` | `participant_count`, `mode`, `max_minutes_bucket`(1위의 최장 시간 구간, 후보 없으면 생략), `candidate_count`, `response_time_bucket`(`0-300`/`300-1000`/`1000-3000`/`3000+` ms, 서버를 실제로 부른 경우만), `top1_station_code` | 결과 화면에 새 결과가 나올 때(모드를 바꿔 받은 결과 포함, 자리표시로 이전 결과를 보이는 동안은 제외). `components/result/result-screen.tsx` |
| `mode_switched` | `from_mode`, `to_mode`, `favor_used` | 모드 탭·안내의 "○○ 쪽으로" 버튼. 같은 배려 모드 안에서 대상만 바꾸면 보내지 않는다. `result-screen.tsx` |
| `share_clicked` | `channel`(`system`=카톡으로 보내기의 시스템 공유, `copy`=링크 복사), `link_type=url_state` | `components/share/share-actions.tsx`. `kakao` 채널은 카카오 SDK 공유를 붙일 때 쓴다 |
| `link_opened` | `link_type=url_state`, `is_first_visit`, `referrer_kind`(`direct`/`kakao`/`search`/`other`) | 받은 링크(`/s`) 화면이 열릴 때 한 번. 리퍼러 원문은 보내지 않는다. `result-screen.tsx` + `lib/analytics/visit.ts` |
| `link_person_selected` | `participant_count`, `person_position`(0~3) | 받은 링크의 "나는 누구?"에서 사람을 고를 때(해제는 제외). 누구인지는 보내지 않는다. `result-screen.tsx` |
| `map_app_opened` | `app=kakao`, `rank`(1~3) | 지도에서 보기·길찾기·사람별 길찾기 링크 클릭. `components/result/directions.tsx` |
| `station_chosen` | `rank`, `meeting_station_code`, `mode`, `participant_count`, `link_variant`(`creator`/`received`) | **"이 역으로 정했어요"** 버튼. 카드(1~3위)마다 한 번만 센다. `directions.tsx` |
| `seo_to_input_clicked` | `page_kind`(`pair`/`hub`) | SEO 조합 페이지·허브의 입력으로 가는 버튼. 페이지의 역 조합은 보내지 않는다. `components/seo/start-link.tsx` |

| `analytics_consent_changed` | `granted=true` | 동의를 누른 순간 한 번(동의한 사실의 기록). 거부·철회는 보내지 않는다: 동의하지 않은 사람에게서는 아무것도 보내지 않는다. `lib/analytics/index.ts`의 `setAnalyticsConsent` |

웹이 보내지 않는 계약 이벤트: `room_created`, `participant_joined`(서버 전용), `outcome_answered`("실제로 어디서 만났나" 후속 질문, 아직 UI 없음).

### "이 역으로 정했어요" 동작

- 결과 카드마다(1위 카드, 2·3위 펼침) 지도 버튼 위에 큰 버튼으로 둔다. 문구는 product-ux의 해요체 톤이다.
- 받은 링크에서 "나는 누구?"를 골랐다면 눌러서 바로 **내 카카오맵 길찾기**가 새 탭으로 열린다(`station_chosen` + `map_app_opened`).
- 아니면 사람별 카카오맵 길찾기 목록이 열린다(목록을 열 때 `station_chosen`, 길찾기를 누를 때 `map_app_opened`).
- 출발역을 숨겨 길찾기 링크가 없는 카드는 "정했어요!"로 표시만 하고 이벤트를 보낸다.
- 같은 카드에서 다시 눌러도 한 번만 센다. 기존 "지도에서 보기"·"길찾기"는 아직 비교 중인 사람을 위해 그대로 둔다(지표를 "정했다"와 "둘러봤다"로 나누기 위해).
- "정했어요"는 채택률의 대리 지표다. 실제로 만났는지(`outcome_answered`)와는 다르다. 누르고 마음을 바꾼 경우도 센다.

### 정의가 애매한 값

- `is_first_visit`: "이 기기에서 분석이 켜진 뒤 처음 이벤트를 보낸 페이지 로드"를 첫 방문으로 센다(localStorage `bby.analytics.seen`). 분석이 꺼져 있으면 표시도 남기지 않는다. 입력 화면을 열기만 하고 이벤트를 보내지 않았다면 이후 첫 링크 열기가 첫 방문으로 잡힐 수 있다.
- `response_time_bucket`: 서버 컴포넌트가 미리 받은 첫 결과는 웹 서버→API 시간, 모드를 바꿔 브라우저가 부른 결과는 브라우저→API(같은 출처 rewrite 포함) 시간이다. 캐시에서 바로 나온 결과는 없다. 3초 이상 구간은 콜드스타트 신호로 본다.

## 동의(옵트인)

법적 검토(docs/legal/privacy-policy-review.md 2-1·2-3·2-7) 결론에 따라 사용 통계는 서비스 제공에 필수가 아니므로 **별도 동의를 받은 뒤에만** 수집한다. 사용자가 옵트인으로 확정했다.

- **동의 전에는 아무것도 하지 않는다**: 키가 있어도 동의가 없으면 `track()`은 이벤트를 검증만 하고 버린다(대기열에도 쌓지 않는다). PostHog 코드를 내려받지 않고, 초기화·요청·저장소 쓰기가 없다. 동의 전에 있었던 일은 동의 뒤에도 보내지 않는다(예: 받은 링크를 열고 나중에 동의하면 그 `link_opened`는 없다 → 링크 열람 수는 동의한 사람 기준으로 적게 잡힌다).
- **분리 동의**(사용자 결정, 법 제22조 구분 동의·제28조의8①1호 국외 이전 별도 동의, 검토 2-1 제안 3): ① 이용 통계 **수집·이용**, ② 통계 정보의 **국외 이전**(미국 PostHog, Inc.)을 각각 받는다. **기본값은 둘 다 해제**, **둘 다 동의했을 때만** 통계를 켠다(하나만 동의하면 켜지 않는다).
- **배너**(`components/consent/consent-banner.tsx`, 루트 `Providers`가 붙여 모든 페이지 공통): 처음 방문 시 하단의 작은 안내. 문구는 `consent-text.ts` 한 곳(배너·설정 공용, v2~v4 대조표는 아래 "동의 문구 버전 대조표"). 질문 "서비스 개선을 위해 이용 통계를 모아도 될까요?", 안내 두 문장 "출발역과 이름은 모으지 않아요. 만 14세 이상만 동의할 수 있고, 동의 안 해도 모든 기능을 쓸 수 있어요." + "자세히·언제든 변경: 개인정보 처리방침의 통계 설정"(링크 한 번, `/privacy#analytics-settings`), 체크박스(위아래 한 줄씩) ① "이용 통계 수집·이용에 동의해요 (선택)"(서비스 개선용 · 기능·오류·속도 기록, 무작위 식별자. W4에서 "오류·속도" 추가, v4) ② "미국 PostHog, Inc.로 통계 전송에 동의해요 (선택)"(위 정보를 암호화해 미국으로 보내 분석해요 · 보유 기간은 처리방침 참고). **[모두 거부]와 오른쪽 버튼은 같은 크기·같은 모양**(둘 다 outline, 2열 그리드, 거부가 앞)이고 오른쪽 문구는 둘 다 체크하면 "동의하고 닫기", 그 외 "이대로 닫기"다. 정확히 하나만 체크하면 버튼 위에 "두 가지 모두 체크해야 통계를 모아요."(aria-live polite)가 보이며, 이 줄의 자리는 늘 잡아 두어 배너 높이·체크박스 위치가 변하지 않는다. '모두 동의' 버튼·닫기·나중에는 없다. 아무것도 누르지 않으면 미동의다. 문서 끝의 in-flow `sticky bottom-0`(safe-area 반영)이라 스크롤 중에는 아래에 붙어 있고 맨 아래에서는 배너 높이만큼 본문 아래에 자리가 있어 어떤 입력·버튼도 가리지 않는다. 글자 칸(역 검색 포함)에서 화면 키보드가 열리면 `invisible`+`aria-hidden`(자리는 그대로, 체크 상태 유지)이 된다. 390×844에서 높이 약 289px(W1 전 310px; 처음 줄인 244px에서 목적·"언제든" 복원과 안내 줄 자리 확보로 늘었다). **실기기 iOS 사파리의 화면 키보드 동작은 미검증**(에뮬레이션·`visualViewport` 모의로만 확인).
- **묻지 않는 경우**: 키가 없는 빌드(수집이 없음), 브라우저의 DNT/GPC 신호(미동의로 둠, 기록도 만들지 않음). DNT/GPC는 이미 동의한 기록이 있어도 이긴다.
- **저장**(`lib/analytics/consent.ts`): localStorage `bby.analytics.consent = {v, collect, transfer, at}`(항목별 동의 여부·방침/문구 버전·시각). `v`(`CONSENT_VERSION`, 현재 값은 코드가 원천)가 코드보다 낮으면 선택을 무효로 보고 다시 묻고, 그 기록과 이 기기의 `ph_*` 통계 식별자·첫 방문 표시를 지운다(전송 없음). **규칙은 하나: 사용자에게 보이는 동의 문구가 바뀌면 올린다**(`consent-text.ts` 머리말). 기기에만 있고 서버·PostHog로 보내지 않는다. 한 항목만 동의한 기록은 "일부만 동의"로 보이고 통계는 켜지지 않으며 다시 묻지도 않는다(`/privacy`에서 나머지를 켤 수 있다).
- **철회**: `/privacy`의 "통계 설정"(`#analytics-settings`, 하단 공통 링크 "통계 설정"에서도 이동)에 현재 상태와 **두 항목 각각의 스위치**. **어느 하나라도 끄면** 한 번에(확인 단계 없음) ① 대기 이벤트 폐기 ② `opt_out_capturing()`+`reset()` ③ 이 기기의 통계 식별자(`ph_*` 로컬·세션 저장소, `bby.analytics.seen`) 삭제 ④ SDK 객체 폐기. 다른 탭도 `storage` 이벤트로 같이 멈춘다. PostHog의 옵트아웃 표시(`__ph_opt_in_out_*`)는 식별자가 아니고 이미 만든 SDK 객체가 꺼진 채로 있게 하려고 남기며, 다시 동의하면 초기화 직후 `opt_in_capturing`으로 푼다. 동의 기록은 남긴다(다시 묻지 않기 위해).
- **삭제 요청용 식별자**: 방침이 "이미 수집된 통계는 보유 기간 후 파기, 요청 시 삭제"를 약속하므로 `/privacy` 통계 설정이 이 브라우저의 PostHog `distinct_id`를 보여 주고 복사하게 한다(localStorage의 값을 읽을 뿐 SDK를 부르지 않는다). 철회하면 기기에서는 지워지지만 그 화면에는 "방금 지운 통계 식별자"로 남겨 요청에 쓰게 한다(화면을 떠나면 사라진다). 화면 표시와 클립보드 복사만 하고 어디에도 전송하지 않는다(e2e로 확인). 식별자 자체는 무작위 값이라 개인을 직접 식별하지 않는다.
- **동의 이벤트**: 두 항목 모두 동의한 상태가 되는 순간 `analytics_consent_changed {granted: true}`를 한 번 보낸다(동의 사실의 기록, 첫 이벤트). 거부·일부 동의·철회는 보내지 않는다. 서버로 보내는 것은 이 사실뿐이다.
- **알려진 한계**: 동의한 직후 전체 페이지 이동이 일어나면 직전 이벤트가 배치 전송(약 3초)에 못 실릴 수 있다(beacon으로 비우지만 보장은 아니다).

## 방침 문구와 UI 대조

대조 대상: `web/src/app/privacy/policy.ts`(원본)와 생성물 `docs/legal/privacy-policy.md`. 이 PR이 코디네이터 결정(분리 동의)에 맞춰 방침 문구 3곳을 직접 고쳤다(아래 "수정"). 문구를 더 고치면 `UPDATE_PRIVACY_MD=1 pnpm test src/app/privacy`로 md를 재생성한다. 사용자에게 보이는 동의 문구(배너·통계 설정)가 바뀌었다면 `CONSENT_VERSION`을 올린다.

| 방침의 약속 | 실제 UI·코드 | 결과 |
|---|---|---|
| 처음 방문할 때 통계 수집·이용과 국외 이전에 **대해 각각** 동의 여부를 묻는다(둘 다 처음에는 해제). 두 가지 모두에 동의한 경우에만 수집하며 하나라도 동의하지 않거나 답하지 않으면 수집하지 않는다 | 배너의 체크박스 2개(기본 해제), 둘 다 체크해 저장해야만 켬, 선택 전·일부만 동의는 미수집(PostHog 로딩·요청 0, e2e) | 일치(수정) |
| 동의 화면에서 '만 14세 이상'임을 함께 확인한다 | 배너 문구 "만 14세 이상만 동의할 수 있고"(별도 체크박스 아님) | 일치(확인 방식은 문구 고지) |
| 동의 철회는 개인정보 처리방침 페이지의 '통계 설정'에서 | `/privacy`의 "통계 설정" 섹션(항목별 스위치), 하단 링크 "통계 설정" | 일치 |
| 철회하면 그때부터 수집을 멈춘다 | 어느 항목이든 끄는 즉시 opt-out·저장소 삭제, 이후 요청 0(e2e) | 일치 |
| 이미 수집된 통계는 보유 기간 후 파기, 요청하면 지체 없이 삭제 | 통계 설정에 같은 안내와 삭제 요청용 식별자 표시·복사 | 일치. 서버 쪽 파기·삭제 절차는 운영(PostHog)이며 코드 범위 밖 |
| DNT/GPC가 있으면 통계를 전혀 수집하지 않는다 | 묻지 않고 수집하지 않음, 이미 동의한 기록이 있어도 수집하지 않음(e2e) | 일치 |
| 2항 통계 표 '동의': 통계 수집·국외 이전에 동의했다는 사실(동의하지 않은 경우에는 아무것도 보내지 않음) | 두 항목 모두 동의한 순간 `analytics_consent_changed {granted:true}` 한 번만 전송. 거부·일부 동의·철회·무응답은 전송 없음 | 일치(수정) |
| 11항 통계 식별자·`bby.analytics.seen`: 동의한 경우만, 철회하면 즉시 지워진다 | 동의 전에는 만들지 않음(e2e), 철회하면 즉시 삭제(e2e) | 일치(수정) |
| 11항 통계 동의 여부(로컬 저장소): 수집·이용과 국외 이전 각각의 선택과 선택한 시각 | `bby.analytics.consent = {v, collect, transfer, at}` | 일치(수정) |
| 국외 이전 별도 동의(법 제28조의8①1호)·구분 동의(제22조), 이전받는 자·국가·항목·목적·보유 기간·거부 방법 고지 | 체크박스 ②가 "미국 PostHog, Inc.로 통계 전송에 동의"를 따로 받고 방법(암호화해 전송)·보유 기간(처리방침 참고)을 한 줄로, 항목·목적은 ①에 적음. 거부 방법은 [모두 거부]·체크 해제·통계 설정 | 일치. 보유 기간 `{통계 보존 기간}`·PostHog 문의처 자리표시는 운영자가 채운다(L1) |
| 동의 일시·선택 기록(검토 2-1 제안 6) | 기기에 항목별 여부·버전·`at` 저장, 서버에는 동의한 사실만 | 일치 |

**수정한 방침 문구**(`policy.ts`): ① 2항 동의 받는 방법을 "통계 수집·이용과 국외 이전에 대해 각각 … 두 가지 모두에 동의한 경우에만 수집"으로, 2항 통계 표 '동의' 행을 "통계 수집·국외 이전에 동의했다는 사실"로. ② 11항 통계 식별자·첫 방문 표시의 보존 기간에 "동의를 철회하면 즉시 지워짐" 추가. ③ 11항 통계 동의 여부 설명을 항목별 선택·시각으로. 검토 문서(`privacy-policy-review.md`)의 해당 결정 항목은 "분리 동의 UI 구현(PR #19)"으로 갱신했다.

## 검증

- 단위(Vitest): 계약 개인정보 규칙(금지 이름·조각 주입 시 생성 실패 포함), 생성 파일과 계약 일치, 추적 함수 타입(`@ts-expect-error`)과 실행 시 검증, 키 없음/추적 거부 시 로더·`init`·`capture` 호출 0, 초기화 옵션 고정, `before_send` URL 정리, 구간 경계, 설정 파싱, 유입 분류, "이 역으로 정했어요" 컴포넌트.
- e2e(기본 `pnpm e2e`, CI에서 실행): 키를 비워 빌드한 앱으로 입력 → 결과 → 모드 → 정했어요 → 공유 → 받은 링크 → SEO 페이지를 돌며 **같은 출처 밖으로 나간 요청 0건**, 저장소에 `ph_*`·`bby.analytics*` 없음, 쿠키 없음을 확인한다.
- e2e(켠 빌드, `e2e-analytics/enabled.spec.ts`, **CI 포함**): 가짜 키·EU 호스트로 다시 빌드해 PostHog 요청을 가로채 검사한다. `pnpm e2e`가 키 없는 빌드 e2e에 이어 이것을 차례로 돌린다(워크플로 수정 없이 CI의 `pnpm e2e` 단계에서 실행되고 빌드가 한 번 더 든다). 이것만 돌리려면 `pnpm e2e:analytics`. 같은 `.next`를 쓰므로 동시에 돌리지 않는다.
  - 동의 전(아무것도 누르지 않음): 입력 → 결과 → SEO 페이지까지 써도 외부 요청 0건, `ph_*`·동의 기록 없음. 배너가 핵심 흐름(제출·정했어요 버튼)을 막지 않는다.
  - 거부(모두 거부): 요청 0건, 새로 고쳐도 다시 묻지 않음.
  - 분리 동의: 한 항목만 동의하면(수집·이용만) 요청 0건·저장소 흔적 없음·다시 묻지 않음, `/privacy`에서 나머지를 켜면 그때부터 수집.
  - 동의(두 항목 체크 후 저장): 첫 이벤트가 `analytics_consent_changed`이고(그 전 이벤트 없음), 나간 요청은 `POST …/e/` 하나뿐(`/flags`·`/array/`·녹화·설문 없음), 이벤트는 계약의 8종뿐(`$pageview`·`$autocapture` 없음), 모든 이벤트가 `$process_person_profile: false`·`$geoip_disable: true`이며 `$raw_user_agent` 없음, URL 속성에 `?`·`#` 없음, 출발역 코드·이름·사람 이름·`o=` 흔적 없음.
  - 철회: `/privacy` 통계 설정에서 **한 항목만 꺼도** `ph_*` 식별자가 즉시 지워지고 이후 앱을 써도·새로 고쳐도 새 요청 0건, 다시 켜면 그때부터 다시 전송. 다른 탭에서 철회해도 이 탭이 멈춘다.
  - DNT·GPC: 묻지 않고 이미 동의한 기록이 있어도 수집하지 않으며 `/privacy`에서 스위치가 잠긴다.
  - 접근성: 배너·`/privacy` 통계 설정 axe 위반 0, 체크박스 기본 해제, 키보드(Tab·Space·Enter)로 선택, 모두 거부·저장 버튼 크기 같음, 배너 높이 < 화면의 45%.
  - 삭제 요청용 식별자: `/privacy`가 보여 주는 값이 전송된 이벤트의 `distinct_id`와 같고, 복사되며, 철회 뒤에도 그 화면에 남고(기기에서는 지워짐), 표시·복사·철회 중 식별자를 담은 요청이 없다.
- PostHog는 자동화 브라우저(`navigator.webdriver`)를 봇으로 보고 이벤트를 버린다. 그래서 켠 빌드 e2e는 봇 신호만 테스트 안에서 끈다. 키 없는 기본 e2e에는 영향이 없다.
- Cloudflare Workers 빌드(`pnpm cf:build`) 통과(PostHog는 브라우저에서 동적 import).

## 버전 근거

- `posthog-js` **1.447.3**: npm 레지스트리 `time`의 게시일 2026-11-06T12:58Z, 검증일(2026-11-14)에 8일 경과. 이후 1.447.4(11-09)~1.449.1(11-13)은 7일 미만이라 제외했다. 안정판 dist-tag `latest`는 1.449.1이지만 7일 규칙을 따랐다. pnpm `minimumReleaseAge`(7일)의 해석 정책도 통과했다. 사용 중인 옵션은 모두 이 버전의 `@posthog/types` 정의에서 확인했다.
- 공식 문서: https://posthog.com/docs/libraries/js (옵션·`before_send`), https://posthog.com/tutorials/web-redact-properties (IP·속성 정리), https://posthog.com/docs/data/anonymous-vs-identified-events (`identified_only`).
- `pnpm-workspace.yaml`에 `allowBuilds: core-js: false`를 추가했다. posthog-js의 전이 의존성 core-js의 설치 스크립트는 후원 안내 문구만 출력하며, pnpm 12가 미승인 설치 스크립트를 오류로 처리하기 때문이다.

## 대시보드에서 볼 핵심 지표 3개 (제안)

1. **정했어요 전환율(제품이 쓸모 있는가)**: `result_viewed`를 본 사용자 대비 `station_chosen`을 누른 사용자 비율(퍼널 `input_completed → result_viewed → station_chosen`), 모드별·순위별(`rank`) 분포. 1위 비율이 높고 `rank`가 2·3에도 분포하면 후보 3개가 의미 있다는 신호다. product-ux 6.2의 "상위 3곳 채택 ≥ 70%"에 가까운 대리 지표이고, 실제 채택은 후속 `outcome_answered`로 보정한다.
2. **입력 속도와 응답 속도(30초 목표, 콜드스타트)**: `input_completed.input_ms`의 중앙값·p90(2인 중앙값 ≤ 30초, 90% ≤ 45초)과 `result_viewed.response_time_bucket`에서 `3000+` 비중. 3초 이상 비중이 크면 min 1 상시 가동이나 호스팅을 재검토한다.
3. **공유 → 열람 → 참여(바이럴)**: `share_clicked` 수 대비 `link_opened` 수(공유 1회당 열람 수, 목표 열람 ≥ 참가 인원의 70%), `link_opened` 대비 `link_person_selected` 비율, `is_first_visit` 비중과 `referrer_kind`(kakao 비중). 공유가 새 사용자로 이어지는지 본다.

보조로 `mode_switched`의 `favor_used`(배려 모드 사용 여부, 차별점 2 검증)와 `seo_to_input_clicked`(SEO 유입의 입력 전환)를 같은 대시보드에 둘 수 있다.

## 서버 계측 제안 (이번 범위 아님)

- `room_created`, `participant_joined`: 서버가 권위 있게 보내야 중복이 없다(계약에 이미 `source=server`). `room_hash`는 서버가 계산해 응답에 실어 준다.
- 방 링크의 `link_opened`: 클라이언트가 보내면 방 조회와 중복되므로 서버만 보낸다(계약 주석). 웹은 `url_state` 링크만 보낸다.
- 추천 API 지연: 서버가 `/recommend` 처리 시간·콜드스타트 여부를 직접 재면 웹의 응답 시간 구간(네트워크·rewrite 포함)보다 정확하다. 서버 이벤트로 `dataVersion`·처리 시간 구간을 보내는 것을 권한다.
- `outcome_answered`와 그 질문 UI: 약속 다음 날 같은 링크를 열 때의 한 줄 질문(tech-stack 7.4). "정했어요"의 대리 지표를 실제 값으로 보정한다.
- Kotlin 상수 생성: 서버·앱이 이벤트를 보낼 때 `contracts/events.json`에서 같은 방식으로 생성한다(웹 생성기와 같은 개인정보 검사 규칙을 재사용).

## 결정 필요

1. **PostHog 리전(US/EU)과 "Discard client IP data" 켜기**: 위 설정을 사용자가 해야 한다. 리전에 따른 국외 이전 고지는 L1과 함께 확인한다.
2. ~~웹 동의 UI~~: 아래 "동의(옵트인)"로 구현했다(법적 검토 2-1·2-3·2-7). 방침과 UI의 남은 불일치는 "방침 문구와 UI 대조"에 있다.
3. ~~CI에 켠 빌드 e2e를 넣을지~~: `pnpm e2e`가 이어서 돌리므로 CI에 들어간다(빌드 1회 추가).
4. 페이지 이탈 직전 이벤트 손실: posthog-js는 `pagehide`에서 beacon으로 비우지만, 전체 페이지 이동(SEO → 입력 등) 직전의 마지막 이벤트가 유실될 수 있다. 현재 흐름에서는 허용 가능한 수준이라 별도 처리하지 않았다.

### 동의 문구 버전 대조표
규칙: 고지하는 항목·목적 등 법정 고지 사항이 실질적으로 바뀌면 `CONSENT_VERSION`을 올린다(ADR-0001). 올리면 이전 기록은 무효(다시 묻기)이고 `ph_*` 식별자도 지운다.

| 항목 | v2 (PR #19 ~ #40) | v3 (W1) | v4 (W4) |
|---|---|---|---|
| 안내 | 출발역과 이름은 모으지 않아요. 만 14세 이상만 동의할 수 있고, 동의하지 않아도 서비스는 모두 쓸 수 있어요. 아래 두 가지에 모두 동의해야 통계를 모아요. [개인정보 처리방침]에서 자세히 볼 수 있어요. 언제든 개인정보 처리방침의 통계 설정에서 바꿀 수 있어요. | 출발역과 이름은 모으지 않아요. 만 14세 이상만 동의할 수 있고, 동의 안 해도 모든 기능을 쓸 수 있어요. 자세히·언제든 변경: [개인정보 처리방침의 통계 설정] | v3과 같음 |
| 항목 ① | 이용 통계 수집·이용에 동의해요 (선택) / 어떤 기능을 얼마나 쓰는지(기능별 이용 기록, 무작위 식별자)를 서비스 개선에만 써요. | 이용 통계 수집·이용에 동의해요 (선택) / 서비스 개선용 · 기능별 이용 기록, 무작위 식별자 | 이용 통계 수집·이용에 동의해요 (선택) / 서비스 개선용 · 기능·**오류·속도** 기록, 무작위 식별자 |
| 항목 ② | 통계 정보를 미국 PostHog, Inc.로 보내는 데 동의해요 (선택) / 위 정보를 암호화해 미국으로 보내 분석해요. 보유 기간은 처리방침에서 볼 수 있어요. | 미국 PostHog, Inc.로 통계 전송에 동의해요 (선택) / 위 정보를 암호화해 미국으로 보내 분석해요 · 보유 기간은 처리방침 참고 | v3과 같음 |
| 둘 다 필요 | 항상 표시 | 정확히 하나만 체크했을 때 "두 가지 모두 체크해야 통계를 모아요." | v3과 같음 |
| 오른쪽 버튼 | 선택한 대로 저장 | 둘 다 체크: 동의하고 닫기 / 그 외: 이대로 닫기 | v3과 같음 |

v2에서 v3으로 바꿀 때 동의 범위는 같았다. v4는 W4에서 오류 추적(`$exception`)과 웹 바이탈(`$web_vitals`)을 켜면서 항목에 "오류·속도"를 더했다. 올렸으므로 v3에 동의한 기기도 다시 묻는다(그 전까지 수집하지 않고 `ph_*`도 지운다).

v5(#326)는 첫 방문과 방 초대 링크를 연 기록을 추가하고, 무작위 브라우저·방문 식별자와 방 해시를 써서 같은 방문의 방 만들기·참여와 연결하는 목적을 고지한다. 수집·이용과 국외 이전에 모두 다시 동의한 뒤에만 보낸다.

### 한글 줄바꿈: 여는 괄호가 줄 끝에 혼자 남는 문제 (W1)
- 원인 추정: `globals.css`의 `body { word-break: keep-all; overflow-wrap: anywhere; }`. keep-all에서는 한글 사이를 끊지 않으므로 공백 없이 이어진 긴 덩어리("쓰는지(기능별", "입니다(7항)")가 한 줄에 안 들어가면 `overflow-wrap: anywhere`가 덩어리 안 아무 곳(여는 괄호 바로 뒤 포함)에서 끊는다. Chromium·WebKit(Playwright, 320~412px)에서는 재현하지 못했고 iOS 사파리 실기기 확인은 못 했다.
- 해결: 코드가 아니라 문구에서 해결한다. 한글 바로 뒤 여는 괄호 앞에 공백을 둬 keep-all 덩어리를 짧게 만든다(예 "회사 (미국·싱가포르)입니다 (7항)"). 의미는 그대로, 공백만 바꾼다. 동의 문구는 한글 바로 앞 괄호를 쓰지 않는다. `policy.ts`는 첫 화면에 보이는 intro·summary의 5곳만 고쳤고, 나머지 본문의 법령 인용 같은 "제1항제4호(…)" 형태는 그대로 둔다(같은 현상이 보이면 같은 방식으로 공백을 넣는다).
- 쓰지 않은 방법: U+2060(WORD JOINER)은 `overflow-wrap: anywhere`에서 효과가 보장되지 않고, `<span>`으로 쪼개는 방식은 VoiceOver가 조각별로 읽을 위험이 있어 뺐다.
