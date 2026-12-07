// Preload for every local wrangler command (`node --import ./tools/dev/wrangler-env.mjs ...`).
// Keeps wrangler/miniflare logs and registries inside the checkout and turns off telemetry.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const projectRoot = fileURLToPath(new URL("../../", import.meta.url));
export const runtimeRoot = path.join(projectRoot, ".runtime");

const defaults = {
  CLOUDFLARE_CF_FETCH_ENABLED: "false",
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_WRITE_LOGS: "false",
  WRANGLER_LOG_PATH: path.join(runtimeRoot, "wrangler/logs"),
  WRANGLER_REGISTRY_PATH: path.join(runtimeRoot, "wrangler/dev-registry"),
  MINIFLARE_REGISTRY_PATH: path.join(runtimeRoot, "wrangler/registry"),
};
for (const [name, value] of Object.entries(defaults)) process.env[name] ??= value;

process.chdir(projectRoot);
for (const directory of [path.dirname(process.env.WRANGLER_LOG_PATH), process.env.WRANGLER_REGISTRY_PATH, process.env.MINIFLARE_REGISTRY_PATH]) {
  mkdirSync(directory, { recursive: true });
}
