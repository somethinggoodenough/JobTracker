"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { Globe2, Pause, Play, Plus, Search, Trash2 } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import type { WorkdayRateLimit } from "@/modules/crawling";
import type { Source } from "@/modules/sources/ui/types";
import { workdayCooldownText } from "@/modules/sync/ui/workday-cooldown";
import { adapterName } from "@/modules/sources/ui/adapter-names";
import { relativeTime } from "@/shared/i18n/relative-time";

export function SourcesPage({ sources, onChanged }: { sources: Source[]; onChanged: () => Promise<void> }) {
  const { t, locale } = useLanguage();
  const [name,setName]=useState(""),[url,setUrl]=useState(""),[search,setSearch]=useState(""),[error,setError]=useState(""),[saving,setSaving]=useState(false);
  const [validating,setValidating]=useState<number|null>(null);
  const [status,setStatus]=useState<"all"|"running"|"paused"|"inactive">("all"),[pausing,setPausing]=useState(false);
  const stateOf=(s:Source)=>s.paused?"paused":s.enabled?"running":"inactive";
  async function setPaused(ids:number[],paused:boolean){
    setPausing(true);setError("");
    try{const r=await fetch(ids.length===1?`/api/sources/${ids[0]}`:"/api/sources",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(ids.length===1?{paused}:{ids,paused})});
      const d=await r.json() as {error?:string};if(!r.ok)throw new Error(d.error||"更新来源失败");await onChanged();}
    catch(e){setError(e instanceof Error?e.message:"更新来源失败");}finally{setPausing(false);}
  }
  async function verify(id: number) {
    setValidating(id);
    setError("");
    try {
      const response = await fetch(`/api/sources/${id}`, { method: "POST" });
      const data = await response.json() as { error?: string; cooldown?: WorkdayRateLimit };
      if (data.cooldown) setError(`${t("Workday 限流，已跳过")} · ${workdayCooldownText(t, locale, data.cooldown)}`);
      else if (!response.ok) setError(t(data.error ?? "验证失败"));
    } catch (error) {
      setError(error instanceof Error ? t(error.message) : t("验证失败"));
    } finally {
      await onChanged();
      setValidating(null);
    }
  }
  async function add(e:FormEvent){e.preventDefault();setSaving(true);setError("");try{const r=await fetch("/api/sources",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name,url,adapter:"auto"})});const d=await r.json() as {error?:string};if(!r.ok)throw new Error(d.error);setName("");setUrl("");await onChanged();}catch(e){setError(e instanceof Error?e.message:"添加失败");}finally{setSaving(false);}}
  async function remove(id:number){try{const r=await fetch(`/api/sources/${id}`,{method:"DELETE"});if(!r.ok)throw new Error("删除来源失败");await onChanged();}catch(e){setError(e instanceof Error?e.message:"删除失败");}}
  const visible=sources.filter(s=>`${s.name} ${s.url}`.toLowerCase().includes(search.toLowerCase())&&(status==="all"||stateOf(s)===status));
  const count=(state:string)=>sources.filter(s=>stateOf(s)===state).length;
  return <section><p className="eyebrow">Source directory</p><h1 className="mt-2 text-3xl font-semibold">{t("招聘来源")}</h1><p className="my-4 text-sm text-radar-muted">{t("运行中 {0} · 已暂停 {1} · 未启用 {2} · 共 {3} 个来源。暂停的来源不再抓取，已有职位按保留期自然过期；验证来源不会调用模型。", count("running"), count("paused"), count("inactive"), sources.length)}</p>
    <form onSubmit={add} className="mb-6 grid gap-3 rounded-2xl border border-radar-line bg-white p-4 sm:grid-cols-[1fr_2fr_auto]"><input aria-label={t("公司名称")} required value={name} onChange={e=>setName(e.target.value)} className="source-input" placeholder={t("公司名称")}/><input aria-label={t("招聘页地址")} required type="url" value={url} onChange={e=>setUrl(e.target.value)} className="source-input" placeholder={t("招聘页 URL")}/><button disabled={saving} className="sync-button justify-center"><Plus size={16}/>{saving?t("添加中"):t("添加来源")}</button></form>
    {error&&<p role="alert" className="mb-4 text-red-700">{t(error)}</p>}<div className="mb-5 grid gap-2 sm:grid-cols-[1fr_auto]"><label className="filter-field"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("搜索招聘来源…")}/></label>
      <select aria-label={t("来源状态")} value={status} onChange={e=>setStatus(e.target.value as typeof status)} className="source-input"><option value="all">{t("全部状态")}</option><option value="running">{t("运行中")}</option><option value="paused">{t("已暂停")}</option><option value="inactive">{t("未启用")}</option></select></div>
    {visible.length>0&&<div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-radar-muted"><span>{t("当前列表 {0} 个来源：", visible.length)}</span>
      <button type="button" disabled={pausing||!visible.some(s=>!s.paused)} onClick={()=>setPaused(visible.filter(s=>!s.paused).map(s=>s.id),true)} className="icon-button"><Pause size={14}/>{t("全部暂停")}</button>
      <button type="button" disabled={pausing||!visible.some(s=>s.paused)} onClick={()=>setPaused(visible.filter(s=>s.paused).map(s=>s.id),false)} className="icon-button"><Play size={14}/>{t("全部恢复")}</button></div>}
    <div className="grid gap-3 xl:grid-cols-2">{visible.map(s=><article key={s.id} className="flex items-start gap-3 rounded-2xl border border-radar-line bg-white p-5"><Globe2 size={20} className="mt-1 shrink-0 text-radar-subtle"/><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{s.name}</h2><span className="tag">{t(adapterName[s.adapter] || s.adapter)}</span><span className={`tag ${s.paused?"!bg-gray-100 !text-gray-700":""}`}>{s.paused?t("已暂停"):s.enabled?t("运行中"):t("未启用")}</span></div><a href={s.url} target="_blank" rel="noreferrer" className="mt-2 block truncate text-xs text-radar-subtle hover:underline">{s.url}</a><p className="mt-2 text-xs text-radar-subtle">{t("{0} 条保留职位 · {1}", s.job_count, relativeTime(t, s.last_success_at))}</p>{s.last_error&&<p className="mt-2 break-words text-xs text-amber-800">{t(s.last_error)}</p>}</div><div className="flex shrink-0 flex-col items-center gap-2">{!["Greenhouse","Ashby","Lever","Workday","Workable"].includes(s.name)&&<button onClick={()=>verify(s.id)} disabled={validating!==null} aria-label={t("验证 {0}", s.name)} className="rounded-lg border border-radar-line px-2 py-1 text-xs text-radar-accent-ink disabled:opacity-50">{validating===s.id?t("验证中…"):t("验证")}</button>}<button onClick={()=>setPaused([s.id],!s.paused)} disabled={pausing} aria-label={s.paused?t("恢复 {0}", s.name):t("暂停 {0}", s.name)} title={s.paused?t("恢复抓取"):t("暂停抓取")} className="round-button text-radar-strong">{s.paused?<Play size={15}/>:<Pause size={15}/>}</button><button onClick={()=>remove(s.id)} disabled={validating===s.id} aria-label={t("删除 {0}", s.name)} className="round-button text-[#965b50]"><Trash2 size={15}/></button></div></article>)}</div>{!visible.length&&<p className="p-8 text-center text-radar-subtle">{t("没有匹配的来源")}</p>}</section>;
}
