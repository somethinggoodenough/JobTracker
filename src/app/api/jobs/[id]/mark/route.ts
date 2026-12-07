import { z } from "zod";
import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { markJob } from "@/modules/jobs";
import { hiddenReasons, type HiddenReason } from "@/modules/jobs/domain/marks";

type Context = { params: Promise<{ id: string }> };
const change = z.object({
  seen: z.boolean().optional(),
  hidden: z.boolean().optional(),
  reason: z.enum(Object.keys(hiddenReasons) as [HiddenReason, ...HiddenReason[]]).nullable().optional(),
}).refine(value => value.seen !== undefined || value.hidden !== undefined, "seen 或 hidden 至少提供一个");

/** { seen?: boolean, hidden?: boolean, reason? } */
export async function PUT(request: Request, context: Context) {
  return handle(async () => {
    const id = Number((await context.params).id);
    const parsed = change.safeParse(await request.json());
    if (!Number.isInteger(id) || id <= 0 || !parsed.success) return Response.json({ error: "无效职位或参数" }, { status: 400 });
    return Response.json({ mark: await markJob(getD1(), id, parsed.data) }, { headers: NO_STORE });
  }, { status: 500, message: "更新职位状态失败" });
}
