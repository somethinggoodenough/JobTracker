import type { JobRecord } from "@/modules/crawling/adapters/types";
import { clean, stripHtml } from "@/modules/crawling/engine/http";

export const jsonPost = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const names = (rows: any, ...keys: string[]) => Array.isArray(rows) ? rows.map(row => typeof row === "string" ? row : keys.map(k => row?.[k]).find(Boolean)).filter(Boolean).join(" · ") : clean(rows);

export const jd = (...parts: unknown[]) => stripHtml(parts.filter(Boolean).join("\n\n"));

export const content = (...parts: unknown[]) => { const text = jd(...parts); if (!text) throw new Error("原始职位职责与要求缺失，招聘类别不能替代完整 JD"); return text; };

export const ensureJd = (jobs: JobRecord[]) => { for (const job of jobs) if (!job.title || !job.externalId || !job.description) throw new Error("职位关键字段或完整 JD 缺失，停止导入"); return jobs; };
