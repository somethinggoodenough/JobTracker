import { getD1 } from "@/platform/cloudflare/bindings";
import { aiSettings, parseAiSettingsInput, saveAiSettings, dailyModelBudget } from "@/modules/screening";
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json(await aiSettings(getD1()), { headers: { "Cache-Control": "no-store" } });
}
export async function PATCH(request: Request) {
  let payload: unknown;
  // { dailyLimit } or { offPeakOnly, peakWindows }
  try { payload = await request.json(); parseAiSettingsInput(payload); }
  catch (error) { return Response.json({ error: error instanceof Error ? error.message : "设置格式无效" }, { status: 400 }); }
  const db = getD1(), settings = await saveAiSettings(db, payload);
  return Response.json({ settings, dailyBudget: await dailyModelBudget(db) }, { headers: { "Cache-Control": "no-store" } });
}
