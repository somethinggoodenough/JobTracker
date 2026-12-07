import { readdirSync } from "node:fs";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// ---------------------------------------------------------------------------
// Module boundaries (docs/architecture.md). A module may use another module only
// through its public index ("@/modules/x"), its pure domain/ files, or (from ui/)
// its ui/ components — and only if listed here. Adding a module: add a row.
// ---------------------------------------------------------------------------
const allowedDependencies = {
  catalog: [],
  crawling: ["catalog"],
  resumes: [],
  screening: ["crawling", "catalog"],
  jobs: ["crawling", "screening", "catalog"],
  sources: ["crawling", "catalog", "sync"],
  applications: ["jobs", "resumes", "screening"],
  sync: ["crawling", "screening", "jobs", "catalog", "sources"],
};
const modules = readdirSync(new URL("./src/modules", import.meta.url), { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name);
for (const name of modules) {
  if (!allowedDependencies[name]) throw new Error(`eslint.config.mjs: add src/modules/${name} to allowedDependencies`);
}
const restrict = (patterns, paths = []) => ["error", { patterns, paths }];
const runtimeOnly = { name: "cloudflare:workers", message: "Worker-only API: read bindings through @/platform/cloudflare/env, waitUntil through @/platform/cloudflare/wait-until." };
const deepRelative = { regex: "^\.\./\.\./", message: "Use an \"@/...\" import instead of climbing two or more directories." };

const boundaryConfigs = modules.map(name => {
  const others = modules.filter(other => other !== name);
  const forbidden = others.filter(other => !allowedDependencies[name].includes(other));
  const patterns = [
    deepRelative,
    { regex: "^@/app(/|$)", message: "Modules must not depend on the app layer; pass values in as props or arguments." },
    // Allowed modules: only their index, domain/ or ui/.
    ...(others.length ? [{
      regex: `^@/modules/(${others.join("|")})/(?!domain/|ui/)`,
      message: "Import another module through its index (\"@/modules/<name>\"), domain/ or ui/ only.",
    }] : []),
    ...(forbidden.length ? [{
      regex: `^@/modules/(${forbidden.join("|")})(/|$)`,
      message: `${name} may depend only on: ${allowedDependencies[name].join(", ") || "(no other module)"} (eslint.config.mjs).`,
    }] : []),
  ];
  return { files: [`src/modules/${name}/**/*.{ts,tsx}`], rules: { "no-restricted-imports": restrict(patterns, [runtimeOnly]) } };
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    "dist/**",
    ".vinext/**",
    ".wrangler/**",
    "**/.wrangler/**",
    ".runtime/**",
    "outputs/**",
    "work/**",
  ]),
  {
    rules: {
      // Navigation deliberately uses native <a> links: the local vinext client router's
      // navigation callback fails (see src/app/(dashboard)/directory.tsx).
      "@next/next/no-html-link-for-pages": "off",
      // React Compiler-oriented rules flag established patterns in the existing UI
      // (fetch-on-mount state updates, latest-value refs, Date.now() while rendering).
      // Rewriting them changes UI behaviour; tracked in docs/architecture.md.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
      // Destructuring to omit a field ({ secret: _secret, ...rest }) is intentional.
      "@typescript-eslint/no-unused-vars": ["warn", { varsIgnorePattern: "^_", argsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  {
    // Fixture/repro workers and test helpers.
    files: ["tools/**/*.{mjs,ts}", "tests/**/*.mjs"],
    rules: { "import/no-anonymous-default-export": "off", "@typescript-eslint/no-unused-expressions": "off" },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([deepRelative], [runtimeOnly]) },
  },
  ...boundaryConfigs,
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": restrict([
        deepRelative,
        { regex: "^@/(platform|app|modules)(/|$)", message: "shared/ is the bottom layer: no platform, app or module imports." },
        { regex: "^node:(?!async_hooks$)", message: "shared/ code must run in the browser too (AsyncLocalStorage is the only server-side exception)." },
      ], [runtimeOnly]),
    },
  },
  {
    files: ["src/modules/*/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": restrict([
        deepRelative,
        { regex: "^@/(platform|app)(/|$)", message: "domain/ code is pure: no platform or app imports." },
        { regex: "^@/modules/[a-z-]+(?:/(?!domain/)|$)", message: "domain/ may only import other modules' domain/ files." },
        { regex: "^node:", message: "domain/ code must run in the browser too." },
      ], [runtimeOnly]),
    },
  },
  {
    // Client components: types from a module index are fine, values pull server code
    // into the browser bundle.
    files: ["src/modules/*/ui/**/*.{ts,tsx}", "src/app/**/*.tsx"],
    ignores: ["src/app/api/**", "src/app/mcp/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": ["error", { patterns: [
        { regex: "^@/modules/[a-z-]+$", allowTypeImports: true, message: "UI may import only types from a module index; use domain/ or ui/ for values." },
        { regex: "^@/modules/[a-z-]+/(server|budget|llm|rules|engine|adapters)/", message: "UI must not import server code." },
        { regex: "^@/platform(/|$)", message: "UI must not import platform code." },
      ] }],
    },
  },
  {
    files: ["src/platform/cloudflare/wait-until.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    // Adapters and the crawl engine parse arbitrary third-party JSON; `any` at those
    // edges is deliberate. Everything they return is typed (JobRecord).
    files: ["src/modules/crawling/adapters/**/*.ts", "src/modules/crawling/engine/**/*.ts", "tools/**/*.{mjs,ts}", "tests/**/*.mjs"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  {
    files: ["src/shared/ui/button.tsx", "src/shared/ui/chart.tsx"],
    rules: {
      // Vendored verbatim from shadcn; keep the registry source intact.
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
