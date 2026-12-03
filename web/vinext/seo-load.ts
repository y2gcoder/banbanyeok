import { manifest, pairs } from "virtual:banbanyeok-seo";
import { parseSeoSite, type SeoSite } from "../src/lib/seo/parse-site";

let site: SeoSite | undefined;
export function loadSeoSite(): SeoSite {
  site ??= parseSeoSite(Buffer.from(pairs), manifest);
  return site;
}
