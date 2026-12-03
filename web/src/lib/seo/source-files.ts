import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

type Env = Record<string, string | undefined>;

const DEFAULT_PATH = "../data/artifacts/dev/seo-pairs.json";

export function locateSeoPairs(env: Env, cwd: string): string {
  const explicit = env.SEO_PAIRS_FILE?.trim();
  const path = resolve(cwd, explicit || DEFAULT_PATH);
  if (!existsSync(/* turbopackIgnore: true */ path)) {
    throw new Error(
      `seo-pairs.json을 찾을 수 없습니다: ${explicit || DEFAULT_PATH}. 파이프라인 산출물(data/artifacts/*/seo-pairs.json)을 두거나 SEO_PAIRS_FILE로 경로를 알려 주세요.`,
    );
  }
  return path;
}

export function readSeoSources(path = locateSeoPairs(process.env, process.cwd())) {
  const manifestPath = resolve(dirname(path), "manifest.json");
  return {
    pairs: readFileSync(/* turbopackIgnore: true */ path),
    manifest: existsSync(/* turbopackIgnore: true */ manifestPath)
      ? readFileSync(/* turbopackIgnore: true */ manifestPath, "utf8")
      : null,
  };
}
