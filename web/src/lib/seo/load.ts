/**
 * 사전 계산 파일을 읽는 **빌드 시** 로더(node:fs). SEO 페이지·사이트맵·next.config가 쓰며, 정적 생성 결과만 배포되므로
 * Workers 런타임에서는 실행되지 않는다(`dynamicParams = false`).
 *
 * 읽는 곳: 환경 변수 `SEO_PAIRS_FILE`(명시한 경로), 없으면 `../data/artifacts/dev/seo-pairs.json`.
 * 파일이 없으면 빌드를 멈춘다(개발용 표본으로 조용히 넘어가면 가짜 추천이 공개될 수 있다).
 *
 * 같은 폴더의 manifest.json이 `files.seoPages`를 가지면 바이트 수·sha256과 dataVersion을 대조한다(contracts/data-format.md §5 검증 ③).
 */
import { parseSeoSite, type SeoSite } from "./parse-site";
import { locateSeoPairs, readSeoSources } from "./source-files";

type Env = Record<string, string | undefined>;

let memo: { key: string; site: SeoSite } | null = null;

export function loadSeoSite(env: Env = process.env, cwd: string = process.cwd()): SeoSite {
  const path = locateSeoPairs(env, cwd);
  if (memo?.key === path) return memo.site;
  const { pairs, manifest } = readSeoSources(path);
  const site = parseSeoSite(pairs, manifest);
  memo = { key: path, site };
  return site;
}
