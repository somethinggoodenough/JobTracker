export const iso = (value: unknown) => {
  if (!value) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const n = typeof value === "number" ? value * (value < 1e12 ? 1000 : 1) : Date.parse(String(value));
  if (typeof value === "string" && /^[A-Za-z]+ \d{1,2}, \d{4}$/.test(value) && Number.isFinite(n)) return new Date(n).toISOString().slice(0,10);
  return Number.isFinite(n) ? new Date(n).toISOString() : null;
};
