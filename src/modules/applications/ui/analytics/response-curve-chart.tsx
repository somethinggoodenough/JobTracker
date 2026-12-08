import { useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip } from "@/shared/ui/chart";
import { useLanguage } from "@/shared/i18n/language-provider";
import { OUTCOME_STYLE, responseCurves, type Ratio } from "@/modules/applications/domain/analytics-view";
import { ChartCard, DataTable, EmptyChart, RatioText, formatPercent } from "./shared";
import type { AnalyticsItem } from "@/modules/applications";

const CHECKPOINTS = [3, 7, 14, 21, 28];
const ALL = "all";

/**
 * Cumulative reply rate by days since applying: all applications (blue) and each application
 * week (grey; the hovered or selected week is highlighted). A point only counts applications
 * old enough to have reached that day.
 */
export default function ResponseCurveChart({ items, now, selectedWeek, onWeek }: {
  items: readonly AnalyticsItem[]; now: Date; selectedWeek?: string; onWeek: (week: string) => void;
}) {
  const { t, locale } = useLanguage();
  const [hoverWeek, setHoverWeek] = useState<string | null>(null);
  const curves = responseCurves(items, now);
  const focus = hoverWeek ?? selectedWeek ?? null;
  const rows = Array.from({ length: curves.maxDay + 1 }, (_, day) => {
    const row: Record<string, number | null | Ratio> & { day: number } = { day };
    const all = curves.all[day];
    row[ALL] = all?.rate ?? null;
    row[ALL + ":ratio"] = all ?? null;
    for (const cohort of curves.cohorts) {
      const point = cohort.points[day];
      row[cohort.week] = point?.rate ?? null;
      row[cohort.week + ":ratio"] = point ?? null;
    }
    return row;
  });
  const short = new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric", timeZone: "UTC" });
  const title = t("投递后的累计回复率");
  const at = (points: (Ratio & { day: number })[], day: number) => points.find(point => point.day === day) ?? null;
  const chart = curves.all.length ? <>
    <ChartContainer config={{}} className="mt-2 h-[248px] w-full !aspect-auto">
      <LineChart data={rows} margin={{ left: -6, right: 12, top: 10, bottom: 0 }} accessibilityLayer>
        <CartesianGrid vertical={false} stroke="var(--color-radar-rule)" />
        <XAxis dataKey="day" type="number" domain={[0, curves.maxDay]} ticks={[0, ...CHECKPOINTS]} tickLine={false} axisLine={false}
          tickFormatter={value => t("{0} 天", value)} />
        <YAxis domain={[0, 1]} tickFormatter={value => formatPercent(value, locale)} tickLine={false} axisLine={false} width={42} />
        <ChartTooltip cursor={{ stroke: "var(--color-radar-faint)" }} content={({ active, label }) => {
          const row = active ? rows.find(item => item.day === label) : undefined;
          if (!row) return null;
          const weekRatio = focus ? row[focus + ":ratio"] as Ratio | null : null;
          return <div className="min-w-44 rounded-lg border border-radar-line bg-white px-3 py-2 text-xs leading-5 text-radar-muted shadow-md">
            <p className="font-semibold text-radar-ink">{t("投递后第 {0} 天", row.day)}</p>
            <p>{t("全部")}：<RatioText value={row[ALL + ":ratio"] as Ratio | null} /></p>
            {focus && <p>{t("{0} 当周", short.format(new Date(focus)))}：<RatioText value={weekRatio} /></p>}
          </div>;
        }} />
        {curves.cohorts.map(cohort => <Line key={cohort.week} dataKey={cohort.week} type="linear" dot={false} isAnimationActive={false}
          stroke={focus === cohort.week ? OUTCOME_STYLE.offer.color : "var(--color-radar-faint)"} strokeWidth={focus === cohort.week ? 2 : 1}
          strokeOpacity={focus && focus !== cohort.week ? 0.35 : 0.8} connectNulls={false} activeDot={false} />)}
        <Line dataKey={ALL} type="linear" stroke={OUTCOME_STYLE.interview.color} strokeWidth={2} isAnimationActive={false} connectNulls={false}
          dot={false} activeDot={{ r: 4 }} />
      </LineChart>
    </ChartContainer>
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-radar-muted">
      <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 rounded" style={{ backgroundColor: OUTCOME_STYLE.interview.color }} />{t("全部投递")}</span>
      <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-px w-4 bg-radar-faint" />{t("各投递周（悬停或点击下方的周查看）")}</span>
    </div>
    <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("投递周")}>
      {curves.cohorts.map(cohort => <button key={cohort.week} type="button" aria-pressed={selectedWeek === cohort.week}
        onMouseEnter={() => setHoverWeek(cohort.week)} onMouseLeave={() => setHoverWeek(null)} onFocus={() => setHoverWeek(cohort.week)} onBlur={() => setHoverWeek(null)}
        onClick={() => onWeek(cohort.week)}
        className="rounded-lg border border-radar-line px-2 py-1 text-xs text-radar-muted hover:bg-radar-soft aria-pressed:border-radar-blue aria-pressed:bg-radar-blue aria-pressed:text-white">
        {t("{0} 当周 · {1} 条", short.format(new Date(cohort.week)), cohort.size)}
      </button>)}
    </div>
  </> : <EmptyChart>{t("还没有投递记录。")}</EmptyChart>;
  const table = <DataTable label={title} columns={[t("投递周"), t("申请数"), ...CHECKPOINTS.map(day => t("第 {0} 天", day))]}>
    <tr><td className="font-medium text-radar-ink">{t("全部")}</td><td>{curves.all[0]?.total ?? 0}</td>
      {CHECKPOINTS.map(day => <td key={day} className="whitespace-nowrap"><RatioText value={at(curves.all, day)} /></td>)}</tr>
    {curves.cohorts.map(cohort => <tr key={cohort.week}>
      <td className="whitespace-nowrap"><button type="button" className="hover:underline" aria-pressed={selectedWeek === cohort.week} onClick={() => onWeek(cohort.week)}>{t("{0} 当周", short.format(new Date(cohort.week)))}</button></td>
      <td>{cohort.size}</td>
      {CHECKPOINTS.map(day => <td key={day} className="whitespace-nowrap"><RatioText value={at(cohort.points, day)} /></td>)}
    </tr>)}
  </DataTable>;
  return <ChartCard title={title} description={t("第 N 天的比例只统计投递已满 N 天的申请，最近的投递不会拉低曲线。不含没有回复就撤回的申请。")} chart={chart} table={table} />;
}
