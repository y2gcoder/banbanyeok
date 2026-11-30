# ADR-0014: 방장이 고른 역을 비교하는 방

- 상태: 구현 진행 중. [#286](https://github.com/y2gcoder/banbanyeok/issues/286)의 제품 결정 1~14는 운영자 확정. 서버 단독 롤백은 운영자 확인(2026-11-30): 받아들인다.
- 근거: [후보 역 비교 기획 §4·5·8·9·10](../research/candidate-compare.md), [ADR-0002](0002-routes-on-request.md), [ADR-0008](0008-region-model.md), [ADR-0011](0011-host-entered-draw-room.md).

## 결정

| 제약 | 구현 결정 |
|---|---|
| C1 공평 순위 | 한 번 읽은 평가 행렬에서 방장 후보의 열을 골라 허용오차 0으로 기존 `rank()`를 호출한다. 전체 공평 1위도 같은 평가의 전체 열에서 구한다. 초 단위 최장·차이·합계가 모두 같으면 역 코드 순이다. 부분집합 순위가 전체 순위의 필터와 같음을 Kotlin 속성 테스트로 확인하고 기존 골든 데이터는 유지한다. |
| C2 생성 경로 | `POST /v1/candidate-rooms`가 방장 한 명과 방을 한 트랜잭션에서 만든다. `/rooms`와 동일한 `RoomCreated`와 `Idempotency-Key`를 쓰고 키는 경로별로 구분한다. 옛 서버가 새 경로를 404 또는 405로 거절하면 웹에 생성 실패를 보인다. 배포는 서버→웹, 되돌리기는 웹→서버 순이다. |
| C3 저장 | `rooms.candidate_station_codes`에 선택 순서대로 정식 역 코드를 `text[]`로 둔다. 기존 방은 SQL `NULL`이다. DB 검사 제약은 1차원 배열에 null 원소 없이 서로 다른 3자 소문자 base32 코드 2~5개가 들어 있고, `mode='fair'`, `favor_draw=false`, `favor_pid IS NULL`인지 검사한다. 레지스트리와 후보 축 대조는 서버가 한다. 서버 단독 롤백 시의 판단은 아래에 둔다. |
| C4 불변 | 후보 목록을 수정하는 API를 두지 않는다. 후보와 권역의 불변성은 후보 방을 업데이트할 때의 별도 DB 트리거로 지키고 기존 `share_version` 트리거는 유지한다. 후보를 편집할 수 있게 되면 공유 번호에도 그 변경을 반영한다. |
| C5 권역 | 방장 출발역과 후보를 정식 코드로 바꾼 뒤 권역의 일치를 확인하고, 공통 권역을 방에 저장한다. 참가자가 0명이 되어도 권역을 유지하며 다른 권역 출발역으로 참여하거나 출발역을 수정하면 400 `REGION_MISMATCH`다. 권역 데이터를 끄면 그 권역의 후보는 `available=false`가 되고, 결과·미리보기의 출발역 검증은 ADR-0008을 따른다. |
| C6 응답 비용 | 공통 후보 5곳까지 막차와 경로를 붙인다. 4명 × 5곳의 경로 추출은 ADR-0002의 한 건당 0.1~1ms로 추산하면 2~20ms다. 순위는 같은 행렬과 같은 `timeBasis`에서 계산하고 막차는 순위가 정해진 뒤 붙인다. 일부만 갈 수 있는 후보와 후보 밖 비교에는 막차·경로를 싣지 않는다. |
| C7 계약 갱신 | [OpenAPI](../../contracts/openapi.yaml), [이벤트](../../contracts/events.json), [오류 코드 표](../../contracts/problems.json), 웹 생성물을 같은 PR에서 갱신한다. I-2에서는 I-1 계약 파일을 고정하고, 서버의 라우트 검사에서 `x-implementation-pending` 표시가 있는 생성 경로까지 실제 등록을 확인한다. 서버 구현이 끝나 그 표시는 웹 PR(#288)에서 지웠다. I-6 출시 때는 처리방침 6항·비교표에 후보의 코드와 이름을 쓰고 웹의 처리방침 계약 검사에도 출시된 항목으로 옮긴다. |
| C8 기존 응답 | 기존 방의 방·결과·미리보기 응답을 바이트 단위로 유지한다. `Room.candidates`, `Result.partialCandidates`, `Result.outsideCandidate`, `PreviewRoom.candidates`는 적용 대상에만 보낸다. DTO의 nullable 필드에 `@EncodeDefault(NEVER)`와 기본값 `null`을 써서 전역 `explicitNulls=true`, `encodeDefaults=true`에서도 해당 키를 생략한다. |

## API 세부 규칙

- 생성 요청은 `host`, `candidates`와 선택 입력 `meetingDate`, `meetingTime`, `meetingBand`, `expectedCount`를 받는다. 후보는 지금 데이터의 만날 역이어야 하며 별칭을 정식 코드로 바꾼 뒤 중복을 검사한다. 개수·중복은 400 `INVALID_CANDIDATES`, 만날 역 축에 없으면 400 `INVALID_STATION`, 권역이 다르면 400 `REGION_MISMATCH`, 방장 출발역의 배차 지원이 없으면 409 `SCHEDULE_UNAVAILABLE`이다. 생성 합계는 `CREATE_ROOM`으로 센다.
- 후보 지정 방에서 `PATCH /rooms/{roomId}`에 `fair` 이외의 유효 모드나 `favorTarget`을 보내거나 `POST /rooms/{roomId}/favor-draw/start`를 호출하면 409 `NOT_AVAILABLE_FOR_CANDIDATE_ROOM`이다. 결과의 `mode` 쿼리는 생략 또는 `fair`만 받으며 다른 값은 400 `INVALID_MODE`다. `PUT /rooms/{roomId}/decision`은 기존대로 방 권역의 만날 역을 받는다. 화면에서 정하기는 순위 카드에만 둔다.
- `Room.candidates`는 방장이 고른 순서의 `{stationCode, stationName, available}` 목록이다. 조회할 때 현재 레지스트리에서 별칭과 이름을 해석하고 이름을 찾지 못하면 저장 코드로 표시한다. 지금 방 권역의 만날 역이 아니면 `available=false`로 남겨 두고 결과 계산과 `partialCandidates`에서 뺀다. 데이터 갱신으로 선택 슬롯 여러 개가 정식 코드 하나로 합쳐지면 응답의 선택 슬롯을 보존하고 계산에서는 그 역을 한 번만 쓴다.
- `Result.candidates`는 공통 후보 전부를 순위순으로 보낸다(최대 5곳). `baselineStationCode`는 후보 내 공평 1위이고 없으면 null이다. `partialCandidates`는 유효하지만 한 명 이상이 갈 수 없는 후보를 선택 순서로 보내며 그 참가자의 `times` 칸은 null이다. 해당 후보가 없으면 빈 배열이다. 공통 후보가 없으면 `status=no_common_candidate`다.
- `Result.outsideCandidate`는 전체 공평 1위가 방장이 고른 후보 밖이고, 후보 1위보다 최장 소요시간이 표시 분 기준 5분 이상 짧을 때만 보낸다. 후보 1위가 없으면 5분 문턱을 생략한다. 전체 공평 1위가 없으면 키를 생략한다. 모양은 `MapMiddle`과 같으며 화면에서 표시 분 차이를 계산한다.
- `PreviewRoom.candidates`는 모으는 중부터 선택 순서의 `{stationCode, stationName}` 목록을 싣는다. 결과 단계는 후보 내 1위, 정함 단계는 정한 역을 보여 준다. 후보 지정 방의 미리보기에서는 지도 한가운데와 후보 밖 비교를 생략한다.
- `map_app_opened.rank`와 `station_chosen.rank`의 상한을 5로 올린다(결정 10). 기존 통계 항목과 동의 버전을 쓴다. 결정 14의 유지 범위는 outcome의 서버 API·값·통계·처리방침 항목이다. 후보 지정 방에서는 그 질문을 숨긴다.

## 운영자 확인(2026-11-30): 받아들인다 — 서버 단독 롤백(C3)

서버만 이전 판으로 급히 되돌려야 할 때, 이미 만든 후보 지정 방을 옛 서버가 보통 방으로 표시하고 전체 만날 역을 대상으로 공평 결과를 보여 주는 동작을 받아들인다(운영자 확인 2026-11-30). 새 방 만들기는 옛 서버에 없는 경로에서 실패한다. 데이터베이스 변경을 유지하면 기존 후보 목록과 권역을 보존해 새 서버 복귀 시 후보 비교를 다시 제공할 수 있다. 옛 서버가 모드·사다리·권역을 변경하려는 쓰기는 DB 제약에서 거절될 수 있다.

기존 방의 조회를 거절하는 방식은 후보 지정 방을 아는 판을 미리 배포하고 그 판을 롤백의 하한으로 정해야 한다. 정상 절차는 웹을 먼저 되돌리는 것이며, DB 롤백으로 후보 열을 내리면 후보 목록이 사라지므로 서버 단독 롤백에서는 그 열과 제약을 유지한다.
