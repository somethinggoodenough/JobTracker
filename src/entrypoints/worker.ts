import handler from "vinext/server/fetch-handler";
import { setWorkerEnv } from "@/platform/cloudflare/env";

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    setWorkerEnv(env);
    return handler.fetch(request, env, ctx);
  },
};

export default worker;
