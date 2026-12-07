import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { listJobs } from "@/modules/jobs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(async () => Response.json(await listJobs(getD1(), new URL(request.url)), { headers: NO_STORE }),
    { status: 500, message: "读取职位失败" });
}
