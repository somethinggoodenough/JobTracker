import { getD1 } from "@/platform/cloudflare/bindings";
import { handle, NO_STORE } from "@/platform/http/handle";
import { syncProgress } from "@/modules/sync";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => Response.json(await syncProgress(getD1()), { headers: NO_STORE }), { status: 500, message: "进度读取失败" });
}
