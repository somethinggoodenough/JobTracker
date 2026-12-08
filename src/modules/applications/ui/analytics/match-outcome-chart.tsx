import { useLanguage } from "@/shared/i18n/language-provider";
import { OUTCOME_STYLE, matchOutcomes, type MatchGroup, type Ratio } from "@/modules/applications/domain/analytics-view";
import { ChartCard, DataTable, RatioText } from "./shared";
import type { AnalyticsItem } from "@/modules/applications";

function RateBar({ value, color }: { value: Ratio; color: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-radar-tint" aria-hidden="true">
    <div className="h-full rounded-full" style={{ width: (value.rate ?? 0) * 100 + "%", backgroundColor: color, opacity: value.small ? 0.35 : 1 }} />
  </div>;
}

/** Reply and interview rates by the skill match at apply time (resume and JD snapshots). */
export default function MatchOutcomeChart({ items, selected, onGroup }: {
  items: readonly AnalyticsItem[]; selected?: MatchGroup; onGroup: (group: MatchGroup) => void;
}) {
  const { t } = useLanguage();
  const groups = matchOutcomes(items);
  const title = t("匹配度与结果");
  const label = (key: MatchGroup, text: string) => key === "unknown" ? t(text) : t("匹配度 {0}", text);
  const chart = <ul className="space-y-3">
    {groups.map(group => <li key={group.key}>
      <button type="button" aria-pressed={selected === group.key} onClick={() => onGroup(group.key)}
        className={`w-full rounded-xl border px-3 py-2.5 text-left text-xs text-radar-muted hover:bg-radar-tint ${selected === group.key ? "border-radar-blue bg-radar-soft" : "border-radar-line"}`}>
        <span className="flex items-center justify-between gap-2 text-sm"><strong className="font-semibold text-radar-ink">{label(group.key, group.label)}</strong><span className="tabular-nums">{t("{0} 条", group.items.length)}</span></span>
        <span className="mt-2 grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2">
          <span>{t("回复率")}</span><RateBar value={group.replied} color={OUTCOME_STYLE.screening.color} /><RatioText value={group.replied} />
          <span>{t("面试率")}</span><RateBar value={group.interviewed} color={OUTCOME_STYLE.interview.color} /><RatioText value={group.interviewed} />
        </span>
      </button>
    </li>)}
  </ul>;
  const table = <DataTable label={title} columns={[t("匹配度"), t("申请数"), t("回复率"), t("面试率")]}>
    {groups.map(group => <tr key={group.key}><td>{label(group.key, group.label)}</td><td>{group.items.length}</td>
      <td className="whitespace-nowrap"><RatioText value={group.replied} /></td><td className="whitespace-nowrap"><RatioText value={group.interviewed} /></td></tr>)}
  </DataTable>;
  return <ChartCard title={title} description={t("匹配度用申请时保存的简历快照和 JD 计算，之后修改简历不影响。比率只统计已有结论的申请；没有选简历或 JD 没有技能的申请为“无法计算”。")} chart={chart} table={table} />;
}
