import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { listRuns } from "@/modules/sync";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handle(async () => {
    const page = Number(new URL(request.url).searchParams.get("page") || 1);
    return Response.json(await listRuns(getD1(), page), { headers: NO_STORE });
  }, { status: 500, message: "读取同步记录失败" });
}
