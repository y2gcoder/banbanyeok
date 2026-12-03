import { createHash } from "node:crypto";
import { buildPairPages, type PairPage, type SkippedPair } from "./pair-pages";
import { parseSeoPairs } from "./pairs";

export type SeoSite = {
  dataVersion: string;
  pages: PairPage[];
  skipped: SkippedPair[];
};

function verifyManifest(bytes: Buffer, dataVersion: string, manifestText: string) {
  const manifest = JSON.parse(manifestText) as {
    dataVersion?: string;
    files?: { seoPages?: { bytes?: number; sha256?: string } };
  };
  if (manifest.dataVersion && manifest.dataVersion !== dataVersion) {
    throw new Error(`seo-pairs.json(${dataVersion})과 manifest.json(${manifest.dataVersion})의 dataVersion이 다릅니다`);
  }
  const entry = manifest.files?.seoPages;
  if (!entry) return;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (entry.bytes !== bytes.length || entry.sha256 !== sha256) {
    throw new Error("seo-pairs.json이 manifest.json의 files.seoPages(바이트 수·sha256)와 다릅니다");
  }
}

export function parseSeoSite(bytes: Buffer, manifestText: string | null): SeoSite {
  const file = parseSeoPairs(bytes.toString("utf8"));
  if (manifestText !== null) verifyManifest(bytes, file.dataVersion, manifestText);
  const { pages, skipped } = buildPairPages(file);
  return { dataVersion: file.dataVersion, pages, skipped };
}
