import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { applicationError, listFollowUps } from "@/modules/applications";

export const dynamic = "force-dynamic";

/** Applications that need a follow-up now, most urgent first. */
export async function GET() {
  try { return Response.json(await listFollowUps(getD1()), { headers: NO_STORE }); }
  catch (error) { return applicationError(error); }
}
