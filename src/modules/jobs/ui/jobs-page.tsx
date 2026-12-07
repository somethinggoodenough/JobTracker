"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, Check, Clock3, Database, Globe2, Layers3, MapPin, Search, Sparkles, Zap } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { relativeTime } from "@/shared/i18n/relative-time";
import { PaginationControls, type Pages } from "@/shared/ui/pagination-controls";
import { TagFilter, tagParam, type TagFacet } from "@/shared/ui/tag-filter";
import { readSearchParam, writeSearchParam } from "@/shared/ui/url-state";
import { parseTagFilter, type TechTag } from "@/shared/lib/tech-tags";
import { careerLevels, jobCategories } from "@/modules/screening/domain/classification";
import AiFilterPanel from "@/modules/screening/ui/ai-filter-panel";
import DailyFortuneCard from "./daily-fortune-card";
import { EmptyState, LoadingCards, Metric } from "./jobs-page-parts";
import { JobCard } from "./job-card";
import { JobDetail } from "./job-detail";
import type { Job, Run, Stats } from "./types";

export type JobsPageProps = {
  /** Number of configured sources (status card, empty state). */
  sourceCount: number;
  /** Changes when shared data changed (sync finished, sources edited); triggers a reload. */
  dataVersion: number;
  isSyncing: boolean;
  onReview: () => void;
  onSync: () => void;
  onAddSource: () => void;
  notify: (message: string) => void;
  openApplication: (id: number) => void;
  onApplicationAdded: () => void;
};

/** All jobs: filters, stats, paginated list, job detail and "track application". */
export function JobsPage({ sourceCount, dataVersion, isSyncing, onReview, onSync, onAddSource, notify, openApplication, onApplicationAdded }: JobsPageProps) {
  const { t } = useLanguage();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, companies: 0, new_today: 0 });
  const [latestRun, setLatestRun] = useState<Run>(null);
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const [mode, setMode] = useState("");
  const [category, setCategory] = useState(""), [level, setLevel] = useState("");
  const [companyCountry, setCompanyCountry] = useState("");
  const [includeBaseline, setIncludeBaseline] = useState(false);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState<Pages>({ page: 1, pageSize: 50, total: 0, totalPages: 1 });
  const [searchFilters, setSearchFilters] = useState({ query: "", location: "" });
  const loadId = useRef(0);
  const [selected, setSelected] = useState<Job | null>(null);
  const [addingJobs, setAddingJobs] = useState<Set<number>>(new Set());
  const addingJobsRef = useRef(new Set<number>());
  const [loading, setLoading] = useState(true);
  const [tags, setTags] = useState<TechTag[]>([]);
  const [tagFacets, setTagFacets] = useState<TagFacet[]>([]);
  // Restore a tag filter from the address bar (after hydration, so server and client agree).
  useEffect(() => {
    const keys = parseTagFilter(readSearchParam("tags"));
    if (keys.length) setTags(keys.map(key => ({ key, label: key })));
  }, []);
  function changeTags(next: TechTag[]) {
    setTags(next); setPage(1);
    writeSearchParam("tags", tagParam(next));
  }
  const addTag = (tag: TechTag) => { if (!tags.some(item => item.key === tag.key)) changeTags([...tags, tag]); };

  useEffect(() => {
    const timer = setTimeout(() => setSearchFilters({ query, location }), 300);
    return () => clearTimeout(timer);
  }, [query, location]);

  const load = useCallback(async () => {
    const requestId = ++loadId.current;
    const params = new URLSearchParams({ page: String(page), q: searchFilters.query, location: searchFilters.location,
      type: mode, period: "all", category, level, companyCountry });
    if (includeBaseline) params.set("freshness", "published,new,uncertain,baseline");
    if (tags.length) params.set("tags", tagParam(tags));
    const [jobResponse, facetResponse] = await Promise.all([fetch(`/api/jobs?${params}`), fetch(`/api/jobs/tags?${params}`)]);
    const facetData = await facetResponse.json().catch(() => ({})) as { tags?: TagFacet[] };
    const jobData = await jobResponse.json() as { jobs?: Job[]; stats?: Stats; latestRun?: Run; pagination?: Pages; error?: string };
    if (requestId !== loadId.current) return;
    if (!jobResponse.ok) throw new Error(jobData.error || "职位读取失败");
    setJobs(jobData.jobs ?? []); setStats(jobData.stats ?? { total: 0, companies: 0, new_today: 0 }); setLatestRun(jobData.latestRun ?? null);
    if (jobData.pagination) { setPages(jobData.pagination); if (jobData.pagination.page !== page) setPage(jobData.pagination.page); }
    const facets = facetData.tags ?? [];
    setTagFacets(facets);
    setLoading(false);
  }, [page, searchFilters, mode, category, level, companyCountry, includeBaseline, tags]);
  // Show proper labels for tags restored from the URL once facets are known.
  const shownTags = tags.map(tag => tagFacets.find(item => item.key === tag.key) ?? tag);
  const latestLoad = useRef(load);
  latestLoad.current = load;

  // Filters changed: show the loading state and reload.
  useEffect(() => { setLoading(true); load().catch((e) => { notify(e.message); setLoading(false); }); }, [load, notify]);
  // Shared data changed (sync progress, source edits): reload in place.
  const firstVersion = useRef(dataVersion);
  useEffect(() => {
    if (dataVersion === firstVersion.current) return;
    latestLoad.current().catch((e) => notify(e.message));
  }, [dataVersion, notify]);

  const filtered = jobs;

  async function addApplication(job: Job) {
    if (job.application_id) { openApplication(job.application_id); return; }
    if (addingJobsRef.current.has(job.id)) return;
    addingJobsRef.current.add(job.id); setAddingJobs(new Set(addingJobsRef.current));
    try {
      const response = await fetch("/api/applications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId: job.id }) });
      const data = await response.json() as { application: { id: number }; created: boolean; error?: string };
      if (!response.ok) throw new Error(data.error || "添加失败");
      setJobs(previous => previous.map(item => item.id === job.id ? { ...item, application_id: data.application.id } : item));
      openApplication(data.application.id); onApplicationAdded();
      notify(data.created ? "已加入申请职位状态，可继续填写申请资料" : "该职位已在申请记录中");
    } catch (error) { notify(error instanceof Error ? error.message : "添加失败"); }
    finally { addingJobsRef.current.delete(job.id); setAddingJobs(new Set(addingJobsRef.current)); }
  }

  return <>
      <section className="mb-8 grid gap-5 xl:grid-cols-[1fr_410px]">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-radar-muted"><span className="size-2 rounded-full bg-radar-accent shadow-[0_0_0_5px_var(--color-radar-hover)]" />{t("每小时自动更新")}</div>
          <h1 className="max-w-3xl text-[clamp(2rem,4vw,4rem)] font-semibold leading-[1.08] tracking-[-.05em]">{t("所有机会，一页页发现。")}</h1>
          <p className="mt-5 max-w-xl text-sm leading-6 text-radar-muted">{t("有日期的职位按纽约当天抓取。无日期职位通过列表 ID 判定是否新出现。点击职位查看 JD，点击「＋」跟踪申请。")}</p>
        </div>
        <div className="status-card">
          <div className="flex items-start justify-between"><div><p className="eyebrow">{t("系统状态")}</p><h2 className="mt-1 text-xl font-semibold">{t("雷达正常运行")}</h2></div><div className="grid size-12 place-items-center rounded-full bg-radar-hover text-radar-strong"><Zap size={20} fill="currentColor" /></div></div>
          <div className="mt-8 grid grid-cols-2 gap-3 text-sm"><div className="status-cell"><Clock3 size={15} /><span>{t("上次同步")}</span><strong>{relativeTime(t, latestRun?.started_at)}</strong></div><div className="status-cell"><Globe2 size={15} /><span>{t("监控来源")}</span><strong>{t("{0} 个", sourceCount)}</strong></div></div>
          <div className="mt-4 flex items-center gap-2 text-xs text-radar-subtle"><Check size={14} className="text-radar-accent" />{t("重复职位自动合并 · 满 7 天自动删除")}</div>
        </div>
      </section>

      <AiFilterPanel active={!!isSyncing} onReview={onReview} />
      <section className="mb-6 grid grid-cols-3 overflow-hidden rounded-2xl border border-radar-line bg-white/70">
        <Metric icon={<Layers3 />} value={stats.total ?? 0} label={t("当前职位")} />
        <Metric icon={<Sparkles />} value={stats.new_today ?? 0} label={t("今日新增 · 纽约时间")} />
        <Metric icon={<Building2 />} value={stats.companies ?? 0} label={t("活跃公司")} />
      </section>

      <section className="mb-5 rounded-2xl border border-radar-line bg-white p-3 shadow-[0_8px_30px_rgba(27,64,102,.04)]">
        <div className="grid gap-2 md:grid-cols-[1fr_260px_190px]">
          <label className="filter-field"><Search size={17} /><input aria-label={t("搜索职位")} value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} placeholder={t("搜索所有页的公司、职位或技能…")} /></label>
          <label className="filter-field"><MapPin size={17} /><input value={location} onChange={(e) => { setLocation(e.target.value); setPage(1); }} placeholder={t("地点，例如 New York")} /></label>
          <label className="filter-field"><Database size={17} /><select aria-label={t("工作方式")} value={mode} onChange={(e) => { setMode(e.target.value); setPage(1); }}><option value="">{t("全部方式")}</option><option value="Remote">{t("远程")}</option><option value="Full-time">{t("全职")}</option><option value="Part-time">{t("兼职")}</option></select></label>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
          <label className="filter-field"><Globe2 size={17} /><select aria-label={t("公司所属国家")} value={companyCountry}
            onChange={e => { setCompanyCountry(e.target.value); setPage(1); }}>
            <option value="">{t("全部公司")}</option><option value="CN">{t("中国公司")}</option><option value="US">{t("美国公司")}</option>
          </select></label>
          <label className="filter-field"><Layers3 size={17} /><select aria-label={t("岗位分类")} value={category} onChange={e => { setCategory(e.target.value); setPage(1); }}><option value="">{t("全部岗位分类")}</option>{Object.entries(jobCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="filter-field"><Sparkles size={17} /><select aria-label={t("职业级别")} value={level} onChange={e => { setLevel(e.target.value); setPage(1); }}><option value="">{t("全部初级类别")}</option>{Object.entries(careerLevels).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</select></label>
        </div>
        <label className="mt-3 flex items-center gap-2 px-1 text-sm text-radar-muted">
          <input type="checkbox" role="switch" checked={includeBaseline} onChange={event => { setIncludeBaseline(event.target.checked); setPage(1); }} />{t("包含存量")}
        </label>
        <div className="mt-3 px-1"><TagFilter selected={shownTags} facets={tagFacets} onChange={changeTags} /></div>
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_330px]">
        <aside className="space-y-4 xl:col-start-2 xl:row-start-1">
          <DailyFortuneCard />
          <div className="hidden rounded-2xl border border-radar-line bg-radar-tint p-6 xl:block"><p className="eyebrow">{t("数据保留")}</p><p className="mt-3 text-3xl font-semibold tracking-[-.04em]">7 × 24h</p><p className="mt-2 text-sm leading-6 text-radar-muted">{t("有日期按发布日期保留，无日期按首次发现时间保留。只有确认新出现的无日期职位计入今日新增。")}</p></div>
        </aside>
        <section className="min-w-0 xl:col-start-1 xl:row-start-1">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-radar-subtle">{t("共 {0} 个职位 · 第 {1} / {2} 页", pages.total, pages.page, pages.totalPages)}</p><p className="text-xs text-radar-subtle">{t("每页 50 条 · 按发布时间排序")}</p></div>
          <PaginationControls pages={pages} disabled={loading} onChange={setPage} />
          {loading ? <LoadingCards /> : filtered.length ? <div className="space-y-3">{filtered.map((job) => <JobCard key={job.id} job={job} activeTags={tags} onTag={addTag} adding={addingJobs.has(job.id)} onAdd={() => addApplication(job)} onClick={() => setSelected(job)} />)}</div> : <EmptyState hasSources={sourceCount > 0} onAdd={onAddSource} onSync={onSync} />}
          <PaginationControls pages={pages} disabled={loading} onChange={setPage} />
        </section>
      </div>
      {selected && <JobDetail job={selected} onClose={() => setSelected(null)} />}
  </>;
}
