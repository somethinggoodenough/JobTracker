import { getD1 } from "@/platform/cloudflare/bindings";
import { handle } from "@/platform/http/handle";
import { importRegistry } from "@/modules/sources";

export async function POST() {
  return handle(async () => Response.json(await importRegistry(getD1())), { status: 500, message: "导入来源失败" });
}
