export function companyFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const raw = parsed.pathname.split("/").filter(Boolean).at(-1) ?? parsed.hostname.split(".")[0];
    return raw.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  } catch { return "未知公司"; }
}
