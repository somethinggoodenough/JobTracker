import { assessUsSponsorship, type UsSponsorship, type VisaSponsorship } from "./sponsorship";
// Stored jobs keep this policy: their labels stay valid under tagging-only screening, so they
// are not re-reviewed. (Older approvals simply lack minYears / workAuthorization.)
export const AI_POLICY = "early-career-cn-us-v1";
// Tagging-only screening: every level and both countries, scope filtered on the homepage.
// New cache keys; earlier rejections (by level or scope) must not be reused.
export const CLASSIFIER_VERSION = "tag-all-levels-v3";
/** Work authorization labels (see prompt.ts); null = no such requirement stated. */
export const WORK_AUTHORIZATION = ["citizen", "clearance", "permanent"] as const;
export type WorkAuthorization = typeof WORK_AUTHORIZATION[number];
export const workAuthorizationLabels: Record<WorkAuthorization, string> = { citizen: "要求公民身份", clearance: "要求安全许可", permanent: "要求绿卡或公民" };
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";
export const jobCategories = {
  backend_distributed: "Backend / Distributed", full_stack: "Full Stack", ai_engineer: "AI Engineer",
  cloud_platform: "Cloud Platform", data_engineer: "Data Engineer", machine_learning: "Machine Learning Engineer",
  inference_infra: "Inference Infra", training_rl_infra: "Training / RL Infra", execution_platform: "Execution Platform",
  ml_compiler_kernel: "ML Compiler / Kernel",
  quant_development: "Quant Development", data_science: "Data Science / Analytics",
  solutions_architect: "Solutions Architect", forward_deployed: "Forward Deployed",
  software_engineering: "Software Engineering", related_technical: "Related Technical Roles",
} as const;
export const careerLevels = { internship: "Internship · 实习", new_grad: "New Grad · 应届", junior: "Junior · 初级", mid: "Mid-level · 中级", senior: "Senior · 资深" } as const;
export type JobCategory = keyof typeof jobCategories;
export type CareerLevel = keyof typeof careerLevels;
export type JobAnalysis = {
  accepted: true; categories: JobCategory[]; careerLevel: CareerLevel; countries: ("CN" | "US")[];
  techStack: { name: string; evidence: string }[];
  roleEvidence: string; levelEvidence: string; locationEvidence: string; reason: string;
  /** Required minimum years of experience stated in the JD; null = none stated; undefined = labelled before this field existed. */
  minYears?: number | null; yearsEvidence?: string | null;
  workAuthorization?: WorkAuthorization | null; authEvidence?: string | null;
  usSponsorship?: UsSponsorship;
  visaSponsorship?: VisaSponsorship;
};
export type JobDecision = JobAnalysis | { accepted: false; reason: string };
export function readAnalysis(value: unknown, description?: string, location = ""): JobAnalysis | null {
  try {
    const data = typeof value === "string" ? JSON.parse(value) : value;
    if (data?.accepted !== true) return null;
    if (description === undefined) return data as JobAnalysis;
    const { usSponsorship: claim, visaSponsorship: _stored, ...analysis } = data;
    const visaSponsorship = assessUsSponsorship(description, analysis.countries || [], claim, location);
    return {
      ...analysis,
      ...(visaSponsorship ? { visaSponsorship } : {}),
      ...(visaSponsorship?.status === "available" ? { usSponsorship: { available: true, evidence: visaSponsorship.evidence } } : {}),
    } as JobAnalysis;
  } catch { return null; }
}
