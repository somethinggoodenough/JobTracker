import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { applicationError, snoozeFollowUp } from "@/modules/applications";
import { positiveId } from "@/modules/applications/domain/types";

type Context = { params: Promise<{ id: string }> };

/** Hide from the follow-up list for { days } (1–30). Does not change the record version. */
export async function POST(request: Request, context: Context) {
  try {
    const body = await request.json() as { days?: unknown };
    return Response.json(await snoozeFollowUp(getD1(), positiveId((await context.params).id), Number(body?.days)), { headers: NO_STORE });
  } catch (error) { return applicationError(error); }
}
