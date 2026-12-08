import { useState } from "react";
import { useLanguage } from "@/shared/i18n/language-provider";
import {
  FATES, FATE_LABELS, OUTCOME_STYLE, STAGE_LABELS, STAGE_TIMEOUT_DAYS, interviewRoundRows, stageConversions, stageDurations,
  type PipelineStage, type StageFate, type StageRow,
} from "@/modules/applications/domain/analytics-view";
import { ChartCard, DataTable, FATE_OUTCOME, RatioText } from "./shared";
import type { AnalyticsItem } from "@/modules/applications";

const ROW = 24, GAP = 22, LABEL = 70, WIDTH = 440;
const dayFormat = (locale: string, value: number | null) => value === null ? "—" : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);

function fateFill(fate: StageFate) {
  const { color, outline } = OUTCOME_STYLE[FATE_OUTCOME[fate]];
  return outline === "none" ? { fill: color } : { fill: "var(--color-radar-surface, #fff)", stroke: color, strokeDasharray: outline === "dashed" ? "3 2" : undefined };
}

/**
 * Flow: one bar per stage, length = applications that reached it, split into what happened
 * next. Bands connect the "advanced" part of a stage to the next stage's bar.
 */
function FlowDiagram({ rows, selected, onStage }: { rows: StageRow[]; selected?: PipelineStage; onStage: (stage: PipelineStage) => void }) {
  const { t } = useLanguage();
  const [hover, setHover] = useState<{ stage: PipelineStage; fate: StageFate | null } | null>(null);
  const max = Math.max(1, rows[0].reached);
  const scale = (value: number) => value / max * (WIDTH - LABEL - 34); // room for the count label
  const y = (index: number) => index * (ROW + GAP);
  const height = rows.length * (ROW + GAP) - GAP;
  const hovered = hover && rows.find(row => row.stage === hover.stage);
  return <div>
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className="h-auto w-full max-w-[560px]" role="img" aria-label={t("申请流向图")}>
      {rows.slice(0, -1).map((row, index) => {
        const next = rows[index + 1];
        const from = scale(row.fates.advanced), to = scale(next.reached);
        if (!from && !to) return null;
        const top = y(index) + ROW, bottom = y(index + 1), mid = (top + bottom) / 2;
        return <path key={row.stage} aria-hidden="true" opacity={0.18} fill={OUTCOME_STYLE.interview.color}
          d={`M${LABEL},${top} L${LABEL + from},${top} C${LABEL + from},${mid} ${LABEL + to},${mid} ${LABEL + to},${bottom} L${LABEL},${bottom} Z`} />;
      })}
      {rows.map((row, index) => {
        let x = LABEL;
        const segments = row.stage === "offer"
          ? [{ fate: null as StageFate | null, value: row.reached }]
          : FATES.map(fate => ({ fate: fate as StageFate | null, value: row.fates[fate] }));
        return <g key={row.stage} className="cursor-pointer" onClick={() => onStage(row.stage)}>
          <text x={0} y={y(index) + ROW / 2 + 4} className="fill-radar-muted text-[12px]" fontWeight={selected === row.stage ? 700 : 400}>{t(STAGE_LABELS[row.stage])}</text>
          <rect x={LABEL} y={y(index)} width={WIDTH - LABEL} height={ROW} fill="transparent" />
          {segments.map(({ fate, value }) => {
            if (!value) return null;
            const width = Math.max(scale(value) - 2, 1.5), at = x;
            x += scale(value);
            const style = fate ? fateFill(fate) : { fill: OUTCOME_STYLE.offer.color };
            return <rect key={fate ?? "offer"} x={at + 1} y={y(index) + 1} width={width} height={ROW - 2} rx={3} {...style}
              opacity={hover && (hover.stage !== row.stage || hover.fate !== fate) ? 0.55 : 1}
              onMouseEnter={() => setHover({ stage: row.stage, fate })} onMouseLeave={() => setHover(null)}>
              <title>{`${t(STAGE_LABELS[row.stage])} · ${fate ? t(FATE_LABELS[fate]) : t("到达")}: ${value}`}</title>
            </rect>;
          })}
          <text x={x + 6} y={y(index) + ROW / 2 + 4} className="fill-radar-ink text-[12px] tabular-nums">{row.reached}</text>
        </g>;
      })}
    </svg>
    <p className="mt-2 min-h-5 text-xs text-radar-muted" aria-live="polite">
      {hovered ? (hover!.fate ? t("{0}：{1} {2} 条", t(STAGE_LABELS[hovered.stage]), t(FATE_LABELS[hover!.fate]), hovered.fates[hover!.fate])
        : t("{0}：到达 {1} 条", t(STAGE_LABELS[hovered.stage]), hovered.reached)) : t("点击阶段可联动筛选其他图表。")}
    </p>
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-radar-muted">
      {FATES.map(fate => <span key={fate} className="inline-flex items-center gap-1.5">
        <svg width="10" height="10" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" rx="2" {...fateFill(fate)} /></svg>{t(FATE_LABELS[fate])}
      </span>)}
    </div>
  </div>;
}

export default function StageFlow({ items, now, selected, onStage }: {
  items: readonly AnalyticsItem[]; now: Date; selected?: PipelineStage; onStage: (stage: PipelineStage) => void;
}) {
  const { t, locale } = useLanguage();
  const rows = stageConversions(items, now);
  const rounds = interviewRoundRows(items, now);
  const durations = new Map(stageDurations(items).map(row => [row.stage, row]));
  const title = t("阶段转化");
  const table = <DataTable label={title} columns={[t("阶段"), t("到达"), t("转化率（进入下一步 / 已有结论）"), ...FATES.map(fate => t(FATE_LABELS[fate])), t("停留天数 中位数（范围）")]}>
    {rows.map(row => {
      const duration = row.stage === "offer" ? undefined : durations.get(row.stage);
      return [<tr key={row.stage} className={`cursor-pointer hover:bg-radar-tint ${selected === row.stage ? "bg-radar-soft" : ""}`} onClick={() => onStage(row.stage)}>
        <td className="whitespace-nowrap font-medium text-radar-ink"><button type="button" aria-pressed={selected === row.stage} className="text-left hover:underline" onClick={event => { event.stopPropagation(); onStage(row.stage); }}>{t(STAGE_LABELS[row.stage])}</button></td>
        <td className="tabular-nums">{row.reached}</td>
        <td className="whitespace-nowrap"><RatioText value={row.conversion} /></td>
        {FATES.map(fate => <td key={fate} className="tabular-nums">{row.stage === "offer" ? "—" : row.fates[fate]}</td>)}
        <td className={`whitespace-nowrap tabular-nums ${duration?.small ? "text-radar-faint" : ""}`}>{duration && duration.n
          ? t("{0} 天（{1}–{2}）· n={3}", dayFormat(locale, duration.median), dayFormat(locale, duration.min), dayFormat(locale, duration.max), duration.n) : "—"}</td>
      </tr>,
      ...(row.stage === "interview" ? rounds.map(round => <tr key={"round:" + round.label} className="text-radar-muted">
        <td className="whitespace-nowrap pl-6">↳ {t(round.label)}</td>
        <td className="tabular-nums">{round.reached}</td>
        <td className="whitespace-nowrap"><RatioText value={round.conversion} /></td>
        {FATES.map(fate => <td key={fate} className="tabular-nums">{round.fates[fate]}</td>)}
        <td />
      </tr>) : [])];
    })}
  </DataTable>;
  const flowTable = <DataTable label={t("申请流向")} columns={[t("阶段"), t("到达"), ...FATES.map(fate => t(FATE_LABELS[fate]))]}>
    {rows.map(row => <tr key={row.stage}><td>{t(STAGE_LABELS[row.stage])}</td><td className="tabular-nums">{row.reached}</td>
      {FATES.map(fate => <td key={fate} className="tabular-nums">{row.stage === "offer" ? "—" : row.fates[fate]}</td>)}</tr>)}
  </DataTable>;
  return <div className="grid min-w-0 items-start gap-4 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
    <section aria-label={title} className="min-w-0 rounded-2xl border border-radar-line bg-white p-4 sm:p-5">
      <h2 className="text-lg font-semibold leading-snug">{title}</h2>
      <p className="mb-3 mt-1.5 text-xs leading-5 text-radar-muted">{t("转化率 = 进入后续任一阶段 ÷（进入后续 + 被拒 + 没回音）。跳过的阶段不计入；仍在等待（未超过 {0} 天）和撤回的申请不计入分母。", STAGE_TIMEOUT_DAYS.interview)}</p>
      {table}
    </section>
    <ChartCard title={t("申请流向")} description={t("每个阶段的申请之后去了哪里。条形长度为到达该阶段的申请数。")}
      chart={<FlowDiagram rows={rows} selected={selected} onStage={onStage} />} table={flowTable} />
  </div>;
}
