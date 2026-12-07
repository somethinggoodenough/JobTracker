import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { applicationError, resumeUsage } from "@/modules/applications";

export const dynamic = "force-dynamic";

/** How often each library resume was used and how many of those applications got a reply. */
export async function GET() {
  try { return Response.json({ usage: await resumeUsage(getD1()) }, { headers: NO_STORE }); }
  catch (error) { return applicationError(error); }
}
