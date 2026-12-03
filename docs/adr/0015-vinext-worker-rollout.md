# ADR-0015: vinext Worker의 정적 자산과 0% 확인

정적 사이트맵·기본/조합 OG는 데이터·렌더러를 앱과 공유한 채 빌드에서 생성한다. 검색·공유 크롤러가 처음 요청한 PNG부터 같은 결과를 받는다. `/r`과 `/s`의 공유 미리보기는 기존 버전 값과 가림 규칙을 적용하는 동적 응답이다. 정적 자산 경로는 Worker가 정식 출처 이동 및 noindex 정책을 적용하고 현재 버전의 ASSETS에서 읽는다. 해시가 있는 프레임워크 자산은 Cloudflare가 직접 제공한다.

기존 Worker의 단일 100% 버전, apex/www 연결과 workers.dev 주소를 유지한다. 새 빌드를 버전으로 업로드하고 이전 버전 100%와 후보 0%를 설정한다. 실제 정식 주소에 Cloudflare 버전 지정 헤더와 서비스 식별 User-Agent를 붙여 GET만 한다. 리디렉트를 따르지 않고 후보 응답의 버전 ID, 빌드 파일 SHA-256, MIME, noindex와 API health를 검사한다. 홈과 대표 조합 HTML은 vinext 핸들러가 돌려준 후보 ID·제목·본문·canonical·색인 메타를 대조한다. 일시적 자산 404나 버전 전파 중에는 최대 18초 안에서 3초 간격으로 확인하며, 일치한 응답을 모두 받으면 100%로 올린다.

Cloudflare Vite Build Output은 cf가 읽고, Wrangler는 자체 프로젝트 설정을 읽는다. 빌드 디렉터리의 번들과 자산을 별도 임시 Wrangler 프로젝트에 복사해 업로드한다. Wrangler 설정은 엔트리·번들·자산 경로만 그 프로젝트에 맞춰 바꾼다. 승격 검사는 업로드에 쓴 동일 자산과 파일 해시를 대조한다.

Version URL 경로를 열어 두면 공개 주소가 늘고 운영 바인딩을 공유한다. 0% 판별은 Cloudflare가 받은 요청의 버전 헤더와 Worker가 실제 응답에 기록한 버전 ID를 대조한다. 한 위치에서의 확인은 0% 승격 관문이다. 다른 위치로의 자산 전파나 전환 도중 열린 탭의 버전 스큐는 실제 환경에서 확인한다. 새 Worker의 첫 배포 또는 이미 분할된 배포는 직전 단일 버전 확보가 필요하므로 자동 전환 전 별도 운영 절차가 필요하다.

업로드 이후 후보 확인이나 승격 후 스모크가 실패하면 기존 rollback 잡이 직전 버전을 100%로 돌린다. OpenNext의 Worker와 자산은 기존 버전으로 함께 복원되며 도메인 연결은 유지한다. Worker를 실행하는 OG·사이트맵·아이콘·폰트·HTML의 CPU와 요청 수를 다시 측정한다. 무료 한도를 넘긴 Worker 우선 경로의 429를 확인한다. 계정에서 기존 Worker의 도메인, workers.dev 접근, Preview URL 비활성화 여부를 확인한 뒤 전환한다. 버전 업로드/전환은 기존 트리거를 유지하므로 계정에 이미 적용된 설정도 확인한다. 저장소의 OpenNext는 Durable Object 바인딩이나 마이그레이션이 없다. 운영 설정에 별도 등록된 리소스가 있으면 0% 혼합을 시도하기 전에 호환성을 확인한다.

- [Cloudflare 버전 지정](https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/)
- [Cloudflare Version URL](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)
- [Cloudflare Assets 바인딩](https://developers.cloudflare.com/workers/static-assets/binding/)
- [Cloudflare 배포와 트리거 관리](https://developers.cloudflare.com/workers/versions-and-deployments/deployment-management/)
- [Cloudflare Worker 우선 자산 과금·제한](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [Cloudflare Build Output과 cf의 버전 업로드](https://developers.cloudflare.com/cf/projects/#upload-a-version)
- [Wrangler 버전 명령](https://developers.cloudflare.com/workers/wrangler/commands/workers/)
