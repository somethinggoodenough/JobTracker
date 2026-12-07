import { z } from "zod";
import { getD1 } from "@/platform/cloudflare/bindings";
import { handle } from "@/platform/http/handle";
import { createSource, listSources, setSourcesPaused } from "@/modules/sources";
import { isAdapterId, type SourceAdapter } from "@/modules/crawling";

export const dynamic = "force-dynamic";

const newSource = z.object({
  name: z.string().optional(),
  url: z.string().optional(),
  adapter: z.string().refine(id => id === "auto" || isAdapterId(id), "未知的来源适配器").optional(),
  enabled: z.boolean().optional(),
  lastError: z.string().optional(),
});

export async function GET() {
  return handle(async () => Response.json({ sources: await listSources(getD1()) }), { status: 500, message: "读取来源失败" });
}

export async function POST(request: Request) {
  return handle(async () => {
    const parsed = newSource.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "来源参数无效" }, { status: 400 });
    const created = await createSource(getD1(), { ...parsed.data, adapter: parsed.data.adapter as SourceAdapter | undefined });
    return Response.json(created, { status: 201 });
  }, { status: 400, message: "添加来源失败" });
}

const pauseMany = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500), paused: z.boolean() });

/** Pause or resume several sources: { ids: number[], paused: boolean }. */
export async function PATCH(request: Request) {
  return handle(async () => {
    const parsed = pauseMany.safeParse(await request.json());
    if (!parsed.success) return Response.json({ error: "请提供来源 ID 列表和 paused" }, { status: 400 });
    return Response.json(await setSourcesPaused(getD1(), parsed.data.ids, parsed.data.paused));
  }, { status: 500, message: "更新来源失败" });
}
