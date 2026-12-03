// Resolving the serve config runs the Cloudflare Vite plugin's type generation
// with the Worker's bindings, compatibility date and flags, without deleting any build output.
import { resolveConfig } from "vite";

process.env.VINEXT = "1";
await resolveConfig({}, "serve", "production", "production");
