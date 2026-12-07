import { getD1 } from "@/platform/cloudflare/bindings";
import { handle } from "@/platform/http/handle";
import { deleteSource, verifySource } from "@/modules/sources";

type Context = { params: Promise<{ id: string }> };
const sourceId = async (context: Context) => Number((await context.params).id);

export async function DELETE(_request: Request, context: Context) {
  return handle(async () => {
    const id = await sourceId(context);
    if (!Number.isInteger(id)) return Response.json({ error: "无效来源" }, { status: 400 });
    await deleteSource(getD1(), id);
    return Response.json({ ok: true });
  }, { status: 500, message: "删除来源失败" });
}

/** Verify one source by crawling it now. */
export async function POST(request: Request, context: Context) {
  return handle(async () => {
    const id = await sourceId(context);
    if (!Number.isInteger(id)) return Response.json({ error: "无效来源" }, { status: 400 });
    return Response.json(await verifySource(getD1(), id, request.signal));
  }, { status: 500, message: "验证失败" });
}
