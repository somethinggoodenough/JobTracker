import { getD1, pingDatabase } from "@/platform/cloudflare/bindings";
import { searchProfile } from "@/modules/screening";

export async function GET() {
  try {
    await pingDatabase();
    return Response.json({ ok: true, retentionDays: (await searchProfile(getD1())).retentionDays, checkedAt: new Date().toISOString() });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "database unavailable" }, { status: 503 });
  }
}
