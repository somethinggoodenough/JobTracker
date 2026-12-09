// Official USD / 1M-token peak rates checked 2026-11-17; off-peak is half. Estimates, not an account balance.
const PEAK_RATES: Record<string, [cached: number, input: number, output: number]> = {
  "deepseek-flash": [0.006, 0.3, 1.2],
  "deepseek-v4-pro": [0.044, 1.32, 3.96],
};
type UsageRow = { model: string; prompt_tokens: number; completion_tokens: number; cached_tokens: number; peak?: boolean };

/**
 * Cost range for the given usage. A row with `peak` known (requests grouped by DeepSeek peak /
 * off-peak hours) is priced exactly; a row without it spans the off-peak (low) to peak (high) price.
 * Null when a model's price is unknown.
 */
export function estimateAiCost(rows: UsageRow[]) {
  let low = 0, high = 0;
  for (const row of rows) {
    const rate = PEAK_RATES[row.model];
    if (!rate) return null;
    const cached = Math.min(row.prompt_tokens, row.cached_tokens), missed = row.prompt_tokens - cached;
    const cost = (cached * rate[0] + missed * rate[1] + row.completion_tokens * rate[2]) / 1_000_000;
    if (row.peak === undefined) { high += cost; low += cost / 2; }
    else { const exact = row.peak ? cost : cost / 2; high += exact; low += exact; }
  }
  return { low, high };
}
