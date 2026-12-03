import { env } from "cloudflare:workers";
import { absoluteUrl } from "../src/lib/seo/site";

export async function fetchWorkerAsset(path: string): Promise<Response | null> {
  return env.ASSETS.fetch(new Request(absoluteUrl(path)));
}
