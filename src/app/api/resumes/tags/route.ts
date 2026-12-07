import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { resumeTagFacets } from "@/modules/resumes";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => Response.json({ tags: await resumeTagFacets(getD1()) }, { headers: NO_STORE }),
    { status: 500, message: "读取技术栈失败" });
}
