// The single list of crawl adapters. Array order is the URL auto-detection priority
// (first `match` wins) — it reproduces the original normalizeSource if/else chain.
// To add a source type: create adapters/<ats|company>/<name>.ts exporting
// `adapter = defineAdapter({...})`, then add it here. See docs/sources.md.
import type { Adapter } from "./types";
import { adapter as mihoyo } from "./company/mihoyo";
import { adapter as githubJobs } from "./community/github-jobs";
import { adapter as a16z } from "./community/a16z";
import { adapter as greenhouse } from "./ats/greenhouse";
import { adapter as lever } from "./ats/lever";
import { adapter as ashby } from "./ats/ashby";
import { adapter as workday } from "./ats/workday";
import { adapter as workable } from "./ats/workable";
import { adapter as feishu } from "./ats/feishu";
import { adapter as beisen } from "./ats/beisen";
import { adapter as moka } from "./ats/moka";
import { adapter as shlab } from "./company/shlab";
import { adapter as huawei } from "./company/huawei";
import { adapter as kuaishouCampus } from "./company/kuaishou-campus";
import { adapter as beisenPb } from "./ats/beisen-pb";
import { adapter as gem } from "./ats/gem";
import { adapter as tiktok } from "./company/tiktok";
import { adapter as auto } from "./generic/auto";
import { adapter as jsonld } from "./generic/jsonld";
import { adapter as smartrecruiters } from "./ats/smartrecruiters";
import { adapter as eightfold } from "./ats/eightfold";
import { adapter as eightfoldLegacy } from "./ats/eightfold-legacy";
import { adapter as oracle } from "./ats/oracle";
import { adapter as jibe } from "./ats/jibe";
import { adapter as phenom } from "./ats/phenom";
import { adapter as avature } from "./ats/avature";
import { adapter as pinpoint } from "./ats/pinpoint";
import { adapter as paycor } from "./ats/paycor";
import { adapter as comeet } from "./ats/comeet";
import { adapter as amazon } from "./company/amazon";
import { adapter as google } from "./company/google";
import { adapter as apple } from "./company/apple";
import { adapter as meta } from "./company/meta";
import { adapter as tencent } from "./company/tencent";
import { adapter as alibaba } from "./company/alibaba";
import { adapter as antgroup } from "./company/antgroup";
import { adapter as baidu } from "./company/baidu";
import { adapter as xiaomi } from "./company/xiaomi";
import { adapter as meituan } from "./company/meituan";
import { adapter as netease } from "./company/netease";
import { adapter as xiaohongshu } from "./company/xiaohongshu";
import { adapter as jdcom } from "./company/jdcom";
import { adapter as kuaishou } from "./company/kuaishou";
import { adapter as salesforce } from "./company/salesforce";
import { adapter as dify } from "./company/dify";
import { adapter as luchentech } from "./company/luchentech";
import { adapter as bossCampus } from "./company/boss-campus";

export const adapters = [
  // URL detection (order matters): canonicalized boards, then host matches.
  mihoyo, githubJobs, a16z, greenhouse, lever, ashby, workday, workable,
  feishu, beisen, moka, shlab, huawei, kuaishouCampus, beisenPb, gem, tiktok,
  // Generic fallbacks.
  auto, jsonld,
  // ATS adapters selected explicitly (catalog or source settings).
  smartrecruiters, eightfold, eightfoldLegacy, oracle, jibe, phenom, avature, pinpoint, paycor, comeet,
  // Company career sites selected explicitly.
  amazon, google, apple, meta, tencent, alibaba, antgroup, baidu, xiaomi, meituan, netease, xiaohongshu, jdcom, kuaishou,
  salesforce, dify, luchentech, bossCampus,
] as const satisfies readonly Adapter[];

/** Every persisted adapter id, derived from the registry. */
export type AdapterId = (typeof adapters)[number]["id"];

const byId = new Map<string, Adapter>(adapters.map(adapter => [adapter.id, adapter]));
export const adapterIds = adapters.map(adapter => adapter.id) as AdapterId[];
export const getAdapter = (id: string): Adapter | undefined => byId.get(id);
export const isAdapterId = (id: string): id is AdapterId => byId.has(id);
