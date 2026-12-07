import { getD1 } from "@/platform/cloudflare/bindings";
import { applicationAnalytics, applicationError } from "@/modules/applications";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await applicationAnalytics(getD1()), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return applicationError(error);
  }
}
