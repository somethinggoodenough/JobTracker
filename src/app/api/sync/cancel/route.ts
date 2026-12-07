import { z } from "zod";
import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { cancelRun } from "@/modules/sync";

const cancelRequest = z.object({ runId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) });

export async function POST(request: Request) {
  return handle(async () => {
    const parsed = cancelRequest.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: "请提供要取消的同步任务 ID" }, { status: 400 });
    return Response.json(await cancelRun(getD1(), parsed.data.runId), { headers: NO_STORE });
  }, { status: 400, message: "取消同步失败" });
}
