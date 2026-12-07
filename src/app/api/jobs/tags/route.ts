import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { jobTagFacets } from "@/modules/jobs";

export const dynamic = "force-dynamic";

/** Tag counts for the jobs matching the same query parameters as /api/jobs. */
export async function GET(request: Request) {
  return handle(async () => Response.json({ tags: await jobTagFacets(getD1(), new URL(request.url)) }, { headers: NO_STORE }),
    { status: 500, message: "读取技术栈失败" });
}
