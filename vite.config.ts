import vinext from "vinext";
import { defineConfig } from "vite";
import "./tools/dev/wrangler-env.mjs";
import { LOCAL_D1, LOCAL_R2, MIGRATIONS_DIR } from "./tools/dev/local-bindings.mjs";

export default defineConfig(async () => {
  // Wrangler snapshots its log path while the Cloudflare plugin is imported,
  // so the env preload above must run first.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    plugins: [
      vinext(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: {
          main: "./src/entrypoints/worker.ts",
          compatibility_flags: ["nodejs_compat", "enable_request_signal"],
          d1_databases: [{ ...LOCAL_D1, migrations_dir: MIGRATIONS_DIR }],
          r2_buckets: [LOCAL_R2],
        },
      }),
    ],
  };
});
