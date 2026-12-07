import { getD1 } from "@/platform/cloudflare/bindings";
import { NO_STORE } from "@/platform/http/handle";
import { aiStatus } from "@/modules/screening";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await aiStatus(getD1()), { headers: NO_STORE });
}
