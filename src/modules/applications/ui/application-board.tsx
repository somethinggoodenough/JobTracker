"use client";

import { useMemo, useState } from "react";
import { BellRing, ChevronDown, ChevronRight, GripVertical } from "lucide-react";
import { useLanguage } from "@/shared/i18n/language-provider";
import { sendJson, useApi } from "@/shared/ui/use-api";
import { applicationStatuses, type ApplicationResumeSnapshot, type ApplicationStatus } from "@/modules/applications/domain/types";
import { InterviewRoundField } from "./interview-round";

type BoardRecord = {
  id: number; company: string; title: string; location: string; status: ApplicationStatus; status_at: string;
  applied_at: string | null; resume: string; email: string; version: number; resume_snapshot: ApplicationResumeSnapshot | null;
  stage_detail: string | null;
};
type BoardResponse = { applications: BoardRecord[]; now: string };

/** Open stages get a column each; final stages share one collapsed column. */
const STAGES: ApplicationStatus[] = ["saved", "applied", "screening", "oa", "interview", "offer"];
const FINAL: ApplicationStatus[] = ["accepted", "rejected", "withdrawn"];
const DAY = 86_400_000;

export function ApplicationBoard({ refreshKey, onOpen, onChanged }: { refreshKey: number; onOpen: (id: number) => void; onChanged: () => void }) {
  const { t } = useLanguage();
  const [reload, setReload] = useState(0);
  const { data, error, loading } = useApi<BoardResponse>("/api/applications?board=1", refreshKey * 1000 + reload);
  const followUps = useApi<{ followUps: { id: number }[] }>("/api/applications/follow-ups", refreshKey * 1000 + reload).data?.followUps ?? [];
  const [overrides, setOverrides] = useState<Record<number, Partial<BoardRecord>>>({});
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [showFinal, setShowFinal] = useState(false);
  const [message, setMessage] = useState("");

  const records = useMemo(() => (data?.applications ?? []).map(record => ({ ...record, ...overrides[record.id] })), [data, overrides]);
  const now = data ? Date.parse(data.now) : 0;
  const needsFollowUp = new Set(followUps.map(item => item.id));
  const byStatus = (status: ApplicationStatus) => records.filter(record => record.status === status);
  const finalCount = FINAL.reduce((sum, status) => sum + byStatus(status).length, 0);

  /** Move to another stage, or (same stage, `round` given) record a new interview round. */
  async function move(record: BoardRecord, status: ApplicationStatus, round?: string) {
    if (record.status === status && round === undefined) return;
    const at = new Date().toISOString();
    const previous = { status: record.status, status_at: record.status_at, applied_at: record.applied_at, version: record.version, stage_detail: record.stage_detail };
    const appliedAt = record.applied_at ?? (status === "saved" ? null : at);
    const stageDetail = status === "interview" ? (round ?? null) || null : null;
    setOverrides(current => ({ ...current, [record.id]: { ...current[record.id], status, status_at: at, applied_at: appliedAt, stage_detail: stageDetail } }));
    setMessage("");
    try {
      const result = await sendJson<{ application: { version: number; status_at: string } }>(`/api/applications/${record.id}`, "PATCH",
        { resume: record.resume, email: record.email, applied_at: appliedAt, status, status_at: at, stage_detail: stageDetail, version: record.version });
      setOverrides(current => ({ ...current, [record.id]: { ...current[record.id], version: result.application.version, status_at: result.application.status_at } }));
      onChanged();
    } catch (failure) {
      setOverrides(current => ({ ...current, [record.id]: { ...current[record.id], ...previous } }));
      setMessage(failure instanceof Error ? failure.message : "状态更新失败");
      setReload(n => n + 1);
    }
  }

  function drop(status: ApplicationStatus) {
    const record = records.find(item => item.id === dragging);
    setDragging(null); setOver(null);
    if (record) void move(record, status);
  }

  const card = (record: BoardRecord) => {
    const days = now ? Math.max(0, Math.floor((now - Date.parse(record.status_at)) / DAY)) : 0;
    return <li key={record.id} draggable onDragStart={event => { setDragging(record.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(record.id)); }}
      onDragEnd={() => { setDragging(null); setOver(null); }} data-application-id={record.id}
      className={`group rounded-xl border border-radar-line bg-white p-3 text-sm shadow-[0_2px_8px_rgba(27,64,102,.04)] ${dragging === record.id ? "opacity-40" : ""}`}>
      <div className="flex items-start gap-1.5">
        <GripVertical size={14} className="mt-0.5 shrink-0 cursor-grab text-radar-faint" aria-hidden="true" />
        <button type="button" onClick={() => onOpen(record.id)} className="min-w-0 flex-1 text-left" aria-label={t("打开 {0} 的申请记录", record.title)}>
          <p className="truncate text-xs text-radar-subtle">{record.company}</p>
          <p className="mt-0.5 line-clamp-2 font-medium text-radar-ink">{record.title}</p>
        </button>
        {needsFollowUp.has(record.id) && <BellRing size={14} className="shrink-0 text-[#a3802c]" aria-label={t("需要跟进")} />}
      </div>
      <p className="mt-2 truncate text-xs text-radar-muted">{record.resume_snapshot ? `${record.resume_snapshot.name} · v${record.resume_snapshot.version}` : record.resume || t("未选择简历")}</p>
      {record.status === "interview" && <InterviewRoundField key={`${record.id}:${record.version}`} label={t("{0} 的面试轮次", record.title)} className="mt-2"
        value={record.stage_detail ?? ""} onChange={round => void move(record, "interview", round)} />}
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-radar-subtle">
        <span>{t("本阶段 {0} 天", days)}</span>
        <select aria-label={t("移动 {0} 到", record.title)} value={record.status} onChange={event => void move(record, event.target.value as ApplicationStatus)}
          className="max-w-[7.5rem] rounded-md border border-radar-line bg-white px-1 py-0.5 text-xs">
          {Object.entries(applicationStatuses).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
        </select>
      </div>
    </li>;
  };

  const column = (status: ApplicationStatus) => {
    const items = byStatus(status);
    return <section key={status} aria-label={t(applicationStatuses[status])}
      onDragOver={event => { event.preventDefault(); setOver(status); }} onDragLeave={() => setOver(current => current === status ? null : current)} onDrop={() => drop(status)}
      className={`flex w-64 shrink-0 flex-col rounded-2xl border p-2.5 ${over === status ? "border-radar-blue bg-radar-hover" : "border-radar-line bg-radar-tint/60"}`}>
      <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">{t(applicationStatuses[status])}<span className="tabular-nums text-xs font-normal text-radar-subtle">{items.length}</span></h3>
      <ul className="flex min-h-16 flex-col gap-2">{items.map(card)}</ul>
    </section>;
  };

  return <div className="mt-5">
    {message && <p role="alert" className="mb-3 text-sm text-red-700">{t(message)}</p>}
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{t(error)}</p>}
    {!data && loading ? <div className="h-44 animate-pulse rounded-2xl bg-white" /> : !records.length
      ? <p className="rounded-2xl border border-dashed border-radar-border bg-white/60 px-6 py-12 text-center text-sm text-radar-subtle">{t("还没有申请记录。在“发现职位”中点击「＋」加入。")}</p>
      : <div className="flex gap-3 overflow-x-auto pb-3" aria-label={t("申请看板")}>
        {STAGES.map(column)}
        <section aria-label={t("已结束")} onDragOver={event => { event.preventDefault(); setOver("final"); }} onDragLeave={() => setOver(current => current === "final" ? null : current)}
          className={`flex shrink-0 flex-col rounded-2xl border p-2.5 ${showFinal ? "w-auto" : "w-44"} ${over === "final" ? "border-radar-blue bg-radar-hover" : "border-radar-line bg-gray-50"}`}>
          <button type="button" onClick={() => setShowFinal(value => !value)} aria-expanded={showFinal} className="mb-2 flex items-center justify-between gap-2 px-1 text-sm font-semibold">
            <span className="flex items-center gap-1">{showFinal ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{t("已结束")}</span><span className="tabular-nums text-xs font-normal text-radar-subtle">{finalCount}</span>
          </button>
          {showFinal ? <div className="flex gap-3">{FINAL.map(column)}</div>
            : <ul className="space-y-1 px-1 text-xs text-radar-muted">{FINAL.map(status => <li key={status} onDragOver={event => event.preventDefault()} onDrop={() => drop(status)}
                className="flex justify-between rounded-lg border border-dashed border-radar-line px-2 py-2"><span>{t(applicationStatuses[status])}</span><span className="tabular-nums">{byStatus(status).length}</span></li>)}</ul>}
        </section>
      </div>}
  </div>;
}
