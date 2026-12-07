import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { applicationDetail, applicationError, deleteApplication, updateApplication } from "@/modules/applications";
import { applicationInput, positiveId } from "@/modules/applications/domain/types";

type Context = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: Context) {
  try {
    const detail = await applicationDetail(getD1(), positiveId((await context.params).id));
    return detail ? Response.json(detail, { headers: NO_STORE }) : Response.json({ error: "申请记录不存在" }, { status: 404 });
  } catch (error) { return applicationError(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const id = positiveId((await context.params).id), input = applicationInput(await request.json());
    return Response.json(await updateApplication(getD1(), id, input), { headers: NO_STORE });
  } catch (error) { return applicationError(error); }
}

export async function DELETE(_request: Request, context: Context) {
  try {
    await deleteApplication(getD1(), positiveId((await context.params).id));
    return Response.json({ ok: true });
  } catch (error) { return applicationError(error); }
}
