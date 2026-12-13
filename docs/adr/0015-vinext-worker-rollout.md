# ADR-0015: vinext Worker의 정적 자산과 0% 확인

정적 사이트맵·기본/조합 OG는 데이터·렌더러를 앱과 공유한 채 빌드에서 생성한다. 검색·공유 크롤러가 처음 요청한 PNG부터 같은 결과를 받는다. `/r`과 `/s`의 공유 미리보기는 기존 버전 값과 가림 규칙을 적용하는 동적 응답이다. 정적 자산 경로는 Worker가 정식 출처 이동 및 noindex 정책을 적용하고 현재 버전의 ASSETS에서 읽는다. 해시가 있는 프레임워크 자산(`/_next/static/*`)도 Worker가 ASSETS에서 읽어, 성공 응답에만 1년 immutable 캐시를 붙이고 없는 파일의 404는 `no-store`로 보낸다. 자산 서버의 `_headers`는 상태를 가리지 않고 404에도 1년 캐시를 붙여, 전환·롤백 사이에 옛 탭이 요청한 청크의 404를 브라우저가 1년 동안 기억하기 때문이다. 대가로 이 경로의 요청도 Worker 요청 수에 들어간다.

기존 Worker의 단일 100% 버전, apex/www 연결과 workers.dev 주소를 유지한다. 새 빌드를 버전으로 업로드하고 이전 버전 100%와 후보 0%를 설정한다. 실제 정식 주소에 Cloudflare 버전 지정 헤더와 서비스 식별 User-Agent를 붙여 GET만 한다. 리디렉트를 따르지 않고 후보 응답의 버전 ID, 빌드 파일 SHA-256, MIME, noindex와 API health를 검사한다. 홈과 대표 조합 HTML은 vinext 핸들러가 돌려준 후보 ID·제목·본문·canonical·색인 메타를 대조한다. 이 둘은 빌드 때 만든 정적 캐시이므로, 서버가 연결된 배포에서는 요청 때 렌더링되는 대표 조합의 `/result` 본문(서버가 그린 추천 결과)과 `/s/og`의 링크 그림(기본 그림이 아닌 하루 캐시 PNG)도 후보 버전으로 확인한다. 실제 청크는 1년 캐시와 SHA-256, 없는 청크는 `no-store` 404를 확인한다. 사후 스모크는 생성한 방의 `/r/:id?sv=` 미리보기 그림이 방 카드인지 본다. 일시적 자산 404나 버전 전파 중에는 최대 90초 동안 3초 간격으로 아직 일치하지 않은 경로를 다시 확인한다. 모든 경로에서 후보 응답을 검증하면 100%로 올린다.

Cloudflare Vite 플러그인이 만든 Build Output을 `cf workers versions create --prebuilt`로 업로드한다. 후보 검사기는 이 출력의 자산 파일에서 해시를 읽는다. `API_ORIGIN`과 `CANONICAL_HOST`는 빌드 출력의 Worker 바인딩에 담고, 프록시 공유 비밀은 업로드할 때 주입한다. 업로드마다 고유한 메시지를 붙이고 `cf workers versions list`의 JSON에서 태그와 메시지가 일치하는 후보 UUID 하나를 찾는다. `cf workers deployments create`로 비중을 바꾸고 `cf workers deployments list`의 현재 배포에서 직전 버전과 변경 후 버전·트래픽 비율을 확인한다.

Version URL 경로를 열어 두면 공개 주소가 늘고 운영 바인딩을 공유한다. `cf workers versions create --prebuilt`는 이 설정을 유지하므로, 배포는 업로드 전에 Worker의 `previews_enabled`를 읽어 켜져 있거나 확인할 수 없으면 멈춘다. 0% 판별은 Cloudflare가 받은 요청의 버전 헤더와 Worker가 실제 응답에 기록한 버전 ID를 대조한다. 한 위치에서의 확인은 0% 승격 관문이다. 다른 위치로의 자산 전파나 전환 도중 열린 탭의 버전 스큐는 실제 환경에서 확인한다. 새 Worker의 첫 배포 또는 이미 분할된 배포는 직전 단일 버전 확보가 필요하므로 자동 전환 전 별도 운영 절차가 필요하다.

업로드 이후 후보 확인이나 승격 후 스모크가 실패하면 기존 rollback 잡이 직전 버전을 100%로 돌린다. Worker와 자산은 기존 버전으로 함께 복원되며 도메인 연결은 유지한다. Worker를 실행하는 OG·사이트맵·아이콘·폰트·HTML의 CPU와 요청 수를 다시 측정한다. 무료 한도를 넘긴 Worker 우선 경로의 429를 확인한다. 계정에서 기존 Worker의 도메인과 workers.dev 접근을 확인한 뒤 전환한다. Preview URL이 켜져 있으면 배포가 업로드 전에 멈추므로 대시보드에서 먼저 끈다. 버전 업로드/전환은 기존 트리거를 유지하므로 계정에 이미 적용된 설정도 확인한다. 이 Worker의 빌드에는 Durable Object 바인딩이나 마이그레이션이 없다. 운영 설정에 별도 등록된 리소스가 있으면 0% 혼합을 시도하기 전에 호환성을 확인한다.

- [Cloudflare 버전 지정](https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/)
- [Cloudflare Version URL](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)
- [Cloudflare Assets 바인딩](https://developers.cloudflare.com/workers/static-assets/binding/)
- [Cloudflare 배포와 트리거 관리](https://developers.cloudflare.com/workers/versions-and-deployments/deployment-management/)
- [Cloudflare Worker 우선 자산 과금·제한](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [Cloudflare Build Output과 cf의 버전 업로드](https://developers.cloudflare.com/cf/projects/#upload-a-version)
- [cf 배포 조회와 생성](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/)
