import { getD1, getResumeBucket } from "@/platform/cloudflare/bindings";
import { resumeId } from "@/modules/resumes/domain/types";
import { resumeError, resumePdfResponse } from "@/modules/resumes";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try { return await resumePdfResponse(getD1(), getResumeBucket(), resumeId((await context.params).id), request); }
  catch (error) { return resumeError(error); }
}
