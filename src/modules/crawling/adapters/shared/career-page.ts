import { clean, stripHtml } from "@/modules/crawling/engine/http";
import { publicDate } from "@/modules/crawling/engine/career-session";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";

export const chinaDate = (v: unknown) => publicDate(typeof v === "string" && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(v) && !/(Z|[+-]\d\d:\d\d)$/.test(v) ? v.replace(" ", "T") + "+08:00" : v);

export const jd = (...parts: unknown[]) => {
  const text = stripHtml(parts.filter(Boolean).join("\n\n"));
  if (text.length < 30) throw new Error("公开职位缺少完整 JD，不能用岗位名称或摘要替代");
  return text;
};

export const record = (source: SourceRecord, id: unknown, title: unknown, url: string, description: string, location = "未注明", postedAt: string | null = null): JobRecord => {
  if (!clean(id) || !clean(title)) throw new Error("公开职位缺少稳定编号或标题，来源结构可能已改变");
  return { externalId: clean(id), company: source.name, title: clean(title), canonicalUrl: url, applyUrl: url, description, location: location || "未注明", postedAt };
};
