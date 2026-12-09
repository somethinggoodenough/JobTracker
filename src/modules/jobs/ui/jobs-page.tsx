"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Database, Keyboard, MapPin, Search, SlidersHorizontal, X } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { relativeTime } from "@/shared/i18n/relative-time";
import { PaginationControls, type Pages } from "@/shared/ui/pagination-controls";
import { TagFilter, type TagFacet } from "@/shared/ui/tag-filter";
import { Drawer } from "@/shared/ui/drawer";
import { useApi, sendJson } from "@/shared/ui/use-api";
import { useMediaQuery } from "@/shared/ui/use-media-query";
import type { TechTag } from "@/shared/lib/tech-tags";
import type { HiddenReason } from "@/modules/jobs/domain/marks";
import DailyFortuneCard from "./daily-fortune-card";
import { EmptyState, LoadingCards } from "./jobs-page-parts";
import { JobCard } from "./job-card";
import { JobDetailContent } from "./job-detail";
import { activeFilterCount, emptyFilters, filtersToApi, filtersToParams, type JobFilters } from "./filters";
import { ALL_VIEW, type JobView } from "@/modules/jobs/domain/view";
import { ScopeBar, ScopeFields } from "./scope-filters";
import type { Job, Run, Stats } from "./types";

export type JobsPageProps = {
  /** Filters parsed from the URL on the server, so the first render already matches. */
  initialFilters: JobFilters;
  /** The saved default view: applied when the page opens without view parameters, and by "clear all". */
  defaultView: JobView;
  initialJobId: number | null;
  sourceCount: number;
  /** Changes when shared data changed (sync finished, sources edited); triggers a reload. */
  dataVersion: number;
  onSync: () => void;
  onAddSource: () => void;
  notify: (message: string) => void;
  openApplication: (id: number) => void;
  onApplicationAdded: () => void;
};

type JobsResponse = { jobs: Job[]; resumeCount: number; stats: Stats; latestRun: Run; pagination: Pages & { offset: number }; today: { start: string; end: string } };
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** Discover: filters | job list | job detail. */
export function JobsPage({ initialFilters, defaultView: initialDefaultView, initialJobId, sourceCount, dataVersion, onSync, onAddSource, notify, openApplication, onApplicationAdded }: JobsPageProps) {
  const { t } = useLanguage();
  const wide = useMediaQuery("(min-width: 1280px)");
  const [filters, setFilters] = useState(initialFilters);
  const [defaultView, setDefaultView] = useState(initialDefaultView);
  const [savingView, setSavingView] = useState(false);
  const [draft, setDraft] = useState({ q: initialFilters.q, location: initialFilters.location });
  const [selectedId, setSelectedId] = useState<number | null>(initialJobId);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [reload, setReload] = useState(0);
  const [overrides, setOverrides] = useState<Record<number, Partial<Job>>>({});
  const [adding, setAdding] = useState<Set<number>>(new Set());
  const [tagLabels, setTagLabels] = useState<Record<string, string>>({});
  const searchInput = useRef<HTMLInputElement>(null);

  const api = filtersToApi(filters).toString();
  const version = dataVersion * 1000 + reload;
  const { data, error, loading } = useApi<JobsResponse>(`/api/jobs?${api}`, version);
  const facets = useApi<{ tags: TagFacet[] }>(`/api/jobs/tags?${api}`, version).data?.tags ?? [];
  useEffect(() => { if (error) notify(error); }, [error, notify]);

  // Keep the address bar in step (shareable, survives reload).
  useEffect(() => {
    const params = filtersToParams(filters, defaultView);
    if (selectedId) params.set("job", String(selectedId));
    const query = params.toString();
    // Only touch history when the URL really changes: the client router reacts to replaceState.
    if (query === window.location.search.slice(1)) return;
    window.history.replaceState(window.history.state, "", query ? `?${query}` : window.location.pathname);
  }, [filters, selectedId, defaultView]);

  // Debounce the two free-text inputs.
  useEffect(() => {
    const timer = setTimeout(() => setFilters(previous => previous.q === draft.q && previous.location === draft.location ? previous
      : { ...previous, q: draft.q, location: draft.location, page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [draft]);

  const jobs = useMemo(() => (data?.jobs ?? [])
    .map(job => ({ ...job, ...overrides[job.id] }))
    .filter(job => filters.hidden !== "exclude" || !job.hidden_at), [data, overrides, filters.hidden]);
  const selected = jobs.find(job => job.id === selectedId) ?? null;
  const now = data ? Date.parse(data.today.start) + 1 : undefined;
  const pages = data?.pagination ?? { page: filters.page, pageSize: 50, total: 0, totalPages: 1 };

  const update = (change: Partial<JobFilters>) => setFilters(previous => ({ ...previous, page: 1, ...change }));
  const selectedTags: TechTag[] = filters.tags.map(key => ({ key, label: tagLabels[key] ?? facets.find(tag => tag.key === key)?.label ?? key }));
  const changeTags = (tags: TechTag[]) => {
    setTagLabels(previous => ({ ...previous, ...Object.fromEntries(tags.map(tag => [tag.key, tag.label])) }));
    update({ tags: tags.map(tag => tag.key) });
  };
  const addTag = (tag: TechTag) => { if (!filters.tags.includes(tag.key)) changeTags([...selectedTags, tag]); };

  const mark = useCallback(async (job: Job, change: { seen?: boolean; hidden?: boolean; reason?: HiddenReason | null }) => {
    const optimistic: Partial<Job> = {
      ...(change.seen ? { seen_at: job.seen_at ?? new Date().toISOString() } : {}),
      ...(change.hidden === undefined ? {} : { hidden_at: change.hidden ? new Date().toISOString() : null, hidden_reason: change.reason ?? null }),
    };
    setOverrides(previous => ({ ...previous, [job.id]: { ...previous[job.id], ...optimistic } }));
    try { await sendJson(`/api/jobs/${job.id}/mark`, "PUT", change); }
    catch (failure) {
      setOverrides(previous => ({ ...previous, [job.id]: { ...previous[job.id], seen_at: job.seen_at, hidden_at: job.hidden_at, hidden_reason: job.hidden_reason } }));
      notify(failure instanceof Error ? failure.message : "更新职位状态失败");
    }
  }, [notify]);

  const select = useCallback((job: Job, openDrawer = true) => {
    setSelectedId(job.id);
    if (openDrawer && !wide) setDrawerOpen(true);
    if (!job.seen_at) void mark(job, { seen: true });
  }, [wide, mark]);

  async function hide(job: Job, reason: HiddenReason | null) {
    const index = jobs.findIndex(item => item.id === job.id);
    await mark(job, { hidden: true, reason });
    if (filters.hidden === "exclude") {
      const next = jobs[index + 1] ?? jobs[index - 1];
      setSelectedId(next && next.id !== job.id ? next.id : null);
      setDrawerOpen(false);
      setReload(n => n + 1); // refill the page
    }
  }

  async function addApplication(job: Job) {
    if (job.application_id) { openApplication(job.application_id); return; }
    if (adding.has(job.id)) return;
    setAdding(previous => new Set(previous).add(job.id));
    try {
      const result = await sendJson<{ application: { id: number }; created: boolean }>("/api/applications", "POST", { jobId: job.id, resumeId: job.match?.resume.id ?? null });
      setOverrides(previous => ({ ...previous, [job.id]: { ...previous[job.id], application_id: result.application.id } }));
      openApplication(result.application.id); onApplicationAdded();
      notify(result.created ? "已加入申请职位状态，可继续填写申请资料" : "该职位已在申请记录中");
    } catch (failure) { notify(failure instanceof Error ? failure.message : "添加失败"); }
    finally { setAdding(previous => { const next = new Set(previous); next.delete(job.id); return next; }); }
  }

  // Keyboard: j/k move, Enter open, a track, x hide, / search.
  const latest = useRef({ jobs, selected, select, hide, addApplication });
  useEffect(() => { latest.current = { jobs, selected, select, hide, addApplication }; });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      const { jobs, selected, select, hide, addApplication } = latest.current;
      const index = selected ? jobs.findIndex(job => job.id === selected.id) : -1;
      const move = (to: number) => {
        const job = jobs[Math.max(0, Math.min(jobs.length - 1, to))];
        if (!job) return;
        select(job, false);
        document.querySelector(`[data-job-id="${job.id}"]`)?.scrollIntoView({ block: "nearest" });
      };
      if (event.key === "j") { event.preventDefault(); move(index + 1); }
      else if (event.key === "k") { event.preventDefault(); move(index - 1); }
      else if (event.key === "Enter" && selected) { event.preventDefault(); select(selected); }
      else if (event.key === "a" && selected) { event.preventDefault(); void addApplication(selected); }
      else if (event.key === "x" && selected && !selected.hidden_at) { event.preventDefault(); void hide(selected, null); }
      else if (event.key === "/") { event.preventDefault(); searchInput.current?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const chips: { label: string; clear: () => void }[] = [
    ...(filters.q ? [{ label: t("关键词：{0}", filters.q), clear: () => { setDraft(d => ({ ...d, q: "" })); update({ q: "" }); } }] : []),
    ...(filters.location ? [{ label: t("地点：{0}", filters.location), clear: () => { setDraft(d => ({ ...d, location: "" })); update({ location: "" }); } }] : []),
    ...(filters.type ? [{ label: t(filters.type === "Remote" ? "远程" : filters.type === "Full-time" ? "全职" : "兼职"), clear: () => update({ type: "" }) }] : []),
    ...(filters.companyCountry ? [{ label: filters.companyCountry === "CN" ? t("中国公司") : t("美国公司"), clear: () => update({ companyCountry: "" }) }] : []),
    ...(filters.baseline ? [{ label: t("包含存量"), clear: () => update({ baseline: false }) }] : []),
    ...(filters.unseen ? [{ label: t("只看未读"), clear: () => update({ unseen: false }) }] : []),
    ...(filters.hidden !== "exclude" ? [{ label: filters.hidden === "only" ? t("只看已隐藏") : t("包含已隐藏"), clear: () => update({ hidden: "exclude" }) }] : []),
  ];
  const clearAll = () => { setDraft({ q: "", location: "" }); setFilters(previous => ({ ...emptyFilters(defaultView), sort: previous.sort })); };
  const filterCount = activeFilterCount(filters, defaultView);
  async function saveDefaultView() {
    setSavingView(true);
    try {
      const result = await sendJson<{ view: JobView }>("/api/jobs/view", "PUT", filters.view);
      setDefaultView(result.view);
      notify("已保存为默认范围，下次打开首页时使用");
    } catch (failure) { notify(failure instanceof Error ? failure.message : "保存默认范围失败"); }
    finally { setSavingView(false); }
  }

  const filterPanel = <div className="space-y-3">
    <label className="filter-field"><Search size={16} /><input ref={searchInput} aria-label={t("搜索职位")} value={draft.q} onChange={event => setDraft(d => ({ ...d, q: event.target.value }))} placeholder={t("公司、职位或技能…（/）")} /></label>
    <label className="filter-field"><MapPin size={16} /><input aria-label={t("地点")} value={draft.location} onChange={event => setDraft(d => ({ ...d, location: event.target.value }))} placeholder={t("地点，例如 New York")} /></label>
    <ScopeFields view={filters.view} onChange={view => update({ view })} />
    <label className="filter-field"><Building2 size={16} /><select aria-label={t("公司所属国家")} value={filters.companyCountry} onChange={event => update({ companyCountry: event.target.value })}><option value="">{t("全部公司")}</option><option value="CN">{t("中国公司")}</option><option value="US">{t("美国公司")}</option></select></label>
    <label className="filter-field"><Database size={16} /><select aria-label={t("工作方式")} value={filters.type} onChange={event => update({ type: event.target.value })}><option value="">{t("全部方式")}</option><option value="Remote">{t("远程")}</option><option value="Full-time">{t("全职")}</option><option value="Part-time">{t("兼职")}</option></select></label>
    <TagFilter selected={selectedTags} facets={facets} onChange={changeTags} />
    <div className="space-y-2 pt-1 text-sm text-radar-muted">
      <label className="flex items-center gap-2"><input type="checkbox" role="switch" checked={filters.unseen} onChange={event => update({ unseen: event.target.checked })} />{t("只看未读")}</label>
      <label className="flex items-center gap-2"><input type="checkbox" role="switch" checked={filters.baseline} onChange={event => update({ baseline: event.target.checked })} />{t("包含存量")}</label>
      <label className="flex items-center gap-2">{t("已隐藏的职位")}
        <select aria-label={t("已隐藏的职位")} value={filters.hidden} onChange={event => update({ hidden: event.target.value as JobFilters["hidden"] })} className="source-input !py-1 text-xs">
          <option value="exclude">{t("不显示")}</option><option value="include">{t("一起显示")}</option><option value="only">{t("只看已隐藏")}</option>
        </select></label>
    </div>
  </div>;

  const detail = selected && <JobDetailContent key={selected.id} job={selected} now={now} actions={{
    onAdd: () => void addApplication(selected), adding: adding.has(selected.id),
    onHide: reason => void hide(selected, reason), onUnhide: () => void mark(selected, { hidden: false }),
  }} />;

  return <div className="grid gap-6 xl:grid-cols-[250px_minmax(0,1fr)_minmax(380px,460px)] lg:grid-cols-[250px_minmax(0,1fr)]">
    <aside className="hidden lg:block">
      <div className="sticky top-24 space-y-5">
        <div className="flex items-center justify-between"><h2 className="font-semibold">{t("筛选")}</h2>{filterCount > 0 && <button type="button" onClick={clearAll} className="text-xs text-radar-accent-ink hover:underline">{t("清除全部")}</button>}</div>
        {filterPanel}
        <DailyFortuneCard />
      </div>
    </aside>

    <section className="min-w-0" aria-label={t("职位列表")}>
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">{t("发现职位")}</h1>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-radar-muted">{data && t("今日新增 {0} · 当前职位 {1} · 活跃公司 {2} · 上次同步 {3}", data.stats.new_today ?? 0, data.stats.total ?? 0, data.stats.companies ?? 0, relativeTime(t, data.latestRun?.started_at))}</p>
        <div className="lg:hidden"><button type="button" onClick={() => setShowFilters(true)} className="icon-button flex items-center gap-1.5"><SlidersHorizontal size={15} />{t("筛选")}{filterCount > 0 && ` (${filterCount})`}</button></div>
      </div>
      <ScopeBar view={filters.view} defaultView={defaultView} saving={savingView} onSave={() => void saveDefaultView()}
        onRestore={() => update({ view: defaultView })} onShowAll={() => update({ view: ALL_VIEW })} />
      {(chips.length > 0 || filters.tags.length > 0) && <div className="mb-3 flex flex-wrap items-center gap-2">
        {chips.map(chip => <span key={chip.label} className="tag">{chip.label}<button type="button" onClick={chip.clear} aria-label={t("移除筛选 {0}", chip.label)} className="ml-1"><X size={12} /></button></span>)}
        {selectedTags.map(tag => <span key={tag.key} className="tag !border-radar-blue !bg-radar-hover !text-radar-strong">{tag.label}<button type="button" onClick={() => changeTags(selectedTags.filter(item => item.key !== tag.key))} aria-label={t("移除技术栈筛选 {0}", tag.label)} className="ml-1"><X size={12} /></button></span>)}
        <button type="button" onClick={clearAll} className="text-xs text-radar-accent-ink hover:underline">{t("清除全部")}</button>
      </div>}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-radar-subtle">{t("共 {0} 个职位 · 第 {1} / {2} 页", pages.total, pages.page, pages.totalPages)}<span className="hidden items-center gap-1 lg:inline-flex"> · <Keyboard size={12} />{t("j/k 移动 · Enter 打开 · a 加入申请 · x 隐藏")}</span></p>
        <label className="flex items-center gap-1.5 text-xs text-radar-muted">{t("排序")}
          <select aria-label={t("排序")} value={filters.sort} onChange={event => update({ sort: event.target.value as JobFilters["sort"] })} className="source-input !py-1 text-xs">
            <option value="newest">{t("最新")}</option><option value="match">{t("匹配度")}</option>
          </select></label>
      </div>
      {filters.sort === "match" && data && !data.resumeCount && <p className="mb-2 text-xs text-amber-800">{t("简历库还没有简历，无法计算匹配度。")}</p>}
      {!data && loading ? <LoadingCards /> : jobs.length ? <div className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
        {jobs.map(job => <JobCard key={job.id} job={job} now={now} selected={job.id === selectedId} activeTags={selectedTags} onTag={addTag}
          adding={adding.has(job.id)} onAdd={() => void addApplication(job)} onClick={() => select(job)} onHide={() => void hide(job, null)} />)}
      </div> : <EmptyState hasSources={sourceCount > 0} onAdd={onAddSource} onSync={onSync} />}
      <PaginationControls pages={pages} disabled={loading} onChange={page => setFilters(previous => ({ ...previous, page }))} />
    </section>

    <aside className="hidden xl:block" aria-label={t("职位详情")}>
      <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto rounded-2xl border border-radar-line bg-white p-6">
        {detail || <p className="py-16 text-center text-sm text-radar-subtle">{t("选择一个职位查看详情")}</p>}
      </div>
    </aside>

    {!wide && <Drawer open={drawerOpen && !!selected} onClose={() => setDrawerOpen(false)} title={selected?.title ?? t("职位详情")}>{detail}</Drawer>}
    <Drawer open={showFilters} onClose={() => setShowFilters(false)} title={t("筛选")} width="max-w-sm">
      {filterPanel}
      {filterCount > 0 && <button type="button" onClick={clearAll} className="mt-4 text-sm text-radar-accent-ink hover:underline">{t("清除全部")}</button>}
    </Drawer>
  </div>;
}
