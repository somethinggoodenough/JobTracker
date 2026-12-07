// Worker bindings and vars, handed over by src/entrypoints/worker.ts on every request.
// Nothing else imports "cloudflare:workers", so every module stays loadable in plain
// Node (the local crawl process, tests and tools); there the env is simply empty.
let current: Cloudflare.Env | undefined;

export function setWorkerEnv(env: Cloudflare.Env) {
  current = env;
}

/** The Worker env, or undefined outside the Worker runtime. */
export function workerEnv(): Cloudflare.Env | undefined {
  return current;
}
