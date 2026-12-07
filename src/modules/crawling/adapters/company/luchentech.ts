import { completePostingScan } from "@/modules/crawling/engine/posting-ledger";
import JSON5 from "json5";
import { fetchSource } from "@/modules/crawling/engine/http";
import { requireRows } from "@/modules/crawling/engine/career-session";
import { createPostingSelection } from "@/modules/crawling/engine/policy";
import type { JobRecord, SourceRecord } from "@/modules/crawling/adapters/types";
import { record, jd } from "@/modules/crawling/adapters/shared/career-page";
import { defineAdapter } from "@/modules/crawling/adapters/types";

// Read a data literal only. JSON5 rejects calls/functions; remote code is never evaluated.
export function staticArray(script: string, marker: string): any[] {
  const at = script.indexOf(marker);
  if (at < 0) throw new Error("官网公开岗位数据结构改变");
  const start = script.indexOf("[", at + marker.length);
  let depth = 0, quote = "", escaped = false;
  for (let i = start; i >= 0 && i < script.length; i++) {
    const c = script[i];
    if (quote) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === quote) quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return requireRows(JSON5.parse(script.slice(start, i + 1)), "官网");
  }
  throw new Error("官网公开岗位数据不完整");
}

export async function luchentech(source: SourceRecord): Promise<JobRecord[]> {
  const html = await (await fetchSource(source.url)).text();
  const path = html.match(/src=["']([^"']*\/app\/join\/page-[^"']+\.js)["']/)?.[1];
  if (!path) throw new Error("潞晨官网岗位脚本入口已改变");
  const script = await (await fetchSource(new URL(path, source.url).href)).text();
  const marker = script.match(/(?:\b(?:var|let|const)\s+|[,;])\w+=(?=\[\{key:)/)?.[0];
  if (!marker) throw new Error("潞晨官网岗位数据入口已改变");
  const select = createPostingSelection();
  const selected = staticArray(script, marker).filter(j => select.accept(null, j.key));
  completePostingScan();
  return selected.map(j => {
    const url = new URL(source.url); url.searchParams.set("role", String(j.key));
    return record(source, j.key, j.title, url.href, jd(...[j.responsibilities, j.requirements, j.bonus].map(section => section?.content?.join("\n")), "申请邮箱：resume@hpc-ai.com"));
  });
}

export const adapter = defineAdapter({
  id: "luchentech",
  crawl: source => luchentech(source),
});
