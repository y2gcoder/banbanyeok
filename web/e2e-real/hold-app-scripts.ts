import type { Page } from "@playwright/test";

export async function holdAppScripts(page: Page, baseURL: string) {
  const seen = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const origin = new URL(baseURL).origin;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.resourceType() === "script" && new URL(request.url()).origin === origin) {
      seen.resolve();
      await gate.promise;
    }
    await route.continue();
  });
  return { held: seen.promise, release: gate.resolve };
}
