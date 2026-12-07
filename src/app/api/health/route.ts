import { pingDatabase } from "@/platform/cloudflare/bindings";

export async function GET() {
  try {
    await pingDatabase();
    return Response.json({ ok: true, retentionDays: 7, checkedAt: new Date().toISOString() });
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof Error ? error.message : "database unavailable" }, { status: 503 });
  }
}
