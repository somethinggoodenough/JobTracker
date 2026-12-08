"use client";

import { useState } from "react";
import type { Translate } from "@/shared/i18n/translate";
import { useLanguage } from "@/shared/i18n/language-provider";
import { INTERVIEW_ROUNDS, STAGE_DETAIL_MAX } from "@/modules/applications/domain/types";

const CUSTOM = "__custom";
const isPreset = (value: string) => value === "" || (INTERVIEW_ROUNDS as readonly string[]).includes(value);

/**
 * Interview round: a preset (一面…终面), "not specified", or custom text. `onChange` fires when a
 * preset is picked and when custom text is committed (blur or Enter), so callers that save
 * immediately (the kanban) don't save on every keystroke. Remount with a new `key` to reset.
 */
export function InterviewRoundField({ value, onChange, label, className = "", disabled = false }: {
  value: string; onChange: (value: string) => void; label: string; className?: string; disabled?: boolean;
}) {
  const { t } = useLanguage();
  const [custom, setCustom] = useState(!isPreset(value));
  const [draft, setDraft] = useState(isPreset(value) ? "" : value);
  const commit = () => { const text = draft.trim().replace(/\s+/g, " "); if (text !== value) onChange(text); };
  return <span className={`flex flex-wrap items-center gap-1.5 ${className}`}>
    <select aria-label={label} disabled={disabled} value={custom ? CUSTOM : value} className="source-input !py-1 text-xs"
      onChange={event => {
        const next = event.target.value;
        if (next === CUSTOM) { setCustom(true); return; }
        setCustom(false); setDraft("");
        if (next !== value) onChange(next);
      }}>
      <option value="">{t("未细分")}</option>
      {INTERVIEW_ROUNDS.map(round => <option key={round} value={round}>{t(round)}</option>)}
      <option value={CUSTOM}>{t("自定义…")}</option>
    </select>
    {custom && <input aria-label={t("自定义面试轮次")} disabled={disabled} value={draft} maxLength={STAGE_DETAIL_MAX} placeholder={t("例如：HR 面、加面")}
      className="source-input !py-1 w-32 text-xs" onChange={event => setDraft(event.target.value)} onBlur={commit}
      onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />}
  </span>;
}

/** "面试中 · 二面" for a record or timeline event. */
export function stageLabel(t: Translate, statusLabel: string, detail: string | null | undefined) {
  return detail ? `${t(statusLabel)} · ${t(detail)}` : t(statusLabel);
}
