import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { defaultJobView, saveDefaultJobView, ViewInputError } from "@/modules/jobs";

export const dynamic = "force-dynamic";

/** The homepage default view: countries, levels, categories, experience and work authorization. */
export async function GET() {
  return Response.json({ view: await defaultJobView(getD1()) }, { headers: NO_STORE });
}
export async function PUT(request: Request) {
  try {
    return Response.json({ view: await saveDefaultJobView(getD1(), await request.json()) }, { headers: NO_STORE });
  } catch (error) {
    const invalid = error instanceof ViewInputError || error instanceof SyntaxError;
    return Response.json({ error: invalid && error instanceof Error ? error.message : "保存默认范围失败" }, { status: invalid ? 400 : 500, headers: NO_STORE });
  }
}
