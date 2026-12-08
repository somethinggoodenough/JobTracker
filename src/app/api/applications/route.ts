import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { applicationError, createApplication, listApplications } from "@/modules/applications";
import { positiveId } from "@/modules/applications/domain/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try { return Response.json(await listApplications(getD1(), new URL(request.url)), { headers: NO_STORE }); }
  catch (error) { return applicationError(error); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { jobId?: unknown; resumeId?: unknown };
    const resumeId = body?.resumeId == null ? null : positiveId(body.resumeId);
    const result = await createApplication(getD1(), positiveId(body?.jobId), resumeId);
    return Response.json(result, { status: result.created ? 201 : 200, headers: NO_STORE });
  } catch (error) { return applicationError(error); }
}
