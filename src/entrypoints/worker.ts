import handler from "vinext/server/fetch-handler";
import { setWorkerEnv } from "@/platform/cloudflare/env";

export default {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    setWorkerEnv(env);
    return handler.fetch(request, env, ctx);
  },
};
